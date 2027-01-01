import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.function.Function;
import java.util.regex.*;

/**
 * Free AI agent in one Java 21 file, zero dependencies.
 * Same env vars as the Python version: BASE_URL, MODEL, API_KEY, BACKEND=mock.
 *   java FreeAgent.java "what is 12*(3+4)?"     (CLI)
 *   java FreeAgent.java --serve                  (web UI on :8000, serves ../static/index.html)
 */
public class FreeAgent {
    record Tool(Function<String, String> fn, String desc) {}
    record Step(String tool, String input, String output) {}
    record Result(String answer, List<Step> trace) {}

    static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
    static final Map<String, Tool> TOOLS = new LinkedHashMap<>();
    static {
        TOOLS.put("calculator", new Tool(FreeAgent::calculator, "Evaluate arithmetic, e.g. '2*(3+4)'"));
        TOOLS.put("current_time", new Tool(s -> Instant.now().toString(), "Current UTC time; input ignored"));
        TOOLS.put("fetch_url", new Tool(FreeAgent::fetchUrl, "Read a web page given its URL"));
        TOOLS.put("wikipedia", new Tool(FreeAgent::wikipedia, "Look up a topic on Wikipedia"));
    }

    static String system() {
        StringBuilder sb = new StringBuilder("""
            You are a helpful agent. You can use tools. Reply with EXACTLY one JSON object per turn:
              {"action": "<tool name>", "input": "<string>"}   to use a tool, or
              {"final": "<answer to the user>"}                 when done.
            Tools:
            """);
        TOOLS.forEach((n, t) -> sb.append("- ").append(n).append(": ").append(t.desc()).append('\n'));
        return sb.toString();
    }

    // ---------- tools ----------
    static String calculator(String expr) {
        double d = new Object() {
            int p = 0; final String s = expr.replaceAll("\\s+", "");
            double parse() {
                double v = expr();
                if (p != s.length()) throw new IllegalArgumentException("unexpected '" + s.charAt(p) + "'");
                return v;
            }
            double expr() {
                double v = term();
                while (p < s.length() && (s.charAt(p) == '+' || s.charAt(p) == '-')) v = s.charAt(p++) == '+' ? v + term() : v - term();
                return v;
            }
            double term() {
                double v = unary();
                while (p < s.length() && "*/%".indexOf(s.charAt(p)) >= 0) {
                    char op = s.charAt(p++);
                    if (op == '*' && p < s.length() && s.charAt(p) == '*') { p++; v = Math.pow(v, unary()); continue; } // python-style **
                    double r = unary();
                    v = op == '*' ? v * r : op == '/' ? v / r : v % r;
                }
                return v;
            }
            double unary() {
                if (p < s.length() && s.charAt(p) == '-') { p++; return -unary(); }
                double b = atom();
                if (p < s.length() && s.charAt(p) == '^') { p++; return Math.pow(b, unary()); }
                return b;
            }
            double atom() {
                if (p < s.length() && s.charAt(p) == '(') {
                    p++; double v = expr();
                    if (p >= s.length() || s.charAt(p++) != ')') throw new IllegalArgumentException("missing )");
                    return v;
                }
                int st = p;
                while (p < s.length() && (Character.isDigit(s.charAt(p)) || s.charAt(p) == '.')) p++;
                if (st == p) throw new IllegalArgumentException("expected number at " + p);
                return Double.parseDouble(s.substring(st, p));
            }
        }.parse();
        return d == Math.rint(d) && Math.abs(d) < 1e15 ? String.valueOf((long) d) : String.valueOf(d);
    }

    static String get(String url) throws Exception {
        var req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                .header("User-Agent", "free-agent/1.0").GET().build();
        return HTTP.send(req, HttpResponse.BodyHandlers.ofString()).body();
    }

