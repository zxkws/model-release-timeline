# AI Model Release Timeline

Live, reverse-chronological AI model release timeline with a **dynamically computed rolling window** (no hardcoded date ranges), modality tags, and crawled paper/review/benchmark links.

## Features

- **Dynamic Rolling Window**: Select `7d`, `14d`, `30d`, `90d`, or a custom date range (`from`/`to`) computed from today on every visit.
- **Multi-Source Live Aggregation (`/api/models`)**:
  - **Hugging Face API**: Queries multiple pipeline tags (`text-generation`, `image-text-to-text`, `any-to-any`, `audio-text-to-text`) plus an official lab org watchlist (`meta-models`, `meta-llama`, `Qwen`, `deepseek-ai`, `zai-org`, `mistralai`, `nvidia`, `google`, `allenai`, `moonshotai`, `tencent`, etc.), filtering out community quantizations/fine-tunes.
  - **OpenRouter Public API**: `/api/v1/models`
  - **models.dev Catalog**: `https://models.dev/api.json`
  - **Verified Curated Baseline**: `data/models.json` (entries automatically age out as the window rolls forward).
- **Lightweight Article, Paper & Review Crawler**:
  - **Hugging Face Daily Papers** (`huggingface.co/api/daily_papers`)
  - **Hacker News Algolia API** (`hn.algolia.com/api/v1/search_by_date`)
  - **RSS/Atom Feeds**: [Freedidi](https://www.freedidi.com/feed) (Chinese model reviews), Hugging Face Blog RSS, and Simon Willison's Atom feed.
  - **X (`x.com`)**: Verified direct X links when available, plus a one-click **`X 搜索`** live search link under every model.
- **Clean Scannable Cards**: No bloated marketing paragraphs — displays release date, model name, provider, type (`Open Weights` / `Proprietary`), license/params, color-coded modality badges (`多模态`, `文本`, `视觉`, `语音`, `视频`, `代码`, `图像生成`, `Embedding`), and verified links.

## Local Validation & Crawler Script

```bash
npm run build
node scripts/crawl-links.mjs 30
```

## API Endpoint

- `GET /api/models?days=30` (default rolling 30 days)
- `GET /api/models?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/models?days=30&refresh=1` (bypass edge cache)

Cached with `Cache-Control: s-maxage=900, stale-while-revalidate=1800`.

## Deployment

Deployed as a static site + Node.js Serverless Function on Vercel (`vercel.json` configures `outputDirectory: "."` and bundles `data/models.json` into `api/models.js`).
