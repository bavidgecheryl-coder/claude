"""Tiny free AI agent: a tool-using loop over any OpenAI-compatible endpoint.

Free backends (set env vars, no code changes):
  Ollama (local, fully free):  BASE_URL=http://localhost:11434/v1  MODEL=llama3.2  API_KEY=ollama
  Groq (free tier):            BASE_URL=https://api.groq.com/openai/v1  MODEL=llama-3.3-70b-versatile  API_KEY=...
  OpenRouter (":free" models): BASE_URL=https://openrouter.ai/api/v1  MODEL=meta-llama/llama-3.3-70b-instruct:free
  Gemini (free tier):          BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai  MODEL=gemini-2.0-flash
  No backend? BACKEND=mock runs an offline demo so you can see the loop work.

Uses a JSON "action" protocol instead of native function-calling, so it works
with small local models too. Stdlib only.
"""
import ast, json, operator, os, re, urllib.request, urllib.parse, datetime

# ---------- tools ----------
_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.Div: operator.truediv, ast.Pow: operator.pow, ast.Mod: operator.mod,
        ast.USub: operator.neg}

def calculator(expression: str) -> str:
    def ev(n):
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)): return n.value
        if isinstance(n, ast.BinOp) and type(n.op) in _OPS:
            l, r = ev(n.left), ev(n.right)
            if isinstance(n.op, ast.Pow) and abs(r) > 1000: raise ValueError("exponent too large")
            return _OPS[type(n.op)](l, r)
        if isinstance(n, ast.UnaryOp) and type(n.op) in _OPS: return _OPS[type(n.op)](ev(n.operand))
        raise ValueError("unsupported expression")
    return str(ev(ast.parse(expression, mode="eval").body))

def current_time(_: str = "") -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def fetch_url(url: str) -> str:
    """Fetch a web page and return plain text (first 4000 chars)."""
    if not url.startswith(("http://", "https://")): return "error: http(s) only"
    import ipaddress, socket
    host = urllib.parse.urlparse(url).hostname or ""
    for info in socket.getaddrinfo(host, None):
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local: return "error: private addresses blocked"
    req = urllib.request.Request(url, headers={"User-Agent": "free-agent/1.0"})
    with urllib.request.urlopen(req, timeout=15) as r:
        html = r.read(500_000).decode("utf-8", "replace")
    text = re.sub(r"(?s)<(script|style).*?</\1>|<[^>]+>", " ", html)
    return re.sub(r"\s+", " ", text).strip()[:4000]

def wikipedia(query: str) -> str:
    """Summary of a Wikipedia article (free, no key)."""
    u = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(query.replace(" ", "_"))
    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "free-agent/1.0"}), timeout=15) as r:
        return json.load(r).get("extract", "no result")

TOOLS = {
    "calculator": (calculator, "Evaluate arithmetic, e.g. '2*(3+4)'"),
    "current_time": (current_time, "Current UTC time; input ignored"),
    "fetch_url": (fetch_url, "Read a web page given its URL"),
    "wikipedia": (wikipedia, "Look up a topic on Wikipedia"),
}

SYSTEM = """You are a helpful agent. You can use tools. Reply with EXACTLY one JSON object per turn:
  {"action": "<tool name>", "input": "<string>"}   to use a tool, or
  {"final": "<answer to the user>"}                 when done.
Tools:
""" + "\n".join(f"- {n}: {d}" for n, (_, d) in TOOLS.items())

# ---------- model backends ----------
def chat(messages):
    if os.getenv("BACKEND") == "mock": return _mock(messages)
    base = os.getenv("BASE_URL", "http://localhost:11434/v1").rstrip("/")
    body = json.dumps({"model": os.getenv("MODEL", "llama3.2"), "messages": messages, "temperature": 0.2}).encode()
    req = urllib.request.Request(base + "/chat/completions", body, {
        "Content-Type": "application/json", "Authorization": "Bearer " + os.getenv("API_KEY", "ollama")})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)["choices"][0]["message"]["content"]

def _mock(messages):
    """Offline stand-in that mimics a model: uses the calculator once, then answers."""
    last = messages[-1]
    if not last["content"].startswith("Observation: "):
        m = re.search(r"[\d(][\d\s+\-*/().%^]*[\d)]", last["content"])
        if m: return json.dumps({"action": "calculator", "input": m.group(0).replace("^", "**")})
        return json.dumps({"final": "Mock mode: set BACKEND/BASE_URL/MODEL to use a real model. Try a math question."})
    return json.dumps({"final": "The answer is " + last["content"].replace("Observation: ", "")})

# ---------- agent loop ----------
def parse(text):
    m = re.search(r"\{.*\}", text, re.S)
    try: return json.loads(m.group(0)) if m else {"final": text}
    except json.JSONDecodeError: return {"final": text}

def run(question, history=None, max_steps=6):
    """Returns (answer, trace). `history` is a list of prior chat messages."""
    msgs = [{"role": "system", "content": SYSTEM}] + (history or []) + [{"role": "user", "content": question}]
    trace = []
    for _ in range(max_steps):
        out = chat(msgs)
        step = parse(out)
        msgs.append({"role": "assistant", "content": out})
        if "final" in step: return str(step["final"]), trace
        name, arg = step.get("action"), str(step.get("input", ""))
        try:
            obs = TOOLS[name][0](arg) if name in TOOLS else f"error: unknown tool {name!r}"
        except Exception as e:
            obs = f"error: {e}"
        trace.append({"tool": name, "input": arg, "output": obs})
        msgs.append({"role": "user", "content": "Observation: " + obs})
    return "Stopped: too many steps.", trace

if __name__ == "__main__":
    import sys
    q = " ".join(sys.argv[1:]) or input("You: ")
    a, t = run(q)
    for s in t: print(f"  [{s['tool']}] {s['input']} -> {s['output'][:100]}")
    print(a)
