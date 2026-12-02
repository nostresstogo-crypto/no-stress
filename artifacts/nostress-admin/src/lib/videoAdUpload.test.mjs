import test from "node:test";
import assert from "node:assert/strict";
import { resolveAdVideoUploadUrl, uploadAdVideo, withVideoAdTimeout } from "./videoAdUpload.ts";

const proxyOptions = {
  apiBase: "https://api.example/api",
  pageUrl: "https://admin.example/publicites-lieux",
  useSameOriginProxy: true,
};

test("local video upload uses the admin proxy, preserving the exact signed query", () => {
  const path = "/api/storage/video-uploads/local/abc-123?exp=123&token=a%2Fb%2Bc";
  const resolved = resolveAdVideoUploadUrl(`https://api.example${path}`, proxyOptions);
  assert.equal(resolved, path);
  assert.equal(new URL(resolved, proxyOptions.pageUrl).origin, "https://admin.example");
});

test("development preview keeps direct upload URLs", () => {
  const url = "https://api.example/api/storage/video-uploads/local/abc?exp=123&token=example";
  assert.equal(resolveAdVideoUploadUrl(url, { ...proxyOptions, useSameOriginProxy: false }), url);
});

test("external object storage and unrelated local paths are never rewritten", () => {
  for (const url of [
    "https://storage.example/bucket/video?signature=example",
    "https://other-api.example/api/storage/video-uploads/local/abc?token=example",
    "https://api.example/api/storage/uploads/local/abc?token=example",
    "https://api.example/api/admin/venue-video-ads",
  ]) assert.equal(resolveAdVideoUploadUrl(url, proxyOptions), url);
});

class FakeXHR {
  static current;
  upload = {};
  status = 200;
  headers = {};
  constructor() { FakeXHR.current = this; }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(name, value) { this.headers[name] = value; }
  send(file) { this.file = file; }
  abort() { this.aborted = true; this.onabort?.(); }
}

function start(options = {}) {
  globalThis.XMLHttpRequest = FakeXHR;
  const controller = new AbortController();
  const progress = [];
  const file = new File(["mp4-bytes"], "ad.mp4", { type: "video/mp4" });
  const result = uploadAdVideo("https://storage.example/signed", file, {
    signal: controller.signal,
    onProgress: percent => progress.push(percent),
    ...options,
  });
  return { xhr: FakeXHR.current, controller, progress, file, result };
}

test("signed upload sends raw MP4 bytes, no bearer token, and reports progress", async () => {
  const { xhr, progress, file, result } = start();
  assert.equal(xhr.method, "PUT");
  assert.equal(xhr.file, file);
  assert.deepEqual(xhr.headers, { "Content-Type": "video/mp4" });
  assert.equal(xhr.timeout, 120_000);
  xhr.upload.onprogress({ lengthComputable: true, loaded: 1, total: 2 });
  xhr.upload.onprogress({ lengthComputable: true, loaded: 2, total: 2 });
  assert.deepEqual(progress, [50, 100]);
  xhr.onload();
  await result;
  assert.equal(xhr.onload, null);
});

test("upload 100 percent does not resolve until the server confirms success", async () => {
  const { xhr, result } = start();
  let complete = false;
  result.then(() => { complete = true; });
  xhr.upload.onprogress({ lengthComputable: true, loaded: 10, total: 10 });
  await Promise.resolve();
  assert.equal(complete, false);
  xhr.onload();
  await result;
});

for (const [status, message] of [[413, /HTTP 413/], [403, /autorisation/], [410, /autorisation/], [500, /HTTP 500/]]) {
  test(`HTTP ${status} releases the upload with an actionable error`, async () => {
    const { xhr, result } = start();
    xhr.status = status;
    xhr.onload();
    await assert.rejects(result, message);
    assert.equal(xhr.onerror, null);
  });
}

test("a hung upload times out instead of leaving the save button pending", async () => {
  const { xhr, result } = start();
  xhr.ontimeout();
  await assert.rejects(result, /dépassé 2 minutes/);
});

test("network failure rejects without leaking the signed URL", async () => {
  const { xhr, result } = start();
  xhr.onerror();
  await assert.rejects(result, error => /connexion/.test(error.message) && !error.message.includes("https://"));
});

test("cancellation aborts the transfer and rejects, without saving an ad", async () => {
  const { controller, xhr, result } = start();
  controller.abort();
  assert.equal(xhr.aborted, true);
  await assert.rejects(result, /annulé/);
});

test("a previously cancelled upload never creates an HTTP request", async () => {
  const controller = new AbortController();
  controller.abort();
  const previous = FakeXHR.current;
  await assert.rejects(uploadAdVideo("signed", new File(["a"], "a.mp4"), {
    signal: controller.signal, onProgress() {},
  }), /annulé/);
  assert.equal(FakeXHR.current, previous);
});

test("bounded API operation returns its successful result", async () => {
  assert.equal(await withVideoAdTimeout(async () => "saved", "timeout", 100), "saved");
});

test("bounded API operation aborts and settles even if the request ignores abort", async () => {
  let signal;
  await assert.rejects(withVideoAdTimeout(s => {
    signal = s;
    return new Promise(() => {});
  }, "confirmation indisponible", 5), /confirmation indisponible/);
  assert.equal(signal.aborted, true);
});

test("bounded API operation preserves server failures", async () => {
  await assert.rejects(withVideoAdTimeout(async () => { throw new Error("HTTP 400"); }, "timeout"), /HTTP 400/);
});
