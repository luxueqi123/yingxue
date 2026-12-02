import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, test } from "node:test";

const { Miniflare } = createRequire(import.meta.url)("miniflare");
const site = "https://tianyayingxue.cn";
const directory = "/production-library/case-media/case-" + "a".repeat(32) + "/";
const node = directory + "b".repeat(64) + ".mp4";
const cdn = "https://img.tianyayingxue.cn/yingxue-published-cases/v1";
const calls = [];
let reply;

const mf = new Miniflare({
  workers: [
    {
      config: {
        name: "featured-case-media",
        compatibilityDate: "2026-07-01",
        manifest: {
          mainModule: "worker.mjs",
          modules: {
            "worker.mjs": {
              type: "esm",
              contents: readFileSync(
                new URL("./worker.mjs", import.meta.url),
                "utf8",
              ),
            },
          },
        },
      },
      dev: {
        outboundService: {
          type: "fetcher",
          handler(request) {
            calls.push({
              url: request.url,
              method: request.method,
              headers: request.headers,
            });
            if (new URL(request.url).origin === site)
              return new Response("legacy", { status: 202 });
            return reply(request);
          },
        },
      },
    },
  ],
});

after(() => mf.dispose());

test("only public conditional and range headers reach the existing CDN cache key", async () => {
  const headers = {
    Range: "bytes=4-7",
    "If-Range": '"123"',
    "If-None-Match": '"456"',
    "If-Modified-Since": "Mon, 02 Nov 2026 20:41:22 GMT",
    "If-Match": '"123"',
    "If-Unmodified-Since": "Tue, 03 Nov 2026 20:41:22 GMT",
  };
  reply = () =>
    new Response("4567", {
      status: 206,
      headers: {
        "Content-Range": "bytes 4-7/16",
        "Content-Type": "video/mp4",
        ETag: '"123"',
        "Cache-Control": "public, max-age=31536000, immutable",
        "CF-Cache-Status": "HIT",
        "Set-Cookie": "ignore=this",
        Location: "https://invalid.example",
      },
    });
  const response = await mf.dispatchFetch(site + node + "?unrelated=query", {
    headers: {
      ...headers,
      Cookie: "test=private",
      Authorization: "Bearer fixture",
      Referer: site + "/private",
      "X-Custom": "private",
    },
  });
  const seen = calls.at(-1);
  assert.equal(seen.url, cdn + node + "?delivery=20261103");
  assert.equal(seen.method, "GET");
  for (const [field, value] of Object.entries(headers))
    assert.equal(seen.headers.get(field), value);
  for (const field of ["cookie", "authorization", "referer", "x-custom"])
    assert.equal(seen.headers.get(field), null);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 4-7/16");
  assert.equal(response.headers.get("Content-Type"), "video/mp4");
  assert.equal(response.headers.get("ETag"), '"123"');
  assert.equal(response.headers.get("X-Yingxue-Media-Delivery"), "r2-edge");
  assert.equal(response.headers.get("X-Yingxue-Media-Cache"), "HIT");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(response.headers.get("Location"), null);
  assert.equal(await response.text(), "4567");
});

test("preserve CDN status and representation semantics", async () => {
  for (const [method, status, data, extra] of [
    ["GET", 200, "whole", {}],
    ["HEAD", 200, null, { "Content-Length": "5" }],
    ["GET", 304, null, { ETag: '"unchanged"' }],
    ["GET", 412, null, {}],
    ["GET", 416, null, { "Content-Range": "bytes */16" }],
    ["GET", 503, null, {}],
  ]) {
    reply = () => new Response(data, { status, headers: extra });
    const response = await mf.dispatchFetch(site + node, { method });
    assert.equal(response.status, status);
    assert.equal(calls.at(-1).method, method);
    for (const [field, value] of Object.entries(extra))
      assert.equal(response.headers.get(field), value);
    if (status >= 400)
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(await response.text(), data ?? "");
  }
});

test("missing R2 object falls back to the original URL and conditional headers", async () => {
  calls.length = 0;
  reply = () => new Response("missing", { status: 404 });
  const url = site + node + "?old=1";
  const response = await mf.dispatchFetch(url, {
    headers: { Range: "bytes=2-5" },
  });
  assert.deepEqual(
    calls.map((r) => r.url),
    [cdn + node + "?delivery=20261103", url],
  );
  assert.equal(calls[1].headers.get("range"), "bytes=2-5");
  assert.equal(response.status, 202);
  assert.equal(await response.text(), "legacy");
});

test("film URLs and noncanonical media stay with the original origin", async () => {
  for (const path of [
    "/production-library/case-media/" +
      "a".repeat(32) +
      "-" +
      "b".repeat(64) +
      ".mp4",
    directory + "legacy.mp4",
    directory + "b".repeat(64) + ".html",
    "/api/health/ready",
  ]) {
    calls.length = 0;
    const response = await mf.dispatchFetch(site + path);
    assert.deepEqual(
      calls.map((r) => r.url),
      [site + path],
    );
    assert.equal(await response.text(), "legacy");
  }
});

test("unexpected upstream redirect cannot move the media off-origin", async () => {
  reply = () =>
    new Response(null, {
      status: 302,
      headers: { Location: "https://invalid.example" },
    });
  const response = await mf.dispatchFetch(site + node);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("Location"), null);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("wrong host and unsupported writes never reach the CDN", async () => {
  calls.length = 0;
  assert.equal(
    (await mf.dispatchFetch("https://invalid.example" + node)).status,
    404,
  );
  assert.equal(
    (await mf.dispatchFetch(site + node, { method: "POST" })).status,
    405,
  );
  assert.equal(calls.length, 0);
});
