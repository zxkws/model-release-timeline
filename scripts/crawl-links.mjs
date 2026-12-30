import apiHandler from "../api/models.js";

const mockRes = {
  headers: {},
  statusCode: 200,
  setHeader(k, v) { this.headers[k] = v; },
  status(code) { this.statusCode = code; return this; },
  json(payload) {
    console.log(JSON.stringify({
      windowStart: payload.windowStart,
      windowEnd: payload.windowEnd,
      days: payload.days,
      sources: payload.sources,
      crawledLinksAttached: payload.crawledLinksAttached,
      totalModels: payload.models.length,
    }, null, 2));
  },
};

apiHandler({ query: { days: process.argv[2] || "30", refresh: "1" } }, mockRes);
