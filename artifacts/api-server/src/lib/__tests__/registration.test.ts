import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const state = vi.hoisted(() => ({
  row: null as Record<string, any> | null,
  updates: [] as Record<string, unknown>[],
  email: vi.fn(async () => {}),
}));

vi.mock("@workspace/db", () => ({
  usersTable: { id: "id", email: "email", emailVerified: "emailVerified", passwordHash: "passwordHash" },
  partnersTable: { email: "email", phone: "phone" },
  adminsTable: {},
  refreshTokensTable: {},
  db: {
    select: () => ({ from: () => ({ where: async () => state.row ? [state.row] : [] }) }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          state.updates.push(values);
          Object.assign(state.row!, values);
          return Object.assign(Promise.resolve(), {
            returning: async () => [state.row],
          });
        },
      }),
    }),
    insert: () => ({
      values: async (values: Record<string, unknown>) => {
        state.row = { id: 1, emailVerified: null, ...values };
      },
    }),
  },
}));
vi.mock("../../routes/admin.js", () => ({
  requireAdmin: (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock("../../email.js", () => ({
  sendVerificationCodeEmail: state.email,
  sendWelcomeEmail: vi.fn(async () => {}),
  sendAccountDeletedEmail: vi.fn(async () => {}),
  sendPasswordResetCodeEmail: vi.fn(async () => {}),
}));
vi.mock("../auth-utils.js", async () => {
  const bcrypt = await import("bcryptjs");
  return {
    hashPassword: (password: string) => bcrypt.hash(password, 4),
    verifyPassword: (password: string, hash: string) => bcrypt.compare(password, hash),
    signToken: () => "test-access",
    issueRefreshToken: async () => "test-refresh",
    rateLimit: () => (_req: unknown, _res: unknown, next: () => void) => next(),
    requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
    generateVerificationCode: () => "123456",
    verificationCodeExpiry: () => new Date(Date.now() + 900_000),
    rotateRefreshToken: vi.fn(),
    revokeRefreshToken: vi.fn(),
    revokeAllForSubject: vi.fn(async () => {}),
  };
});

import authRouter from "../../routes/auth.js";

const registration = {
  email: "registration@example.test", password: "Original123",
  firstName: "Test", lastName: "Account", country: "Togo", gender: "ND",
};
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use(authRouter);
  server = createServer(app);
  await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
});
beforeEach(() => {
  state.row = null;
  state.updates = [];
  state.email.mockClear();
});
const post = (path: string, body: object) => fetch(`${base}${path}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("user registration credentials", () => {
  it("creates an account, verifies OTP, then accepts the same password at login", async () => {
    expect((await post("/auth/register", registration)).status).toBe(201);
    const verified = await post("/auth/verify-email", { email: registration.email, code: "123456" });
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ token: "test-access", refreshToken: "test-refresh" });
    expect((await post("/auth/login", { ...registration, accountType: "user" })).status).toBe(200);
  });

  it("resends OTP only when resuming with the original password", async () => {
    await post("/auth/register", registration);
    const hash = state.row!.passwordHash;
    expect((await post("/auth/register", registration)).status).toBe(200);
    expect(state.row!.passwordHash).toBe(hash);
    expect(state.email).toHaveBeenCalledTimes(2);
  });

  it("rejects a changed password without changing credentials or resending OTP", async () => {
    await post("/auth/register", registration);
    const hash = state.row!.passwordHash;
    const conflict = await post("/auth/register", { ...registration, password: "Different123" });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      error: expect.stringContaining("Mot de passe oublié"),
    });
    expect(state.row!.passwordHash).toBe(hash);
    expect(state.updates).toHaveLength(0);
    expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("does not alter a verified account when registration is repeated", async () => {
    await post("/auth/register", registration);
    state.row!.emailVerified = new Date();
    expect((await post("/auth/register", registration)).status).toBe(409);
    expect(state.updates).toHaveLength(0);
    expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("recovers an already affected account via OTP password reset", async () => {
    await post("/auth/register", registration);
    await post("/auth/verify-email", { email: registration.email, code: "123456" });
    expect((await post("/auth/login", { ...registration, password: "Different123", accountType: "user" })).status).toBe(401);
    expect((await post("/auth/forgot-password", { email: registration.email })).status).toBe(200);
    expect((await post("/auth/reset-password", {
      email: registration.email, code: "123456", newPassword: "Different123",
    })).status).toBe(200);
    expect((await post("/auth/login", { ...registration, password: "Different123", accountType: "user" })).status).toBe(200);
  });
});
