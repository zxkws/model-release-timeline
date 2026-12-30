import fs from "fs";
import path from "path";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const apiHandler = require("../api/models.js");

const DAYS = process.argv[2] || "90";
const DATA_PATH = path.join(process.cwd(), "data", "models.json");

function readExisting() {
  try {
    const raw = fs.readFileSync(DATA_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.models) ? parsed.models : [];
  } catch {
    return [];
  }
}

function normalizeKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^[a-z0-9._-]+\s*:\s*/i, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/:free$/i, "")
    .replace(/[^a-z0-9]+/g, "");
}

function mergeLinks(baseLinks = [], newLinks = []) {
  const seen = new Set();
  const out = [];
  for (const l of [...baseLinks, ...newLinks]) {
    if (!l?.url || seen.has(l.url) || out.length >= 6) continue;
    seen.add(l.url);
    out.push({
      title: l.title,
      source: l.source,
      kind: l.kind,
      url: l.url,
    });
  }
  return out;
}

function run() {
  const existing = readExisting();
  const mockRes = {
    headers: {},
    statusCode: 200,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) {
      const liveModels = Array.isArray(payload.models) ? payload.models : [];
      const byKey = new Map();

      // Seed with existing curated/persisted records so verified links & X posts are never lost
      for (const m of existing) {
        const key = normalizeKey(m.name);
        if (!key) continue;
        byKey.set(key, {
          id: m.id,
          date: m.date,
          publishedAt: m.publishedAt || `${m.date}T00:00:00Z`,
          name: m.name,
          provider: m.provider,
          type: m.type,
          license: m.license,
          params: m.params,
          modalities: Array.isArray(m.modalities) ? m.modalities : ["文本"],
          sourceTag: m.sourceTag || "Verified Curated",
          evalLinks: Array.isArray(m.evalLinks) ? m.evalLinks : [],
        });
      }

      // Merge fresh crawled models & links
      for (const m of liveModels) {
        const key = normalizeKey(m.name);
        if (!key) continue;
        if (!byKey.has(key)) {
          byKey.set(key, {
            id: m.id,
            date: m.date,
            publishedAt: m.publishedAt || `${m.date}T00:00:00Z`,
            name: m.name,
            provider: m.provider,
            type: m.type,
            license: m.license,
            params: m.params,
            modalities: Array.isArray(m.modalities) ? m.modalities : ["文本"],
            sourceTag: m.sourceTag || "Live Feed",
            evalLinks: mergeLinks([], m.evalLinks),
          });
        } else {
          const prev = byKey.get(key);
          prev.modalities = Array.from(new Set([...(prev.modalities || []), ...(m.modalities || [])]));
          prev.evalLinks = mergeLinks(prev.evalLinks, m.evalLinks);
        }
      }

      // Keep rolling retention within windowStart..windowEnd (no stale bloat forever)
      const cutoff = payload.windowStart;
      const merged = Array.from(byKey.values())
        .filter((m) => m.date >= cutoff || m.sourceTag === "Verified Curated")
        .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));

      fs.writeFileSync(DATA_PATH, JSON.stringify({ models: merged }, null, 2) + "\n");
      console.log(JSON.stringify({
        windowStart: payload.windowStart,
        windowEnd: payload.windowEnd,
        days: payload.days,
        sources: payload.sources,
        crawledLinksAttached: payload.crawledLinksAttached,
        savedModels: merged.length,
      }, null, 2));
    },
  };

  apiHandler({ query: { days: DAYS, refresh: "1" } }, mockRes);
}

run();
