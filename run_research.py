#!/usr/bin/env python3
"""Run one research question through the deep-researcher Managed Agent.

Setup (once, from the folder that holds agents/):
    ant apply agents/deep-researcher/agent.md agents/deep-researcher/environment.yaml
then copy the two IDs from claude-lock.json into your environment:
    export AGENT_ID=agent_...
    export ENVIRONMENT_ID=env_...

Usage:
    python run_research.py "What changed in the EU AI Act timeline in 2026?"
    python run_research.py --budget-usd 10 --out reports "..."

Credentials: the SDK reads ANTHROPIC_API_KEY, or the profile from `ant auth login`.
Requires: pip install anthropic   (latest version: async_tools, budget and outcomes are recent)

The agent is created once by `ant apply`; this script only starts sessions with its ID.
"""

import argparse
import os
import sys
import time
from pathlib import Path

import anthropic

CONSOLE_URL = "https://platform.claude.com/workspaces/default/agents/sessions/{id}"  # swap 'default' for your workspace slug

# Same rubric as agents/deep-researcher/session.yaml. A starter - tune the criteria.
RUBRIC = """\
- The report directly answers the question that was asked, organized by the sub-questions it was decomposed into.
- Every non-obvious claim has an inline citation, and the cited sources are authoritative for that claim (primary sources, official documentation, or peer-reviewed work where available).
- Disagreements between sources are surfaced rather than smoothed over, with a reasoned judgement on which source is more credible.
- The report ends with a confidence-and-gaps section that names where coverage was thin, where sources conflicted, and what remains uncertain.
- The finished report is saved as report.md in /mnt/session/outputs/.
"""

OUTCOME_DESCRIPTION = (
    "A research report that fully answers the user's question, organized by sub-question, "
    "grounded in authoritative sources with inline citations, and closed by a "
    "confidence-and-gaps section."
)

TOOL_USE_EVENTS = ("agent.tool_use", "agent.mcp_tool_use", "agent.custom_tool_use")


def start_session(client: anthropic.Anthropic, question: str, budget_usd: float):
    """Create a session (never an agent) and kick it off: message first, outcome second."""
    cents = str(round(budget_usd * 100))  # minor units, integer string
    return client.beta.sessions.create(
        agent=os.environ["AGENT_ID"],
        environment_id=os.environ["ENVIRONMENT_ID"],
        async_tools={"type": "enabled"},
        budget={"type": "limit", "max_list_cost": {"amount": cents, "currency": "USD"}},
        title=f"Research: {question[:80]}",
        initial_events=[
            {"type": "user.message", "content": [{"type": "text", "text": question}]},
            {
                "type": "user.define_outcome",
                "description": OUTCOME_DESCRIPTION,
                "rubric": {"type": "text", "content": RUBRIC},
                "max_iterations": 5,
            },
        ],
    )


def decide(call) -> tuple[bool, str]:
    """Approve or deny a call the server could not judge on its own.

    Interactive terminal: ask the person. Unattended: deny. Never allow by default.
    """
    summary = f"{call.name}: {str(getattr(call, 'input', ''))[:300]}"
    if sys.stdin.isatty():
        answer = input(f"\nAgent wants to run {summary}\nAllow? [y/N] ").strip().lower()
        return answer == "y", "Denied by the user."
    return False, "Denied: no one is available to approve this call."


