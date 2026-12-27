// GET /api/models - the FreeAI model list, proxied so the token stays server-side.
// The token comes from FREEAI_TOKEN (environment) or from the owner's browser in
// x-freeai-token. Nothing about the token is ever written into the repo or the page.

const BASE = process.env.FREEAI_BASE || "https://www.freeai.com/api/v1";
const PREVIEW_ORIGIN = "https://aliali42526272-ops.github.io";
const OWN_ORIGIN = "https://nova-ai-wine-tau.vercel.app";

function token(req) {
  const h = req && req.headers ? req.headers["x-freeai-token"] : "";
  const v = typeof h === "string" ? h.trim() : "";
  return v || process.env.FREEAI_TOKEN || "";
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = String(req.headers.origin || "");
  if (origin === PREVIEW_ORIGIN || origin === OWN_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Headers", "content-type, x-freeai-token");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  const t = token(req);
  if (!t) {
    res.status(200).json({ ok: false, error: "no_token", models: [] });
    return;
  }

  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(BASE + "/models", {
      headers: { Authorization: "Bearer " + t },
      signal: c.signal
    });
    clearTimeout(timer);
    if (!r.ok) {
      res.status(200).json({ ok: false, error: "upstream_" + r.status, models: [] });
      return;
    }
    const j = await r.json();
    const list = Array.isArray(j && j.data) ? j.data : Array.isArray(j) ? j : [];
    const models = list
      .map(function (m) {
        return {
          id: String(m.id || ""),
          name: String(m.name || m.id || ""),
          note: String(m.description || "").slice(0, 160),
          ctx: Number(m.context_length) || 0
        };
      })
      .filter(function (m) { return m.id; });
    res.status(200).json({ ok: true, models: models });
  } catch (e) {
    clearTimeout(timer);
    res.status(200).json({ ok: false, error: "unreachable", models: [] });
  }
};
