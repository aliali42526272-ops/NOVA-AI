// NOVA gift codes. Nothing here is a stored list: a code is a signed token.
//
//   NOVA-<serial>-<amount>-<signature>
//
// serial   4 random base36 chars
// amount   the token amount in base36
// signature  HMAC-SHA256 over "gift:<serial>:<amount>" with a key derived from
//            the server's own environment secret, cut to 10 hex chars.
//
// The signing key never leaves the server, so a code cannot be forged and the
// page never holds a list of valid codes. Single use is tracked in the browser
// (localStorage); there is no store that survives between requests here, so a
// code handed to someone else can be redeemed again. That limit is real and is
// reported as such.

const crypto = require("crypto");

const CODE_RE = /^NOVA-([0-9A-Z]{4})-([0-9A-Z]{1,6})-([0-9A-F]{10})$/;
const MIN_AMOUNT = 1;
const MAX_AMOUNT = 100000;
const MAX_BATCH = 100;

// sha256 of the mint passphrase; the passphrase itself is not in this file
const MINT_HASH = "e6318b33fdc2cdf18507e98eae865110ca7a5e21e1f8c82155f12f615a057104";

function envSecret() {
  return process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY || "";
}

function masterKey() {
  const base = envSecret();
  if (!base || base.length < 10) return "";
  return crypto.createHmac("sha256", base).update("nova-gift-v1").digest();
}

function sign(serial, amount36) {
  const k = masterKey();
  if (!k) return "";
  return crypto
    .createHmac("sha256", k)
    .update("gift:" + serial + ":" + amount36)
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();
}

function serial4() {
  // no 0, O, 1, I or L: a code is read off a screen and typed by hand
  const abc = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  let out = "";
  const b = crypto.randomBytes(4);
  for (let i = 0; i < 4; i++) out += abc[b[i] % 36];
  return out;
}

function mint(amount, count) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const s = serial4();
    const a = amount.toString(36).toUpperCase();
    codes.push("NOVA-" + s + "-" + a + "-" + sign(s, a));
  }
  return codes;
}

function verify(code) {
  const m = CODE_RE.exec(String(code || "").trim().toUpperCase());
  if (!m) return null;
  const serial = m[1];
  const amount36 = m[2];
  const given = m[3];
  const want = sign(serial, amount36);
  if (!want) return null;
  let same = false;
  try {
    same = crypto.timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(want, "utf8"));
  } catch (_) {
    same = false;
  }
  if (!same) return null;
  const amount = parseInt(amount36, 36);
  if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) return null;
  return { tokens: amount, code: "NOVA-" + serial + "-" + amount36 + "-" + given };
}

function mintKeyOk(key) {
  const given = String(key || "").trim();
  if (!given) return false;
  const h = crypto.createHash("sha256").update(given).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(h, "utf8"), Buffer.from(MINT_HASH, "utf8"));
  } catch (_) {
    return false;
  }
}


// same guard as /api/chat: only the owner's page may call this from a browser,
// and one client cannot hammer it (mint attempts included).
const ALLOW_HOSTS = new Set(["nova-ai-wine-tau.vercel.app", "localhost", "127.0.0.1", "aliali42526272-ops.github.io"]);
const PREVIEW_ORIGIN = "https://aliali42526272-ops.github.io";
const WINDOW_MS = 10 * 60 * 1000;
const PER_CLIENT = 30;
const hits = new Map();

function clientIp(req) {
  const f = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return f || String((req.socket && req.socket.remoteAddress) || "unknown");
}
function hostOf(v) {
  try { return new URL(v).hostname.toLowerCase(); } catch (_) { return ""; }
}
function sameOrigin(req) {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (origin) return ALLOW_HOSTS.has(hostOf(origin));
  if (referer) return ALLOW_HOSTS.has(hostOf(referer));
  return true;
}
function allow(ip) {
  const now = Date.now();
  const row = hits.get(ip);
  if (!row || now - row.start > WINDOW_MS) { hits.set(ip, { start: now, n: 1 }); return true; }
  if (row.n >= PER_CLIENT) return false;
  row.n += 1;
  if (hits.size > 5000) hits.clear();
  return true;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const reqOrigin = String(req.headers.origin || "");
  if (reqOrigin === PREVIEW_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", PREVIEW_ORIGIN);
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (!sameOrigin(req)) {
    res.status(403).json({ ok: false, error: "origin" });
    return;
  }
  if (!allow(clientIp(req))) {
    res.setHeader("Retry-After", "60");
    res.status(429).json({ ok: false, error: "rate" });
    return;
  }

  if (!masterKey()) {
    res.status(503).json({ ok: false, error: "not_configured", message: "Gift codes are not set up on this deployment." });
    return;
  }

  // ---- mint a batch: server-side only, guarded by a passphrase that is not in this file
  if (req.method === "GET" || req.query && (req.query.mint !== undefined || req.query.key !== undefined)) {
    const q = req.query || {};
    const amount = parseInt(String(q.amount || ""), 10);
    const count = Math.min(MAX_BATCH, Math.max(1, parseInt(String(q.count || "1"), 10) || 1));
    if (!mintKeyOk(q.key)) {
      res.status(403).json({ ok: false, error: "mint_denied" });
      return;
    }
    if (!Number.isFinite(amount) || amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
      res.status(400).json({ ok: false, error: "bad_amount", message: "amount must be " + MIN_AMOUNT + "-" + MAX_AMOUNT });
      return;
    }
    const codes = mint(amount, count);
    res.status(200).json({ ok: true, amount: amount, count: codes.length, codes: codes });
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "method" });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  const code = body && body.code;
  if (!code) {
    res.status(400).json({ ok: false, error: "no_code" });
    return;
  }

  const hit = verify(code);
  if (!hit) {
    res.status(200).json({ ok: false, error: "bad_code", message: "This code is not valid." });
    return;
  }
  res.status(200).json({ ok: true, tokens: hit.tokens, code: hit.code });
};

module.exports._debug = { verify, mint, sign };
