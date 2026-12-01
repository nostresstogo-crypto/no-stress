/** Authentication requests must never let an old response alter a newer login. */
export interface SessionSnapshot {
  epoch: number;
  token: string | null;
  refreshToken: string | null;
}

interface SessionClientOptions {
  apiBase: string;
  getSession: () => SessionSnapshot;
  saveRefreshedSession: (token: string, refreshToken: string) => Promise<void>;
  clearSession: () => Promise<void>;
  fetch?: typeof fetch;
}

export function createSessionClient(options: SessionClientOptions) {
  const request = options.fetch ?? fetch;
  let inflight: {
    epoch: number;
    refreshToken: string;
    promise: Promise<SessionSnapshot | null>;
  } | null = null;

  const isCurrent = (session: SessionSnapshot) => {
    const current = options.getSession();
    return current.epoch === session.epoch && current.token === session.token
      && current.refreshToken === session.refreshToken;
  };

  async function refresh(session: SessionSnapshot): Promise<SessionSnapshot | null> {
    if (!isCurrent(session)) return null;
    if (!session.refreshToken) {
      if (session.token) await options.clearSession();
      return null;
    }
    if (inflight?.epoch === session.epoch && inflight.refreshToken === session.refreshToken) {
      return inflight.promise;
    }
    const flight = {
      epoch: session.epoch,
      refreshToken: session.refreshToken,
      promise: Promise.resolve<SessionSnapshot | null>(null),
    };
    flight.promise = (async () => {
      const response = await request(`${options.apiBase}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      if (!isCurrent(session)) return null;
      // Only a definitive rejection invalidates credentials. Offline, rate
      // limiting and server failures must not erase a recoverable session.
      if (response.status === 401) {
        await options.clearSession();
        return null;
      }
      if (!response.ok) throw new Error(`Session refresh failed (${response.status})`);
      const data = await response.json();
      if (typeof data.token !== "string" || !data.token
        || typeof data.refreshToken !== "string" || !data.refreshToken) {
        throw new Error("Invalid session refresh response");
      }
      if (!isCurrent(session)) return null;
      // saveRefreshedSession updates the in-memory snapshot synchronously
      // before waiting for persistent storage.
      const saving = options.saveRefreshedSession(data.token, data.refreshToken);
      const updated = options.getSession();
      await saving;
      return isCurrent(updated) ? updated : null;
    })().finally(() => {
      if (inflight === flight) inflight = null;
    });
    inflight = flight;
    return flight.promise;
  }

  return async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
    const send = (token: string | null) => {
      const headers = new Headers(init.headers);
      // Never preserve a caller-supplied token belonging to another session.
      headers.delete("Authorization");
      if (token) headers.set("Authorization", `Bearer ${token}`);
      return request(url, { ...init, headers });
    };
    const original = options.getSession();
    const response = await send(original.token);
    if (response.status !== 401 || !original.token) return response;
    const current = options.getSession();
    // A logout, OTP verification or new login happened while this request
    // was pending. Do not retry an old account's request as the new account.
    if (current.epoch !== original.epoch) return response;
    // Another request already rotated the tokens while this 401 was in flight.
    const retrySession = current.token !== original.token
      ? current
      : await refresh(current);
    if (!retrySession?.token || !isCurrent(retrySession)) return response;
    const retried = await send(retrySession.token);
    if (retried.status === 401 && isCurrent(retrySession)) {
      await options.clearSession();
    }
    return retried;
  };
}
