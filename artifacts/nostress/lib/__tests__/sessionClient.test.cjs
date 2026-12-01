const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createSessionClient } = require("../sessionClient.ts");

const ok = () => new Response("{}", { status: 200 });
const unauthorized = () => new Response("{}", { status: 401 });
const rotated = () => Response.json({ token: "access-2", refreshToken: "refresh-2" });
function deferred() {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
}
function harness(request) {
  let session = { epoch: 1, token: "access-1", refreshToken: "refresh-1" };
  let clears = 0;
  const client = createSessionClient({
    apiBase: "https://api.example.test",
    fetch: request,
    getSession: () => ({ ...session }),
    saveRefreshedSession: async (token, refreshToken) => {
      session = { ...session, token, refreshToken };
    },
    clearSession: async () => {
      clears++;
      session = { epoch: session.epoch + 1, token: null, refreshToken: null };
    },
  });
  return {
    client,
    get session() { return session; },
    get clears() { return clears; },
    login: () => {
      session = { epoch: session.epoch + 1, token: "new-login", refreshToken: "new-refresh" };
    },
    logout: () => {
      session = { epoch: session.epoch + 1, token: null, refreshToken: null };
    },
  };
}

test("concurrent 401s share one refresh", async () => {
  let refreshes = 0;
  const wait = deferred();
  const h = harness(async (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      refreshes++;
      await wait.promise;
      return rotated();
    }
    return init.headers.get("Authorization") === "Bearer access-2" ? ok() : unauthorized();
  });
  const a = h.client("/a");
  const b = h.client("/b");
  await new Promise(r => setImmediate(r));
  wait.resolve();
  assert.deepEqual((await Promise.all([a, b])).map(r => r.status), [200, 200]);
  assert.equal(refreshes, 1);
  assert.equal(h.clears, 0);
});

test("late 401 reuses the rotated token instead of refreshing twice", async () => {
  let refreshes = 0;
  const late = deferred();
  const h = harness(async (url, init) => {
    if (url.endsWith("/auth/refresh")) { refreshes++; return rotated(); }
    if (init.headers.get("Authorization") === "Bearer access-2") return ok();
    return url === "/late" ? late.promise : unauthorized();
  });
  const pending = h.client("/late");
  assert.equal((await h.client("/fast")).status, 200);
  late.resolve(unauthorized());
  assert.equal((await pending).status, 200);
  assert.equal(refreshes, 1);
  assert.equal(h.clears, 0);
});

for (const status of [429, 500, 503]) {
  test(`refresh HTTP ${status} preserves the session and reports failure`, async () => {
    const h = harness(async url => url.endsWith("/auth/refresh")
      ? new Response("{}", { status }) : unauthorized());
    await assert.rejects(h.client("/data"), /Session refresh failed/);
    assert.equal(h.session.token, "access-1");
    assert.equal(h.clears, 0);
  });
}

test("offline refresh preserves credentials", async () => {
  const h = harness(async url => {
    if (url.endsWith("/auth/refresh")) throw new Error("offline");
    return unauthorized();
  });
  await assert.rejects(h.client("/data"), /offline/);
  assert.equal(h.clears, 0);
});

for (const response of [unauthorized, rotated]) {
  test(`old refresh ${response.name} cannot erase or replace a new login`, async () => {
    const wait = deferred();
    const h = harness(async url => url.endsWith("/auth/refresh") ? wait.promise : unauthorized());
    const pending = h.client("/data");
    await new Promise(r => setImmediate(r));
    h.login();
    wait.resolve(response());
    await pending;
    assert.equal(h.session.token, "new-login");
    assert.equal(h.clears, 0);
  });
}

test("old resource 401 cannot retry under another account or log it out", async () => {
  const wait = deferred();
  let calls = 0;
  const h = harness(async () => { calls++; return wait.promise; });
  const pending = h.client("/data");
  h.login();
  wait.resolve(unauthorized());
  await pending;
  assert.equal(calls, 1);
  assert.equal(h.clears, 0);
});

test("refresh finishing after logout cannot restore the old session", async () => {
  const wait = deferred();
  const h = harness(async url => url.endsWith("/auth/refresh") ? wait.promise : unauthorized());
  const pending = h.client("/data");
  await new Promise(r => setImmediate(r));
  h.logout();
  wait.resolve(rotated());
  await pending;
  assert.equal(h.session.token, null);
});

test("definitively rejected current refresh logs out once", async () => {
  const h = harness(async () => unauthorized());
  assert.equal((await h.client("/data")).status, 401);
  assert.equal(h.clears, 1);
});

test("malformed refresh response cannot replace credentials", async () => {
  const h = harness(async url => url.endsWith("/auth/refresh") ? Response.json({}) : unauthorized());
  await assert.rejects(h.client("/data"), /Invalid session refresh response/);
  assert.equal(h.session.token, "access-1");
  assert.equal(h.clears, 0);
});

test("late retried 401 cannot clear a newer login", async () => {
  const retry = deferred();
  const h = harness(async (url, init) => {
    if (url.endsWith("/auth/refresh")) return rotated();
    return init.headers.get("Authorization") === "Bearer access-2" ? retry.promise : unauthorized();
  });
  const pending = h.client("/data");
  await new Promise(r => setImmediate(r));
  h.login();
  retry.resolve(unauthorized());
  await pending;
  assert.equal(h.session.token, "new-login");
  assert.equal(h.clears, 0);
});

test("a failed retry of the current session clears invalid credentials", async () => {
  const h = harness(async url => url.endsWith("/auth/refresh") ? rotated() : unauthorized());
  assert.equal((await h.client("/data")).status, 401);
  assert.equal(h.clears, 1);
});

test("partner-only endpoint returning 403 never refreshes or logs out a user", async () => {
  let calls = 0;
  const h = harness(async () => {
    calls++;
    return new Response("{}", { status: 403 });
  });
  assert.equal((await h.client("/partners/me/stats")).status, 403);
  assert.equal(calls, 1);
  assert.equal(h.clears, 0);
  assert.equal(h.session.token, "access-1");
});
