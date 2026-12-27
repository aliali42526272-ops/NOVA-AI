// NOVA backend: one stateless route. The key lives in a Vercel environment
// variable, never in the page. No database, no storage, nothing that can bill.
//
// search:true  ->  the function really searches, reads the top pages, hands the
//                  excerpts to the model and makes it cite them.

const UPSTREAM = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

// FreeAI is a second provider. Its models are addressed by their real ids
// (auto/coding:free and friends), and its token never ships in the repo:
// it comes from the FREEAI_TOKEN environment variable, or from a token the
// owner pasted into his own browser, sent per request in x-freeai-token.
const FREEAI_BASE = process.env.FREEAI_BASE || "https://www.freeai.com/api/v1";
const FREEAI_UPSTREAM = FREEAI_BASE + "/chat/completions";
function isFreeAI(id) {
  return /^(auto|cheaperinference)\//.test(String(id || ""));
}
function freeaiKey(req) {
  const h = req && req.headers ? req.headers["x-freeai-token"] : "";
  const v = typeof h === "string" ? h.trim() : "";
  return v || process.env.FREEAI_TOKEN || "";
}

// The real model never leaves the server. The page sends its own names; this
// table is the only place the real ids are written down.
const REAL = {
  "nova-code-1": "gemini-3.5-flash-lite",
  "nova-max-1": "gemini-3.5-flash",
  "nova-pro-1": "gemini-3.6-flash",
  "nova-lite-1": "gemini-3.5-flash-lite",
  "nova-auto-1": "gemini-3.5-flash-lite"
};
const DEFAULT_REAL = "gemini-3.5-flash-lite";
const NEUTRAL_ID = "nova";

// Anything the upstream sends back is rewritten before it reaches the browser.
// Known metadata keys are dropped outright, ids and model names are replaced,
// and provider words are removed from the JSON, never forwarded.
const DROP_KEYS = new Set([
  "extra_content", "system_fingerprint", "service_tier",
  "provider", "model_version", "safety_ratings", "citation_metadata"
]);

function clean(o) {
  if (Array.isArray(o)) {
    for (const it of o) clean(it);
    return o;
  }
  if (o && typeof o === "object") {
    for (const k of Object.keys(o)) {
      const low = k.toLowerCase();
      if (DROP_KEYS.has(k) || low === "google" || low === "gemini" || low === "googleapis") {
        delete o[k];
        continue;
      }
      clean(o[k]);
    }
  }
  return o;
}

function scrubLine(line) {
  const m = /^(data:\s*)(\S.*)$/.exec(line);
  if (m && m[2] !== "[DONE]") {
    try {
      const o = JSON.parse(m[2]);
      clean(o);
      if (o.model !== undefined) o.model = NEUTRAL_ID;
      if (o.id !== undefined) o.id = NEUTRAL_ID;
      return m[1] + JSON.stringify(o);
    } catch (_) {}
  }
  return line
    .replace(/"model"\s*:\s*"[^"]*"/g, '"model":"' + NEUTRAL_ID + '"')
    .replace(/"id"\s*:\s*"[^"]*"/g, '"id":"' + NEUTRAL_ID + '"')
    .replace(/"system_fingerprint"\s*:\s*"[^"]*"/g, '"system_fingerprint":null')
    .replace(/gemini-[0-9][\w.-]*/gi, NEUTRAL_ID)
    .replace(/generativelanguage\.googleapis\.com/gi, NEUTRAL_ID);
}

function scrub(s) {
  const t = String(s);
  const trim = t.trim();
  // a non-streaming reply arrives as one JSON object, not SSE: clean it whole,
  // otherwise provider metadata (extra_content.google...) would pass untouched
  if (trim.charAt(0) === "{" && trim.charAt(trim.length - 1) === "}") {
    try {
      const o = JSON.parse(trim);
      clean(o);
      if (o.model !== undefined) o.model = NEUTRAL_ID;
      if (o.id !== undefined) o.id = NEUTRAL_ID;
      return JSON.stringify(o);
    } catch (_) {}
  }
  return t
    .split("\n")
    .map((l) => (l ? scrubLine(l) : l))
    .join("\n");
}

function scrubText(s) {
  return scrub(String(s));
}
const READER = "https://r.jina.ai/";
const DEADLINE_MS = 26000;

function key() {
  return process.env.GEMINI_KEY || process.env.GOOGLE_API_KEY || "";
}

async function grab(url, ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: c.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; NovaBot/1.0)", "X-Return-Format": "markdown" }
    });
    if (!r.ok) return "";
    return await r.text();
  } catch (_) {
    return "";
  } finally {
    clearTimeout(t);
  }
}

const SKIP = /(^|\.)(bing\.com|microsoft\.com|msn\.com|go\.microsoft|r\.bing\.com|duckduckgo\.com|google\.[a-z.]+|news\.google\.com|facebook\.com|pinterest\.)/i;

