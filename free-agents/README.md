# Free Agents

A ~100-line, stdlib-only Python AI agent (tool loop + web UI) that runs on **free** models.

```bash
BACKEND=mock python agent.py "what is 12*(3+4)?"   # offline demo
python server.py                                    # web UI at :8000
```

Pick a free backend via env vars (see top of `agent.py`): Ollama (local), Groq, OpenRouter `:free`, or Gemini free tier.

Add a tool: write a `str -> str` function and register it in `TOOLS`.
