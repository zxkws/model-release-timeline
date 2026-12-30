const fs = require("fs");
const path = require("path");

const OFFICIAL_HF_ORGS = [
  "meta-models", "meta-llama", "Qwen", "deepseek-ai", "zai-org", "THUDM",
  "moonshotai", "mistralai", "nvidia", "google", "allenai", "openbmb",
  "MiniMaxAI", "stepfun-ai", "inclusionAI", "tencent", "Tencent-Hunyuan",
  "microsoft", "Amazon-FMR", "PrimeIntellect", "CohereLabs", "CohereForAI",
  "ibm-granite", "ByteDance-Seed", "xiaomi", "Zyphra",
];

const OFFICIAL_HF_ORGS_LOWER = new Set(OFFICIAL_HF_ORGS.map((o) => o.toLowerCase()));
const HF_PIPELINES = ["text-generation", "image-text-to-text", "any-to-any", "audio-text-to-text", "text-to-image", "image-to-image"];
const NOISE_PATTERNS = ["gguf", "awq", "gptq", "exl2", "abliterated", "uncensored", "bnb-4bit", "mlx-community"];

function toIsoDate(d) {
  return d.toISOString().slice(0, 10);
}

function isValidIsoDate(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function computeWindow(query) {
  const now = new Date();
  if (isValidIsoDate(query.from) && isValidIsoDate(query.to) && query.from <= query.to) {
    const startMs = Date.parse(`${query.from}T00:00:00Z`);
    const endMs = Date.parse(`${query.to}T00:00:00Z`);
    return {
      windowStart: query.from,
      windowEnd: query.to,
      days: Math.max(1, Math.round((endMs - startMs) / 86400000) + 1),
      mode: "custom",
    };
  }
  const parsed = parseInt(String(query.days || "30"), 10);
  const days = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 365) : 30;
  const endDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startDate = new Date(endDate.getTime() - (days - 1) * 86400000);
  return { windowStart: toIsoDate(startDate), windowEnd: toIsoDate(endDate), days, mode: "rolling" };
}


function inferModalities({ name = '', id = '', pipeline = '', inputMods = [], outputMods = [], explicit = [] }) {
  if (Array.isArray(explicit) && explicit.length > 0) return explicit;
  const set = new Set();
  const s = (name + ' ' + id).toLowerCase();
  const inp = (inputMods || []).map(x => String(x).toLowerCase());
  const out = (outputMods || []).map(x => String(x).toLowerCase());
  const p = String(pipeline || '').toLowerCase();

  if (p === 'image-text-to-text') { set.add('多模态'); set.add('视觉'); set.add('文本'); }
  else if (p === 'video-text-to-text') { set.add('多模态'); set.add('视频'); set.add('视觉'); set.add('文本'); }
  else if (p === 'audio-text-to-text' || p === 'automatic-speech-recognition' || p === 'text-to-speech') { set.add('语音'); set.add('文本'); }
  else if (p === 'any-to-any') { set.add('多模态'); set.add('文本'); set.add('视觉'); set.add('语音'); }
  else if (p === 'text-to-image') { set.add('图像生成'); }
  else if (p === 'feature-extraction' || s.includes('embed')) { set.add('Embedding'); }

  if (inp.includes('image') || inp.includes('vision')) { set.add('视觉'); set.add('多模态'); }
  if (inp.includes('video') || out.includes('video')) { set.add('视频'); set.add('多模态'); }
  if (inp.includes('audio') || out.includes('audio') || s.includes('voxtral') || s.includes('tts') || s.includes('transcribe') || s.includes('whisper') || s.includes('duplex') || s.includes('voice')) { set.add('语音'); }
  if (out.includes('image') && !s.includes('text-to-text')) { set.add('图像生成'); }
  if (inp.includes('text') || out.includes('text') || p === 'text-generation') { set.add('文本'); }

  if (/(coder|codex|swe-|devstral|codestral|glm-5.4|ergo|code)/.test(s)) set.add('代码');
  if (set.size === 0) set.add('文本');
  if (set.has('视觉') && set.has('文本')) set.add('多模态');
  if (set.has('语音') && set.has('视觉')) set.add('多模态');
  return Array.from(set);
}

function normalizeKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[a-z0-9._-]+\s*:\s*/i, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/:free$/i, "")
    .replace(/[^a-z0-9]+/g, "");
}

function inferKind(link) {
  if (link.kind) return link.kind;
  const u = String(link.url || "").toLowerCase();
  const t = String(link.title || "").toLowerCase();
  if (u.includes("arxiv.org") || u.includes("/papers/") || t.includes("paper")) return "Paper";
  if (u.includes("artificialanalysis") || u.includes("lmarena") || u.includes("llm-stats") || t.includes("benchmark") || t.includes("eval")) return "Bench";
  if (u.includes("huggingface.co/") && !u.includes("/blog/")) return "Card";
  if (u.includes("x.com/") || u.includes("twitter.com/")) return "X";
  if (u.includes("news.ycombinator.com")) return "HN";
  return "Article";
}

function matchTokensForModel(name) {
  const clean = String(name || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[_/]+/g, " ")
    .trim();
  const lower = clean.toLowerCase();
  if (lower.length < 4) return [];
  const variants = new Set([lower]);
  // Also match hyphen/space normalized phrase
  variants.add(lower.replace(/-/g, " "));
  return Array.from(variants).filter((v) => v.length >= 4);
}

async function fetchTextWithTimeout(url, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "model-release-timeline/2.1" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const text = await fetchTextWithTimeout(url, timeoutMs);
  return JSON.parse(text);
}

function inferTypeFromOpenRouter(model) {
  const id = String(model.id || "").toLowerCase();
  const name = String(model.name || "").toLowerCase();
  if (
    id.includes(":free") ||
    name.includes("open") ||
    /^(qwen|deepseek|mistralai|meta-llama|meta|nvidia|allenai|tencent|z-ai|inclusionai)\//.test(id)
  ) return "open-weight";
  return "proprietary";
}

async function fetchOpenRouter(windowStart, windowEnd) {
  const payload = await fetchJsonWithTimeout("https://openrouter.ai/api/v1/models", 5000);
  const results = [];
  for (const m of Array.isArray(payload.data) ? payload.data : []) {
    if (!m?.created || !m?.id) continue;
    const publishedDate = new Date(m.created * 1000);
    const date = toIsoDate(publishedDate);
    if (date < windowStart || date > windowEnd) continue;
    const providerSlug = m.id.split("/")[0] || "unknown";
    const provider = providerSlug.charAt(0).toUpperCase() + providerSlug.slice(1);
    const name = String(m.name || m.id).replace(/^[A-Za-z0-9.\s-]+:\s*/, "");
    const contextK = m.context_length ? `${Math.round(m.context_length / 1000)}K context` : "";
    const type = inferTypeFromOpenRouter(m);
    results.push({
      id: `or-${m.id.replace(/[^a-zA-Z0-9_-]+/g, "-")}`,
      date,
      publishedAt: publishedDate.toISOString(),
      name,
      provider,
      type,
      license: type === "open-weight" ? "Open Weights" : "Proprietary",
      params: contextK,
      modalities: inferModalities({ name, id: m.id, inputMods: m.architecture?.input_modalities || [], outputMods: m.architecture?.output_modalities || [] }),
      sourceTag: "OpenRouter Live",
      evalLinks: [
        { title: `${name} on OpenRouter`, source: "OpenRouter", kind: "Card", url: `https://openrouter.ai/${m.id}` },
        { title: "Artificial Analysis Leaderboard", source: "Artificial Analysis", kind: "Bench", url: "https://artificialanalysis.ai/leaderboards/models" },
      ],
    });
  }
  return results;
}

