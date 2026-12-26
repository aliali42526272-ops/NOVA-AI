// NOVA backend: one stateless route. The key lives in a Vercel environment
// variable, never in the page. No database, no storage, nothing that can bill.

const UPSTREAM = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

function key() {
  return process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY || "";
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    const has = key().length > 10;
    res.status(200).json({
      ok: has,
      features: { search: has, files: true, images: has },
      reason: has ? undefined : "no_key"
    });
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  const k = key();
  if (!k) {
    res.status(503).json({ ok: false, error: "no_key" });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  if (!body || !Array.isArray(body.messages)) {
    res.status(400).json({ ok: false, error: "bad_body" });
    return;
  }

  // keep the request inside what the key is allowed to spend
  if (!body.model) body.model = "gemini-3.5-flash-lite";
  if (!body.max_tokens || body.max_tokens > 8192) body.max_tokens = Math.min(body.max_tokens || 4096, 8192);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);

  try {
    const upstream = await fetch(UPSTREAM, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + k },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    res.status(upstream.status);
    const ctype = upstream.headers.get("content-type") || "text/event-stream";
    res.setHeader("Content-Type", ctype);

    if (!upstream.body) {
      const text = await upstream.text();
      res.send(text);
      return;
    }

    const reader = upstream.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ ok: false, error: String(err && err.message || err) });
    } else {
      try { res.end(); } catch (_) {}
    }
  } finally {
    clearTimeout(timer);
  }
};
