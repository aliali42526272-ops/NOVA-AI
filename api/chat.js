// NOVA backend: one stateless route. The key lives in a Vercel environment
// variable, never in the page. No database, no storage, nothing that can bill.
//
// search:true  ->  the function really searches, reads the top pages, hands the
//                  excerpts to the model and makes it cite them.

const UPSTREAM = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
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

  const started = Date.now();
  const wantsSearch = body.search === true;
  delete body.search;

  if (!body.model) body.model = "gemini-3.5-flash-lite";
  if (!body.max_tokens || body.max_tokens > 8192) body.max_tokens = Math.min(body.max_tokens || 4096, 8192);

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
      try { res.setHeader("X-Nova-Feeds", String(discover.lastFeeds || "")); } catch (_) {}
    } catch (_) {}
  }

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
      res.status(502).json({ ok: false, error: String((err && err.message) || err) });
    } else {
      try { res.end(); } catch (_) {}
    }
  } finally {
    clearTimeout(timer);
  }
};

// local test hook; harmless in production
module.exports._debug = { discover, searchContext, tidy };