function mapHfModel(m, windowStart, windowEnd) {
  if (!m?.id || !m?.createdAt) return null;
  const owner = String(m.id.split("/")[0] || "");
  if (!OFFICIAL_HF_ORGS_LOWER.has(owner.toLowerCase())) return null;
  const lower = m.id.toLowerCase();
  if (NOISE_PATTERNS.some((p) => lower.includes(p))) return null;
  const publishedDate = new Date(m.createdAt);
  if (Number.isNaN(publishedDate.getTime())) return null;
  const date = toIsoDate(publishedDate);
  if (date < windowStart || date > windowEnd) return null;
  const modelShort = m.id.split("/")[1] || m.id;
  return {
    id: `hf-${m.id.replace(/[^a-zA-Z0-9_-]+/g, "-")}`,
    date,
    publishedAt: publishedDate.toISOString(),
    name: modelShort,
    provider: owner,
    type: "open-weight",
    license: "Open Weights",
    params: m.pipeline_tag || "",
    modalities: inferModalities({ name: modelShort, id: m.id, pipeline: m.pipeline_tag || "" }),
    sourceTag: "Hugging Face Live",
    evalLinks: [
      { title: `${m.id} Model Card`, source: "Hugging Face", kind: "Card", url: `https://huggingface.co/${m.id}` },
    ],
  };
}

async function fetchHuggingFace(windowStart, windowEnd) {
  const urls = [
    ...HF_PIPELINES.map((tag) => `https://huggingface.co/api/models?sort=createdAt&direction=-1&limit=40&filter=${encodeURIComponent(tag)}`),
    ...OFFICIAL_HF_ORGS.map((org) => `https://huggingface.co/api/models?author=${encodeURIComponent(org)}&sort=createdAt&direction=-1&limit=10`),
  ];
  const settled = await Promise.allSettled(urls.map((u) => fetchJsonWithTimeout(u, 4500)));
  let okCount = 0;
  const seenIds = new Set();
  const results = [];
  for (const s of settled) {
    if (s.status !== "fulfilled" || !Array.isArray(s.value)) continue;
    okCount++;
    for (const raw of s.value) {
      if (!raw?.id || seenIds.has(raw.id)) continue;
      const mapped = mapHfModel(raw, windowStart, windowEnd);
      if (mapped) {
        seenIds.add(raw.id);
        results.push(mapped);
      }
    }
  }
  if (okCount === 0) throw new Error("All HF queries failed");
  return results;
}

async function fetchModelsDev(windowStart, windowEnd) {
  const payload = await fetchJsonWithTimeout("https://models.dev/api.json", 5000);
  if (!payload || typeof payload !== "object") return [];
  const results = [];
  for (const [providerKey, providerObj] of Object.entries(payload)) {
    if (!providerObj?.models || typeof providerObj.models !== "object") continue;
    const providerName = providerObj.name || providerKey;
    for (const [modelId, m] of Object.entries(providerObj.models)) {
      if (!m || !isValidIsoDate(m.release_date)) continue;
      if (m.release_date < windowStart || m.release_date > windowEnd) continue;
      const isOpen = Boolean(m.open_weights);
      const ctx = m.limit?.context ? `${Math.round(m.limit.context / 1000)}K context` : "";
      results.push({
        id: `md-${providerKey}-${modelId}`.replace(/[^a-zA-Z0-9_-]+/g, "-"),
        date: m.release_date,
        publishedAt: `${m.release_date}T00:00:00Z`,
        name: m.name || modelId,
        provider: providerName,
        type: isOpen ? "open-weight" : "proprietary",
        license: isOpen ? "Open Weights" : "Proprietary",
        params: ctx,
        modalities: inferModalities({ name: m.name || modelId, id: modelId, inputMods: m.modalities?.input || [], outputMods: m.modalities?.output || [] }),
        sourceTag: "models.dev Live",
        evalLinks: [
          { title: "models.dev Model Catalog", source: "models.dev", kind: "Card", url: "https://models.dev/" },
        ],
      });
    }
  }
  return results;
}