class Follower:
    """Reads the session's events until the turn is over, reconnecting as needed."""

    def __init__(self, client: anthropic.Anthropic, session_id: str):
        self.client = client
        self.session_id = session_id
        self.seen: set[str] = set()
        self.done = False

    def track(self, event) -> None:
        """Update the done flag. Runs on every event, even ones already handled."""
        if event.type == "session.status_idle":
            self.done = event.stop_reason.type != "requires_action"
        elif event.type in ("session.status_running", "user.message", "user.define_outcome"):
            self.done = False
        elif event.type in ("session.status_terminated", "session.deleted"):
            self.done = True

    def handle(self, event) -> None:
        if event.id in self.seen:
            return
        self.seen.add(event.id)

        if event.type == "agent.message":
            for block in event.content:
                if block.type == "text":
                    print(block.text, flush=True)
        elif event.type in TOOL_USE_EVENTS:
            if event.evaluated_permission == "ask":
                allow, why = decide(event)
                reply = {"type": "user.tool_confirmation", "tool_use_id": event.id,
                         "result": "allow" if allow else "deny"}
                if not allow:
                    reply["deny_message"] = why
                self.client.with_options(max_retries=10).beta.sessions.events.send(
                    self.session_id, events=[reply]
                )
            else:
                # 'allow' ran; 'deny' was refused by the server (the agent sees an error result).
                print(f"[{event.name}] {event.evaluated_permission}", file=sys.stderr)
        elif event.type == "span.outcome_evaluation_end":
            print(f"\n[grader] iteration {event.iteration}: {event.result}\n{event.explanation}\n",
                  file=sys.stderr)
        elif event.type == "session.error":
            print(f"[session error] {event.error.message}", file=sys.stderr)
        elif event.type == "session.status_idle":
            if getattr(event, "stop_details", None):
                print(f"[stopped early] {event.stop_details.type}", file=sys.stderr)
            if event.stop_reason.type == "budget_reached":
                print("[budget reached] raise or remove the session budget to continue.",
                      file=sys.stderr)

    def run(self) -> None:
        events = self.client.beta.sessions.events
        while not self.done:
            try:
                # Open the stream first so nothing falls between history and live events.
                with events.stream(self.session_id) as stream:
                    for event in events.list(self.session_id):
                        if event.processed_at:  # queued events arrive on the stream once processed
                            self.track(event)
                            self.handle(event)
                    for event in stream:
                        if not getattr(event, "id", None):
                            continue  # live previews carry no id
                        self.track(event)
                        self.handle(event)
                        if self.done:
                            return
                    if self.done:
                        return
            except anthropic.APIStatusError as error:
                # 4xx other than timeout/conflict/rate limit won't fix itself on retry.
                if 400 <= error.status_code < 500 and error.status_code not in (408, 409, 429):
                    raise
                print(f"[stream failed, reconnecting] {error}", file=sys.stderr)
            except anthropic.APIConnectionError as error:
                print(f"[connection lost, reconnecting] {error}", file=sys.stderr)
            time.sleep(1)  # the stream ended without a terminal status: reconnect


def download_outputs(client: anthropic.Anthropic, session_id: str, out_dir: Path) -> list[Path]:
    """Save files the agent wrote to /mnt/session/outputs/. Files appear 1-3s after idle."""
    saved: list[Path] = []
    for attempt in range(4):
        files = client.beta.files.list(scope_id=session_id, betas=["managed-agents-2026-04-01"])
        outputs = [f for f in files.data if f.downloadable]  # the list also holds mounted files
        if outputs or attempt == 3:
            out_dir.mkdir(parents=True, exist_ok=True)
            for f in outputs:
                # f.filename is untrusted: write under the file ID, keep the extension only.
                ext = Path(f.filename).suffix
                ext = ext if ext[1:].isalnum() and len(ext) <= 10 else ""
                target = out_dir / f"{f.id}{ext}"
                client.beta.files.download(f.id).write_to_file(str(target))
                print(f"saved {f.filename} -> {target}")
                saved.append(target)
            break
        time.sleep(2)
    return saved


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("question", help="the research question")
    parser.add_argument("--budget-usd", type=float, default=5.0, help="hard cap on session list cost (default 5)")
    parser.add_argument("--out", type=Path, default=Path("session_files"), help="where to save the agent's files")
    args = parser.parse_args()

    for var in ("AGENT_ID", "ENVIRONMENT_ID"):
        if not os.environ.get(var):
            print(f"Set {var} (see the setup notes at the top of this file).", file=sys.stderr)
            return 2

    client = anthropic.Anthropic()
    try:
        session = start_session(client, args.question, args.budget_usd)
    except anthropic.APIStatusError as error:
        if error.status_code == 400 and "async_tools" in str(error):
            print("This agent's model doesn't support async tools; remove async_tools and retry.",
                  file=sys.stderr)
        raise
    print(f"session {session.id}\nwatch live: {CONSOLE_URL.format(id=session.id)}\n", file=sys.stderr)

    try:
        Follower(client, session.id).run()
    except KeyboardInterrupt:
        print("\n[interrupting session]", file=sys.stderr)
        client.beta.sessions.events.send(session.id, events=[{"type": "user.interrupt"}])
        return 130

    final = client.beta.sessions.retrieve(session.id)
    for ev in final.outcome_evaluations or []:
        print(f"outcome {ev.outcome_id}: {ev.result}", file=sys.stderr)
    download_outputs(client, session.id, args.out / session.id)
    return 0


if __name__ == "__main__":
    sys.exit(main())
