import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Keep the real HTTP routes, validation, disk driver, signing and streaming.
// Only the database and the unrelated administrator login system are isolated.
const state = vi.hoisted(() => ({
  rows: [] as unknown[][],
  insertValues: vi.fn(),
  updateValues: vi.fn(),
  deleteWhere: vi.fn(),
  written: {} as Record<string, unknown>,
  activePartnerIds: [1] as number[],
}));
vi.mock("@workspace/db", () => {
  const ads = { id: "adId", venueId: "venueId", videoObjectPath: "videoObjectPath", isActive: "isActive", createdAt: "createdAt" };
  return {
    venueVideoAdsTable: ads,
    venueVideoFileCleanupTable: { objectPath: "objectPath", createdAt: "createdAt" },
    venuesTable: { id: "venueId", name: "name", city: "city", status: "status", partnerId: "partnerId" },
    db: {
      transaction(callback: (tx: unknown) => unknown) { return callback(this); },
      select: () => {
        const query: any = {
          from: () => query,
          where: () => query,
          innerJoin: () => query,
          limit: async () => state.rows.shift() ?? [],
          orderBy: async () => state.rows.shift() ?? [],
        };
        return query;
      },
      insert: () => ({
        values: (values: Record<string, unknown>) => {
          state.insertValues(values);
          return {
            returning: async () => [{ id: 1, createdAt: new Date(), updatedAt: new Date(), ...values }],
            onConflictDoNothing: async () => undefined,
          };
        },
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          state.updateValues(values);
          state.written = values;
          return {
            where: () => ({
              returning: async () => [{
                id: 1, venueId: 1, createdAt: new Date(), updatedAt: new Date(),
                isActive: true, ...state.written,
              }],
              then: (resolve: (result: unknown[]) => void) => Promise.resolve(resolve([])),
            }),
          };
        },
      }),
      delete: () => ({
        where: async (...args: unknown[]) => { state.deleteWhere(...args); },
      }),
    },
  };
});
vi.mock("../../routes/admin.js", () => ({
  requireAdmin: (req: any, res: any, next: () => void) => {
    if (!req.headers.authorization) return res.status(401).json({ error: "Authentification requise." });
    if (req.headers.authorization !== "Bearer admin") return res.status(403).json({ error: "Réservé aux admins." });
    next();
  },
}));
vi.mock("../subscriptions.js", () => ({
  getActivePartnerIds: async () => state.activePartnerIds,
}));

let server: Server;
let base: string;
let directory: string;
let storage: import("../objectStorage.js").ObjectStorageService;
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(32, 7)]);
const auth = { Authorization: "Bearer admin", "Content-Type": "application/json" };
const ad = (videoObjectPath = "/objects/uploads/test-video") => ({
  id: 1, venueId: 1, videoObjectPath, isActive: true,
  createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01"),
});
const venue = { id: 1, name: "Lieu test", city: "Lomé" };

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "nostress-video-test-"));
  vi.stubEnv("OBJECT_STORAGE_DRIVER", "local");
  vi.stubEnv("PRIVATE_OBJECT_DIR", directory);
  vi.stubEnv("PUBLIC_BASE_URL", "https://unit-test.invalid");
  vi.stubEnv("STORAGE_HMAC_SECRET", "unit-test-only-storage-key-123456");
  const { ObjectStorageService } = await import("../objectStorage.js");
  storage = new ObjectStorageService();
  const app = express();
  app.use(express.json());
  app.use((await import("../../routes/venueVideoAds.js")).default);
  app.use((await import("../../routes/storage.js")).default);
  app.use((error: any, _req: any, res: any, _next: any) => {
    res.status(error.status ?? 500).json({ error: error.message });
  });
  server = createServer(app);
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
beforeEach(() => {
  state.rows = [];
  state.insertValues.mockClear();
  state.updateValues.mockClear();
  state.deleteWhere.mockClear();
  state.activePartnerIds = [1];
});

async function uploadVideo(body = mp4, contentType = "video/mp4") {
  const response = await fetch(`${base}/admin/venue-video-ads/upload-url`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ name: "ad.mp4", contentType: "video/mp4", size: body.length }),
  });
  expect(response.status).toBe(200);
  const { uploadURL, objectPath } = await response.json() as { uploadURL: string; objectPath: string };
  const target = new URL(uploadURL);
  const put = await fetch(`${base}${target.pathname.replace("/api", "")}${target.search}`, {
    method: "PUT", headers: { "Content-Type": contentType }, body,
  });
  return { put, objectPath, target };
}