// --- Lightweight Article / Paper / Discussion Crawler ---
async function crawlDailyPapers() {
  const rows = await fetchJsonWithTimeout("https://huggingface.co/api/daily_papers?limit=100", 4000);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r?.paper?.id && r?.paper?.title)
    .map((r) => ({
      title: String(r.paper.title).replace(/\s+/g, " ").trim(),
      source: "HF Papers",
      kind: "Paper",
      url: `https://huggingface.co/papers/${r.paper.id}`,
      text: `${r.paper.title} ${r.paper.summary || ""}`.toLowerCase(),
    }));
}

async function crawlHackerNews() {
  const url = "https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=points>25&hitsPerPage=100";
  const payload = await fetchJsonWithTimeout(url, 4000);
  const hits = Array.isArray(payload.hits) ? payload.hits : [];
  return hits
    .filter((h) => h?.title && (h.url || h.objectID))
    .map((h) => ({
      title: String(h.title).trim(),
      source: (h.url && /x\.com|twitter\.com/i.test(h.url)) ? "X" : (h.url ? "HN Article" : "Hacker News"),
      kind: (h.url && /x\.com|twitter\.com/i.test(h.url)) ? "X" : (h.url ? "Article" : "HN"),
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      text: String(h.title).toLowerCase(),
    }));
}

