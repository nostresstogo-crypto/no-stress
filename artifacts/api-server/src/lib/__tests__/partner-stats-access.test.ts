import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const state = vi.hoisted(() => ({ select: vi.fn() }));
vi.mock("@workspace/db", () => ({
  usersTable: {}, partnersTable: {}, favoritesTable: {},
  eventsTable: { id: "id", partnerId: "partnerId" },
  venuesTable: { id: "id", partnerId: "partnerId" },
  reviewsTable: {}, partnerNotificationsTable: {},
  db: { select: state.select },
}));
vi.mock("../auth-utils.js", () => ({
  requireAuth: (req: any, res: any, next: () => void) => {
    const token = req.headers.authorization;
    if (!token) return res.status(401).json({ error: "Authentification requise." });
    req.auth = token === "Bearer partner"
      ? { sub: "p_1", role: "structure" }
      : { sub: "u_1", role: "user" };
    next();
  },
  hashPassword: vi.fn(), verifyPassword: vi.fn(), revokeAllForSubject: vi.fn(),
}));
vi.mock("../pushNotifications.js", () => ({ notifyPasswordChanged: vi.fn() }));

import meRouter from "../../routes/me.js";

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(meRouter);
  server = createServer(app);
  await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
});
beforeEach(() => {
  state.select.mockReset();
  state.select.mockReturnValue({ from: () => ({ where: async () => [] }) });
});
describe("partner statistics access", () => {
  it("returns 403 rather than expiring a regular user's session", async () => {
    const response = await fetch(`${base}/partners/me/stats`, {
      headers: { Authorization: "Bearer user" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Réservé aux partenaires." });
    expect(state.select).not.toHaveBeenCalled();
  });
  it("still rejects missing authentication with 401", async () => {
    expect((await fetch(`${base}/partners/me/stats`)).status).toBe(401);
    expect(state.select).not.toHaveBeenCalled();
  });
  it("still returns partner statistics for an authenticated partner", async () => {
    const response = await fetch(`${base}/partners/me/stats`, {
      headers: { Authorization: "Bearer partner" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reviewCount: 0, averageRating: null });
    expect(state.select).toHaveBeenCalledTimes(2);
  });
});