describe("venue video ad administration", () => {
  it("protects every administration operation", async () => {
    for (const [path, method] of [
      ["/admin/venue-video-ads", "GET"], ["/admin/venue-video-ads", "POST"],
      ["/admin/venue-video-ads/upload-url", "POST"],
      ["/admin/venue-video-ads/1", "PATCH"], ["/admin/venue-video-ads/1", "DELETE"],
    ]) {
      expect((await fetch(base + path, { method })).status).toBe(401);
      expect((await fetch(base + path, { method, headers: { Authorization: "Bearer user" } })).status).toBe(403);
    }
  });

  it("requires an existing venue and an uploaded MP4", async () => {
    for (const body of [{ videoObjectPath: "/objects/uploads/missing" }, { venueId: "999", videoObjectPath: "/objects/uploads/missing" }]) {
      expect((await fetch(`${base}/admin/venue-video-ads`, { method: "POST", headers: auth, body: JSON.stringify(body) })).status).toBe(400);
    }
    state.rows = [[venue], []];
    expect((await fetch(`${base}/admin/venue-video-ads`, {
      method: "POST", headers: auth, body: JSON.stringify({ venueId: "1", videoObjectPath: "/objects/uploads/missing" }),
    })).status).toBe(400);
    expect(state.insertValues).not.toHaveBeenCalled();
  });

  it("validates MP4 signature, upload purpose and size", async () => {
    expect((await uploadVideo(Buffer.from("not a real video"))).put.status).toBe(400);
    const { target } = await uploadVideo();
    const wrongPurpose = target.pathname.replace("/api", "").replace("/video-uploads/", "/uploads/");
    expect((await fetch(`${base}${wrongPurpose}${target.search}`, {
      method: "PUT", headers: { "Content-Type": "image/png" }, body: mp4,
    })).status).toBe(403);
    expect((await fetch(`${base}/admin/venue-video-ads/upload-url`, {
      method: "POST", headers: auth,
      body: JSON.stringify({ name: "huge.mp4", contentType: "video/mp4", size: 20 * 1024 * 1024 + 1 }),
    })).status).toBe(400);
  });

  it("creates an ad, returns public metadata, and toggles its active status", async () => {
    const { put, objectPath } = await uploadVideo();
    expect(put.status).toBe(200);
    state.rows = [[venue], [], [venue]];
    const response = await fetch(`${base}/admin/venue-video-ads`, {
      method: "POST", headers: auth, body: JSON.stringify({ venueId: "1", videoObjectPath: objectPath }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ venueId: "1", videoObjectPath: objectPath, isActive: true });
    state.rows = [[{ ad: ad(objectPath), venueName: venue.name, venueCity: venue.city }]];
    const publicResponse = await fetch(`${base}/venue-video-ads`);
    expect(await publicResponse.json()).toMatchObject({ ads: [{ id: "1", venueName: venue.name }] });
    state.rows = [[ad(objectPath)], [venue], [venue]];
    const toggle = await fetch(`${base}/admin/venue-video-ads/1`, {
      method: "PATCH", headers: auth, body: JSON.stringify({ isActive: false }),
    });
    expect(toggle.status).toBe(200);
    expect(await toggle.json()).toMatchObject({ isActive: false });
    await expect((await storage.getObjectEntityFile(objectPath)).exists()).resolves.toBe(true);
  });

  it("receives and writes a 12 MiB MP4 through the actual local upload route", async () => {
    const video = Buffer.alloc(12 * 1024 * 1024, 7);
    mp4.copy(video);
    const { put, objectPath } = await uploadVideo(video);
    expect(put.status).toBe(200);
    expect(await put.json()).toMatchObject({ ok: true, objectPath });
    const stored = await storage.getObjectEntityFile(objectPath);
    expect(await stored.getSize()).toBe(video.length);
    expect(await stored.getContentType()).toBe("video/mp4");
  });

  it("does not advertise venues whose partner is no longer publicly visible", async () => {
    state.activePartnerIds = [];
    const response = await fetch(`${base}/venue-video-ads`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ads: [] });
  });

  it("replaces a video after saving the new reference and removes the old disk file", async () => {
    const old = await uploadVideo();
    const next = await uploadVideo();
    state.rows = [[ad(old.objectPath)], [venue], [], [venue]];
    const response = await fetch(`${base}/admin/venue-video-ads/1`, {
      method: "PATCH", headers: auth, body: JSON.stringify({ venueId: "1", videoObjectPath: next.objectPath }),
    });
    expect(response.status).toBe(200);
    expect(state.updateValues).toHaveBeenCalledWith(expect.objectContaining({ videoObjectPath: next.objectPath }));
    await expect(storage.getObjectEntityFile(old.objectPath)).rejects.toThrow("Object not found");
    expect(await (await storage.getObjectEntityFile(next.objectPath)).exists()).toBe(true);
  });

  it("deletes the ad and its file, including file metadata", async () => {
    const { objectPath } = await uploadVideo();
    state.rows = [[ad(objectPath)]];
    expect((await fetch(`${base}/admin/venue-video-ads/1`, { method: "DELETE", headers: auth })).status).toBe(204);
    expect(state.updateValues).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(state.deleteWhere).toHaveBeenCalledOnce();
    await expect(storage.getObjectEntityFile(objectPath)).rejects.toThrow("Object not found");
  });

  it("retains a durable cleanup reference if removing a replaced file fails", async () => {
    const old = await uploadVideo();
    const next = await uploadVideo();
    const { ObjectStorageService } = await import("../objectStorage.js");
    const deletion = vi.spyOn(ObjectStorageService.prototype, "deleteObjectEntityFile")
      .mockRejectedValueOnce(new Error("Temporary disk outage"));
    state.rows = [[ad(old.objectPath)], [venue], [], [venue]];
    try {
      const response = await fetch(`${base}/admin/venue-video-ads/1`, {
        method: "PATCH", headers: auth,
        body: JSON.stringify({ videoObjectPath: next.objectPath }),
      });
      expect(response.status).toBe(200);
      expect(state.insertValues).toHaveBeenCalledWith({ objectPath: old.objectPath });
      expect(state.deleteWhere).not.toHaveBeenCalled();
      const { removeRetiredVenueVideo } = await import("../venueVideoCleanup.js");
      await removeRetiredVenueVideo(old.objectPath);
      await expect(storage.getObjectEntityFile(old.objectPath)).rejects.toThrow("Object not found");
      expect(state.deleteWhere).toHaveBeenCalledOnce();
    } finally {
      deletion.mockRestore();
    }
  });

  it("keeps an inactive ad available for deletion retry when storage fails", async () => {
    const { objectPath } = await uploadVideo();
    const { ObjectStorageService } = await import("../objectStorage.js");
    const deletion = vi.spyOn(ObjectStorageService.prototype, "deleteObjectEntityFile")
      .mockRejectedValueOnce(new Error("Temporary disk outage"));
    state.rows = [[ad(objectPath)]];
    try {
      expect((await fetch(`${base}/admin/venue-video-ads/1`, { method: "DELETE", headers: auth })).status).toBe(500);
      expect(state.updateValues).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
      expect(state.deleteWhere).not.toHaveBeenCalled();
      expect(await (await storage.getObjectEntityFile(objectPath)).exists()).toBe(true);
    } finally {
      deletion.mockRestore();
    }
  });

  it("streams full and partial video content, supports suffix ranges and rejects invalid ranges", async () => {
    const { objectPath } = await uploadVideo();
    const full = await fetch(`${base}/storage${objectPath}`);
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer())).toEqual(mp4);
    const partial = await fetch(`${base}/storage${objectPath}`, { headers: { Range: "bytes=4-11" } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 4-11/${mp4.length}`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(mp4.subarray(4, 12));
    const suffix = await fetch(`${base}/storage${objectPath}`, { headers: { Range: "bytes=-4" } });
    expect(suffix.status).toBe(206);
    expect(Buffer.from(await suffix.arrayBuffer())).toEqual(mp4.subarray(-4));
    expect((await fetch(`${base}/storage${objectPath}`, { headers: { Range: "bytes=999999-" } })).status).toBe(416);
  });
});