function parseRssOrAtom(xml, sourceLabel, kind = "Article") {
  const items = [];
  const blockRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
  let match;
  while ((match = blockRegex.exec(xml)) !== null) {
    const block = match[1];
    const titleMatch = block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
    const linkMatch =
      block.match(/<link[^>]+href=["']([^"']+)["']/i) ||
      block.match(/<link[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i);
    if (!titleMatch || !linkMatch) continue;
    const title = titleMatch[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const url = linkMatch[1].trim();
    if (!title || !url.startsWith("http")) continue;
    items.push({ title, source: sourceLabel, kind, url, text: (title + " " + block.slice(0, 600).replace(/<[^>]+>/g, " ")).toLowerCase() });
  }
  return items;
}

async function crawlBlogs() {
  const feeds = [
    { url: "https://www.freedidi.com/feed", label: "Freedidi", kind: "Bench" },
    { url: "https://www.ithome.com/rss/", label: "IT之家", kind: "Article" },
    { url: "https://huggingface.co/blog/feed.xml", label: "HF Blog", kind: "Article" },
    { url: "https://simonwillison.net/atom/everything/", label: "Simon Willison", kind: "Article" },
  ];
  const settled = await Promise.allSettled(
    feeds.map((f) => fetchTextWithTimeout(f.url, 3500).then((xml) => parseRssOrAtom(xml, f.label, f.kind)))
  );
  let ok = 0;
  const items = [];
  for (const s of settled) {
    if (s.status === "fulfilled") {
      ok++;
      items.push(...s.value);
    }
  }
  if (ok === 0) throw new Error("All RSS feeds failed");
  return items;
}

function attachCrawledLinks(models, crawledItems) {
  if (!crawledItems.length) return 0;
  let attached = 0;
  for (const m of models) {
    const tokens = matchTokensForModel(m.name);
    if (!tokens.length) continue;
    const existingUrls = new Set((m.evalLinks || []).map((l) => l.url));
    for (const item of crawledItems) {
      if ((m.evalLinks || []).length >= 6) break;
      if (existingUrls.has(item.url)) continue;
      if (tokens.some((t) => item.text.includes(t))) {
        m.evalLinks.push({
          title: item.title,
          source: item.source,
          kind: item.kind,
          url: item.url,
        });
        existingUrls.add(item.url);
        attached++;
      }
    }
  }
  return attached;
}

function loadCuratedBaseline(windowStart, windowEnd) {
  try {
    const filePath = path.join(process.cwd(), "data", "models.json");
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return (Array.isArray(parsed.models) ? parsed.models : [])
      .map((m) => ({
        id: m.id,
        date: m.date,
        publishedAt: m.publishedAt || `${m.date}T00:00:00Z`,
        name: m.name,
        provider: m.provider,
        type: m.type,
        license: m.license,
        params: m.params,
        modalities: inferModalities({ name: m.name, id: m.id, explicit: m.modalities }),
        sourceTag: m.sourceTag || "Verified Curated",
        evalLinks: (m.evalLinks || []).map((l) => ({ ...l, kind: inferKind(l) })),
      }))
      .filter((m) => m.date >= windowStart && m.date <= windowEnd);
  } catch {
    return [];
  }
}

function mergeModels(groups) {
  const byKey = new Map();
  for (const list of groups) {
    for (const m of list) {
      const key = normalizeKey(m.name);
      if (!key) continue;
      if (!byKey.has(key)) {
        byKey.set(key, {
          ...m,
          evalLinks: (m.evalLinks || []).map((l) => ({ ...l, kind: inferKind(l) })),
        });
      } else {
        const existing = byKey.get(key);
        const existingUrls = new Set((existing.evalLinks || []).map((l) => l.url));
        if (Array.isArray(m.modalities)) { existing.modalities = Array.from(new Set([...(existing.modalities || []), ...m.modalities])); }
        for (const link of m.evalLinks || []) {
          if (link?.url && !existingUrls.has(link.url) && existing.evalLinks.length < 6) {
            existing.evalLinks.push({ ...link, kind: inferKind(link) });
            existingUrls.add(link.url);
          }
        }
      }
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)
  );
}

module.exports = async function handler(req, res) {
  const query = req.query || {};
  const forceRefresh = query.refresh === "1" || query.refresh === "true";
  const { windowStart, windowEnd, days, mode } = computeWindow(query);
  res.setHeader(
    "Cache-Control",
    forceRefresh ? "no-store, max-age=0" : "s-maxage=900, stale-while-revalidate=1800"
  );

  const curated = loadCuratedBaseline(windowStart, windowEnd);
  const [hfS, orS, mdS, papersS, hnS, blogsS] = await Promise.allSettled([
    fetchHuggingFace(windowStart, windowEnd),
    fetchOpenRouter(windowStart, windowEnd),
    fetchModelsDev(windowStart, windowEnd),
    crawlDailyPapers(),
    crawlHackerNews(),
    crawlBlogs(),
  ]);

  const hfModels = hfS.status === "fulfilled" ? hfS.value : [];
  const orModels = orS.status === "fulfilled" ? orS.value : [];
  const mdModels = mdS.status === "fulfilled" ? mdS.value : [];
  const papers = papersS.status === "fulfilled" ? papersS.value : [];
  const hnItems = hnS.status === "fulfilled" ? hnS.value : [];
  const blogItems = blogsS.status === "fulfilled" ? blogsS.value : [];

  const merged = mergeModels([curated, hfModels, mdModels, orModels]);
  const crawledLinksAttached = attachCrawledLinks(merged, [...papers, ...hnItems, ...blogItems]);

  res.status(200).json({
    fetchedAt: new Date().toISOString(),
    windowStart,
    windowEnd,
    days,
    mode,
    crawledLinksAttached,
    sources: {
      curated: { ok: true, count: curated.length },
      huggingface: hfS.status === "fulfilled" ? { ok: true, count: hfModels.length } : { ok: false, count: 0 },
      openrouter: orS.status === "fulfilled" ? { ok: true, count: orModels.length } : { ok: false, count: 0 },
      modelsdev: mdS.status === "fulfilled" ? { ok: true, count: mdModels.length } : { ok: false, count: 0 },
      papers: papersS.status === "fulfilled" ? { ok: true, count: papers.length } : { ok: false, count: 0 },
      hn: hnS.status === "fulfilled" ? { ok: true, count: hnItems.length } : { ok: false, count: 0 },
      blogs: blogsS.status === "fulfilled" ? { ok: true, count: blogItems.length } : { ok: false, count: 0 },
    },
    models: merged,
  });
};