function dec(x) {
  return String(x || "")
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d));
}

async function rss(url, ms) {
  const xml = await grab(url, ms);
  const out = [];
  if (!xml) return out;
  for (const it of xml.split(/<item[\s>]/).slice(1)) {
    const t = /<title>([\s\S]*?)<\/title>/.exec(it);
    const l = /<link>([\s\S]*?)<\/link>/.exec(it);
    if (!t || !l) continue;
    const title = dec(t[1]).replace(/\s+/g, " ").trim();
    let link = dec(l[1]).trim();
    const m = /[?&]url=([^&]+)/.exec(link);
    if (/apiclick/.test(link) && m) { try { link = decodeURIComponent(m[1]); } catch (_) {} }
    if (!/^https?:\/\//.test(link)) continue;
    if (title.length < 8) continue;
    out.push({ title, url: link });
  }
  return out;
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const h of list) {
    let key = h.url;
    try { const u = new URL(h.url); key = u.hostname.replace(/^www\./, "") + u.pathname; } catch (_) {}
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
  }
  return out;
}

function hasArabic(t) { return /[\u0600-\u06FF]/.test(String(t || "")); }

async function ddg(query, ms) {
  const out = [];
  const html = await grab("https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent(query), ms);
  if (!html) return out;
  const re = /<a[^>]+class="result-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const url = dec(m[1]);
    const title = dec(m[2].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    if (!/^https?:\/\//.test(url) || title.length < 8) continue;
    out.push({ title, url });
    if (out.length >= 8) break;
  }
  return out;
}

const FEEDS_AR = [
  "https://www.youm7.com/rss/SectionRss?SectionID=65",
  "https://feeds.bbci.co.uk/arabic/rss.xml",
  "https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9",
  "https://www.skynewsarabia.com/web/rss/1.xml"
];
const FEEDS_EN = [
  "https://feeds.bbci.co.uk/news/world/rss.xml",
  "https://www.aljazeera.com/xml/rss/all.xml",
  "https://feeds.npr.org/1001/rss.xml"
];

async function discover(query) {
  const q = encodeURIComponent(query);
  const ar = hasArabic(query);
  const [googleAr, googleEn, bing, duck] = await Promise.all([
    rss("https://news.google.com/rss/search?q=" + q + "&hl=ar&gl=EG&ceid=EG:ar", 9000),
    rss("https://news.google.com/rss/search?q=" + q + "&hl=en-US&gl=US&ceid=US:en", 9000),
    rss("https://www.bing.com/news/search?q=" + q + "&format=rss", 9000),
    ddg(query, 9000)
  ]);
  const used = [];
  if (googleAr.length) used.push("google-ar");
  if (googleEn.length) used.push("google-en");
  if (bing.length) used.push("bing");
  if (duck.length) used.push("ddg");

  let hits = dedupe([].concat(duck, googleAr, googleEn, bing)).filter((h) => !SKIP.test(h.url));

  if (hits.length < 3) {
    const feeds = ar ? FEEDS_AR : FEEDS_EN;
    const got = await Promise.all(feeds.map((u) => rss(u, 8000)));
    got.forEach((list, i) => { if (list.length) { used.push("feed" + i); hits = hits.concat(list); } });
    hits = dedupe(hits).filter((h) => !SKIP.test(h.url));
  }

  if (hits.length < 3) {
    for (const lang of ["ar", "en"]) {
      const j = await grab("https://" + lang + ".wikipedia.org/w/api.php?action=query&list=search&srsearch=" +
        q + "&format=json&srlimit=3&origin=*", 7000);
      try {
        const o = JSON.parse(j);
        const got = (o.query && o.query.search) || [];
        if (got.length) used.push("wiki-" + lang);
        for (const it of got) {
          hits.push({ title: it.title, url: "https://" + lang + ".wikipedia.org/wiki/" + encodeURIComponent(it.title.replace(/ /g, "_")) });
        }
      } catch (_) {}
      if (hits.length >= 4) break;
    }
  }
  discover.lastFeeds = used.join(",");
  return dedupe(hits).slice(0, 5);
}

async function readOne(h) {
  const u = new URL(h.url);
  if (/wikipedia\.org$/.test(u.hostname.replace(/^www\./, ""))) {
    const lang = u.hostname.split(".")[0];
    const title = decodeURIComponent(u.pathname.replace(/^\/wiki\//, ""));
    const j = await grab("https://" + lang + ".wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title), 7000);
    try {
      const o = JSON.parse(j);
      if (o.extract) return o.extract;
    } catch (_) {}
  }
  return tidy(await grab(READER + h.url, 12000)).slice(0, 2200);
}

function tidy(t) {
  const raw = String(t || "")
    .replace(/^Title:.*$/m, "")
    .replace(/^URL Source:.*$/m, "")
    .replace(/^Published Time:.*$/m, "")
    .replace(/^Markdown Content:\s*/m, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\((?:[^)]*)\)/g, "$1")
    .replace(/<[^>]{1,80}>/g, " ");
  const keep = [];
  for (const line of raw.split(/\r?\n/)) {
    const l = line.replace(/\s+/g, " ").trim();
    if (l.length < 55) continue;
    if (/^(home|menu|search|subscribe|sign in|log in|cookie|privacy|terms|share|follow|advertisement)\b/i.test(l)) continue;
    keep.push(l);
    if (keep.length >= 14) break;
  }
  return keep.join("\n");
}

async function searchContext(query, started) {
  const hits = await discover(query);
  if (!hits.length) return { text: "", sources: [] };

  const pages = await Promise.all(
    hits.slice(0, 4).map(async (h) => {
      if (Date.now() - started > DEADLINE_MS - 8000) return "";
      let body = await readOne(h);
      if (!body || body.length < 200) {
        const plain = await grab(h.url, 8000);
        if (plain && plain.length > 400) body = tidy(plain);
      }
      return body || "";
    })
  );

  const lines = [];
  const sources = [];
  hits.forEach((h, i) => {
    const body = (pages[i] || "").trim();
    if (body.length < 120) return;
    if (sources.length >= 4) return;
    let pretty = h.url;
    try { pretty = decodeURIComponent(h.url); } catch (_) {}
    sources.push({ n: sources.length + 1, title: h.title, url: pretty });
    lines.push("[" + sources.length + "] " + h.title + "\nURL: " + pretty + "\n" + body.slice(0, 1800));
  });
  if (!lines.length) return { text: "", sources: [] };

  return {
    sources,
    text:
      "Web results for: " + query + "\n\n" + lines.join("\n\n---\n\n") +
      "\n\nUse only the results above. Cite each claim with its number like [1]. " +
      "End the reply with a short list of the sources you actually used, one per line, as: [n] title - url. " +
      "If the results do not answer the question, say so plainly; never invent a source."
  };
}


// ---- abuse guard ------------------------------------------------------------
// 1) only the owner's page may call this route from a browser
// 2) a per-client fixed window keeps one copier from draining the key
const ALLOW_HOSTS = new Set(["nova-ai-wine-tau.vercel.app", "localhost", "127.0.0.1", "aliali42526272-ops.github.io"]); /* preview host: remove with the preview */
// the GitHub Pages preview he asked for; remove this line to close it again
const PREVIEW_ORIGIN = "https://aliali42526272-ops.github.io";
const CLIENT_HEADER = "x-nova-client";
const CLIENT_TOKEN = "nova-web-1";
const WINDOW_MS = 10 * 60 * 1000;
const PER_CLIENT = 40;
const GLOBAL_CAP = 400;
const hits = new Map();
let globalHits = [];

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
  return true; // non-browser client: no header to check, rate limit still applies
}

function allow(ip) {
  const now = Date.now();
  globalHits = globalHits.filter((t) => now - t < WINDOW_MS);
  if (globalHits.length >= GLOBAL_CAP) return { ok: false, retry: 60 };
  const row = hits.get(ip);
  if (!row || now - row.start > WINDOW_MS) {
    hits.set(ip, { start: now, n: 1 });
  } else {
    if (row.n >= PER_CLIENT) return { ok: false, retry: Math.ceil((WINDOW_MS - (now - row.start)) / 1000) };
    row.n += 1;
  }
  if (hits.size > 5000) hits.clear();
  globalHits.push(now);
  return { ok: true };
}
// ----------------------------------------------------------------------------

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  const reqOrigin = String(req.headers.origin || "");
  if (reqOrigin === PREVIEW_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", PREVIEW_ORIGIN);
    res.setHeader("Access-Control-Allow-Headers", "content-type, x-nova-client, x-freeai-token");
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method === "GET") {
    const q = req.query || {};
    if (q.models === "1" || q.models === "true") {
      const ft = freeaiKey(req);
      if (!ft) { res.status(200).json({ ok: false, error: "no_token", models: [] }); return; }
      const c0 = new AbortController();
      const t0 = setTimeout(() => c0.abort(), 15000);
      try {
        const r0 = await fetch(FREEAI_BASE + "/models", { headers: { Authorization: "Bearer " + ft }, signal: c0.signal });
        clearTimeout(t0);
        if (!r0.ok) { res.status(200).json({ ok: false, error: "upstream_" + r0.status, models: [] }); return; }
        const j0 = await r0.json();
        const list = Array.isArray(j0 && j0.data) ? j0.data : Array.isArray(j0) ? j0 : [];
        const models = list.map((m) => ({
          id: String(m.id || ""),
          name: String(m.name || m.id || ""),
          note: String(m.description || "").slice(0, 160),
          ctx: Number(m.context_length) || 0
        })).filter((m) => m.id);
        res.status(200).json({ ok: true, models: models });
      } catch (e) {
        clearTimeout(t0);
        res.status(200).json({ ok: false, error: "unreachable", models: [] });
      }
      return;
    }
    const has = key().length > 10 || freeaiKey(req).length > 10;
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

  if (!sameOrigin(req)) {
    res.status(403).json({ ok: false, error: "origin" });
    return;
  }

  // the page identifies itself with a header no plain copier sends
  if (String(req.headers[CLIENT_HEADER] || "").trim() !== CLIENT_TOKEN) {
    res.status(403).json({ ok: false, error: "client" });
    return;
  }

  const ip = clientIp(req);
  const gate = allow(ip);
  if (!gate.ok) {
    res.setHeader("Retry-After", String(gate.retry || 60));
    res.status(429).json({ ok: false, error: "rate" });
    return;
  }

  const k = key();

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  if (!body || !Array.isArray(body.messages)) {
    res.status(400).json({ ok: false, error: "bad_body" });
    return;
  }

  const started = Date.now();
  const wantsSearch = body.search === true;
  delete body.search;

  const requestedModel = String(body.model || "");
  const useFreeAI = isFreeAI(requestedModel);
  if (useFreeAI) {
    const fk = freeaiKey(req);
    if (!fk) {
      res.status(503).json({ ok: false, error: "no_freeai_token" });
      return;
    }
    body.model = requestedModel;
  } else {
    if (!k) {
      res.status(503).json({ ok: false, error: "no_key" });
      return;
    }
    body.model = REAL[requestedModel] || DEFAULT_REAL;
  }
  // Gemini answers in one pass; the FreeAI models spend most of their budget on
  // hidden reasoning before they write a single file, so they need a taller
  // ceiling or they return an empty message.
  const MAX_OUT = useFreeAI ? 16000 : 2048; // server owns the output ceiling; the client cannot raise it
  const wantTok = Number(body.max_tokens) || 0;
  const floor = useFreeAI ? 8000 : 64;
  body.max_tokens = Math.max(floor, Math.min(Math.max(wantTok, floor), MAX_OUT));

  if (wantsSearch) {
    const lastUser = [...body.messages].reverse().find((m) => m.role === "user");
    const q = typeof lastUser?.content === "string"
      ? lastUser.content
      : Array.isArray(lastUser?.content)
        ? lastUser.content.map((p) => p.text || "").join(" ")
        : "";
    try {
      const ctx = await searchContext(String(q).slice(0, 400), started);
      if (ctx.text) {
        body.messages = body.messages.concat([{ role: "system", content: ctx.text }]);
      } else {
        body.messages = body.messages.concat([{
          role: "system",
          content: "The web search returned nothing usable. Say you could not find sources this time; do not invent any."
        }]);
      }
      res.setHeader("X-Nova-Sources", String(ctx.sources.length));
    } catch (_) {}
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), useFreeAI ? 190000 : 120000);

  try {
    const upstreamUrl = useFreeAI ? FREEAI_UPSTREAM : UPSTREAM;
    const upstreamKey = useFreeAI ? freeaiKey(req) : k;
    const upstream = await fetch(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + upstreamKey },
      body: JSON.stringify(body),
      signal: controller.signal
    });

    if (!upstream.ok) {
      // upstream detail stays on the server: no status text, no body, no model
      let detail = "";
      try { detail = (await upstream.text()).slice(0, 400); } catch (_) {}
      console.error("upstream " + upstream.status + ": " + detail);
      res.status(502).json({ ok: false, error: "nova_unavailable", message: "NOVA is busy right now. Try again in a moment." });
      return;
    }

    res.status(200);
    const ctype = upstream.headers.get("content-type") || "text/event-stream";
    res.setHeader("Content-Type", ctype);

    if (!upstream.body) {
      const text = await upstream.text();
      res.send(scrubText(text));
      return;
    }

    const reader = upstream.body.getReader();
    const td = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += td.decode(value, { stream: true });
      const cut = buf.lastIndexOf("\n");
      if (cut < 0) continue;
      const head = buf.slice(0, cut + 1);
      buf = buf.slice(cut + 1);
      res.write(scrub(head));
    }
    if (buf) res.write(scrub(buf));
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      console.error("nova route error: " + String((err && err.message) || err));
      res.status(502).json({ ok: false, error: "nova_unavailable", message: "NOVA is busy right now. Try again in a moment." });
    } else {
      try { res.end(); } catch (_) {}
    }
  } finally {
    clearTimeout(timer);
  }
};

// local test hook; harmless in production
module.exports._debug = { discover, searchContext, tidy };

// build trigger: keeps the provider path and the mirror CORS header in one deployment.