    static String fetchUrl(String url) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return "error: http(s) only";
        try {
            var addr = java.net.InetAddress.getByName(URI.create(url).getHost());
            if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isSiteLocalAddress() || addr.isLinkLocalAddress()) return "error: private addresses blocked";
            String html = get(url).replaceAll("(?s)<(script|style).*?</\\1>|<[^>]+>", " ").replaceAll("\\s+", " ").trim();
            return html.substring(0, Math.min(4000, html.length()));
        } catch (Exception e) { return "error: " + e; }
    }

    static String wikipedia(String q) {
        try {
            String u = "https://en.wikipedia.org/api/rest_v1/page/summary/" + URLEncoder.encode(q.trim().replace(' ', '_'), StandardCharsets.UTF_8);
            Object ex = ((Map<?, ?>) Json.parse(get(u))).get("extract");
            return ex == null ? "no result" : ex.toString();
        } catch (Exception e) { return "error: " + e; }
    }

    // ---------- model backends ----------
    static String env(String k, String d) { String v = System.getenv(k); return v == null || v.isBlank() ? d : v; }

    static String chat(List<Map<String, String>> messages) throws Exception {
        if ("mock".equals(System.getenv("BACKEND"))) return mock(messages);
        String base = env("BASE_URL", "http://localhost:11434/v1").replaceAll("/+$", "");
        String body = Json.write(Map.of("model", env("MODEL", "llama3.2"), "messages", messages, "temperature", 0.2));
        var req = HttpRequest.newBuilder(URI.create(base + "/chat/completions")).timeout(Duration.ofSeconds(120))
                .header("Content-Type", "application/json").header("Authorization", "Bearer " + env("API_KEY", "ollama"))
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        var resp = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() / 100 != 2) throw new IOException("HTTP " + resp.statusCode() + ": " + resp.body());
        var choices = (List<?>) ((Map<?, ?>) Json.parse(resp.body())).get("choices");
        var msg = (Map<?, ?>) ((Map<?, ?>) choices.get(0)).get("message");
        return String.valueOf(msg.get("content"));
    }

    static String mock(List<Map<String, String>> messages) {
        String last = messages.get(messages.size() - 1).get("content");
        if (!last.startsWith("Observation: ")) {
            Matcher m = Pattern.compile("[\\d(][\\d\\s+\\-*/().%^]*[\\d)]").matcher(last);
            if (m.find()) return Json.write(Map.of("action", "calculator", "input", m.group()));
            return Json.write(Map.of("final", "Mock mode: set BACKEND/BASE_URL/MODEL to use a real model. Try a math question."));
        }
        return Json.write(Map.of("final", "The answer is " + last.substring("Observation: ".length())));
    }

    // ---------- agent loop ----------
    static Map<?, ?> parseStep(String text) {
        int a = text.indexOf('{'), b = text.lastIndexOf('}');
        try { if (a >= 0 && b > a && Json.parse(text.substring(a, b + 1)) instanceof Map<?, ?> m) return m; }
        catch (RuntimeException ignored) {}
        return Map.of("final", text);
    }

    static Result run(String question, List<Map<String, String>> history, int maxSteps) throws Exception {
        List<Map<String, String>> msgs = new ArrayList<>();
        msgs.add(Map.of("role", "system", "content", system()));
        if (history != null) msgs.addAll(history);
        msgs.add(Map.of("role", "user", "content", question));
        List<Step> trace = new ArrayList<>();
        for (int i = 0; i < maxSteps; i++) {
            String out = chat(msgs);
            Map<?, ?> step = parseStep(out);
            msgs.add(Map.of("role", "assistant", "content", out));
            if (step.containsKey("final")) return new Result(String.valueOf(step.get("final")), trace);
            String name = String.valueOf(step.get("action")), arg = String.valueOf(step.get("input") == null ? "" : step.get("input"));
            String obs;
            try {
                Tool t = TOOLS.get(name);
                obs = t == null ? "error: unknown tool '" + name + "'" : t.fn().apply(arg);
            } catch (Exception e) { obs = "error: " + e.getMessage(); }
            trace.add(new Step(name, arg, obs));
            msgs.add(Map.of("role", "user", "content", "Observation: " + obs));
        }
        return new Result("Stopped: too many steps.", trace);
    }

    // ---------- main / web ----------
    public static void main(String[] args) throws Exception {
        if (args.length > 0 && args[0].equals("--serve")) { serve(Integer.parseInt(env("PORT", "8000"))); return; }
        String q = String.join(" ", args);
        if (q.isBlank()) { System.out.print("You: "); q = new Scanner(System.in).nextLine(); }
        Result r = run(q, null, 6);
        for (Step s : r.trace()) System.out.printf("  [%s] %s -> %s%n", s.tool(), s.input(), s.output().substring(0, Math.min(100, s.output().length())));
        System.out.println(r.answer());
    }

    @SuppressWarnings("unchecked")
    static void serve(int port) throws IOException {
        Path page = Path.of(env("STATIC", "../static/index.html"));
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        srv.setExecutor(java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor());
        srv.createContext("/", ex -> {
            byte[] out; String type = "application/json";
            try {
                if (ex.getRequestMethod().equals("POST")) {
                    Map<String, Object> req = (Map<String, Object>) Json.parse(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                    List<Map<String, String>> hist = new ArrayList<>();
                    if (req.get("history") instanceof List<?> l) for (Object o : l) {
                        Map<String, Object> m = (Map<String, Object>) o;
                        hist.add(Map.of("role", String.valueOf(m.get("role")), "content", String.valueOf(m.get("content"))));
                    }
                    Result r = run(String.valueOf(req.get("message")), hist, 6);
                    out = Json.write(Map.of("answer", r.answer(), "trace", r.trace().stream()
                            .map(s -> Map.of("tool", s.tool(), "input", s.input(), "output", s.output())).toList())).getBytes(StandardCharsets.UTF_8);
                } else { out = Files.readAllBytes(page); type = "text/html"; }
            } catch (Exception e) {
                out = Json.write(Map.of("answer", "Backend error: " + e.getMessage(), "trace", List.of())).getBytes(StandardCharsets.UTF_8);
            }
            ex.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
            ex.sendResponseHeaders(200, out.length);
            try (var os = ex.getResponseBody()) { os.write(out); }
        });
        srv.start();
        System.out.println("Agent UI on http://localhost:" + port);
    }

    // ---------- minimal JSON ----------
    static final class Json {
        final String s; int p = 0;
        Json(String s) { this.s = s; }
        static Object parse(String s) {
            Json j = new Json(s); Object v = j.value(); j.ws();
            if (j.p != s.length()) throw new IllegalArgumentException("trailing JSON data");
            return v;
        }
        void ws() { while (p < s.length() && Character.isWhitespace(s.charAt(p))) p++; }
        Object value() {
            ws();
            if (p >= s.length()) throw new IllegalArgumentException("unexpected end");
            char c = s.charAt(p);
            if (c == '{') {
                p++; Map<String, Object> m = new LinkedHashMap<>(); ws();
                if (s.charAt(p) == '}') { p++; return m; }
                while (true) {
                    ws(); String k = str(); ws(); expect(':'); m.put(k, value()); ws();
                    if (s.charAt(p) == ',') { p++; continue; }
                    expect('}'); return m;
                }
            }
            if (c == '[') {
                p++; List<Object> l = new ArrayList<>(); ws();
                if (s.charAt(p) == ']') { p++; return l; }
                while (true) {
                    l.add(value()); ws();
                    if (s.charAt(p) == ',') { p++; continue; }
                    expect(']'); return l;
                }
            }
            if (c == '"') return str();
            if (s.startsWith("true", p)) { p += 4; return true; }
            if (s.startsWith("false", p)) { p += 5; return false; }
            if (s.startsWith("null", p)) { p += 4; return null; }
            int st = p;
            while (p < s.length() && "+-0123456789.eE".indexOf(s.charAt(p)) >= 0) p++;
            if (st == p) throw new IllegalArgumentException("bad JSON at " + p);
            return Double.parseDouble(s.substring(st, p));
        }
        void expect(char c) { if (p >= s.length() || s.charAt(p++) != c) throw new IllegalArgumentException("expected '" + c + "' at " + (p - 1)); }
        String str() {
            expect('"'); StringBuilder sb = new StringBuilder();
            while (true) {
                if (p >= s.length()) throw new IllegalArgumentException("unterminated string");
                char c = s.charAt(p++);
                if (c == '"') return sb.toString();
                if (c != '\\') { sb.append(c); continue; }
                char e = s.charAt(p++);
                switch (e) {
                    case 'n' -> sb.append('\n'); case 't' -> sb.append('\t'); case 'r' -> sb.append('\r');
                    case 'b' -> sb.append('\b'); case 'f' -> sb.append('\f');
                    case 'u' -> { sb.append((char) Integer.parseInt(s.substring(p, p + 4), 16)); p += 4; }
                    default -> sb.append(e);
                }
            }
        }
        static String write(Object o) { StringBuilder sb = new StringBuilder(); write(o, sb); return sb.toString(); }
        static void write(Object o, StringBuilder sb) {
            if (o == null) sb.append("null");
            else if (o instanceof Map<?, ?> m) {
                sb.append('{'); boolean f = true;
                for (var e : m.entrySet()) { if (!f) sb.append(','); f = false; write(String.valueOf(e.getKey()), sb); sb.append(':'); write(e.getValue(), sb); }
                sb.append('}');
            } else if (o instanceof Collection<?> c) {
                sb.append('['); boolean f = true;
                for (Object x : c) { if (!f) sb.append(','); f = false; write(x, sb); }
                sb.append(']');
            } else if (o instanceof Number || o instanceof Boolean) sb.append(o);
            else {
                sb.append('"');
                for (char c : o.toString().toCharArray()) switch (c) {
                    case '"' -> sb.append("\\\""); case '\\' -> sb.append("\\\\"); case '\n' -> sb.append("\\n");
                    case '\r' -> sb.append("\\r"); case '\t' -> sb.append("\\t");
                    default -> { if (c < 0x20) sb.append(String.format("\\u%04x", (int) c)); else sb.append(c); }
                }
                sb.append('"');
            }
        }
    }
}
