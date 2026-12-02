const SITE = "tianyayingxue.cn";
const PUBLIC_CDN = "https://img.tianyayingxue.cn/yingxue-published-cases/v1";
const NODE =
  /^\/production-library\/case-media\/case-[a-f0-9]{32}\/[a-f0-9]{64}\.(?:webp|jpg|png|mp4|mp3|wav|glb)$/;

// The legacy proxy and public case catalogue use this immutable cache key.
const DELIVERY_QUERY = "?delivery=20261103";
const REQUEST_HEADERS = [
  "range",
  "if-range",
  "if-none-match",
  "if-match",
  "if-modified-since",
  "if-unmodified-since",
];
const RESPONSE_HEADERS = [
  "accept-ranges",
  "cache-control",
  "content-encoding",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "last-modified",
  "vary",
];

export default {
  async fetch(request) {
    const { hostname, pathname } = new URL(request.url);
    if (hostname !== SITE) return new Response(null, { status: 404 });
    if (!NODE.test(pathname)) return fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, {
        status: 405,
        headers: { Allow: "GET, HEAD" },
      });
    }

    const headers = new Headers({ "Accept-Encoding": "identity" });
    for (const name of REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const cdn = await fetch(PUBLIC_CDN + pathname + DELIVERY_QUERY, {
      method: request.method,
      headers,
      redirect: "manual",
    });
    if (cdn.status === 404) {
      if (cdn.body) await cdn.body.cancel();
      return fetch(request);
    }
    // Keep R2's representation on the site origin. Redirects or CDN error
    // pages must never be stored under an immutable public media URL.
    if (cdn.status >= 300 && cdn.status < 400 && cdn.status !== 304) {
      if (cdn.body) await cdn.body.cancel();
      return new Response(null, {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      });
    }
    const output = new Headers();
    for (const name of RESPONSE_HEADERS) {
      const value = cdn.headers.get(name);
      if (value !== null) output.set(name, value);
    }
    if (cdn.status >= 400) output.set("Cache-Control", "no-store");
    output.set("X-Content-Type-Options", "nosniff");
    output.set("X-Yingxue-Media-Delivery", "r2-edge");
    const cacheStatus = cdn.headers.get("CF-Cache-Status");
    if (cacheStatus) output.set("X-Yingxue-Media-Cache", cacheStatus);

    return new Response(cdn.body, {
      status: cdn.status,
      headers: output,
      encodeBody: "manual",
    });
  },
};
