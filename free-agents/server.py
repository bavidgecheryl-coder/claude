"""Web UI for the agent. Run: python server.py  ->  http://localhost:8000"""
import json, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import agent

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        p = os.path.join(os.path.dirname(__file__), "static", "index.html")
        data = open(p, "rb").read()
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.end_headers(); self.wfile.write(data)
    def do_POST(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            req = json.loads(self.rfile.read(n))
            answer, trace = agent.run(req["message"], req.get("history"))
            out = {"answer": answer, "trace": trace}
        except Exception as e:
            out = {"answer": f"Backend error: {e}", "trace": []}
        b = json.dumps(out).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass

if __name__ == "__main__":
    port = int(os.getenv("PORT", 8000))
    print(f"Agent UI on http://localhost:{port}  (backend: {os.getenv('BACKEND') or os.getenv('BASE_URL', 'ollama')})")
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
