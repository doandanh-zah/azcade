// Isolated Admin Review API client (M1-BE-05).
// Strictly isolated from builder sessions and browser storage.

export const adminApiBaseUrl =
  "https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api";

export const MAX_ADMIN_REASON_LENGTH = 1000;

export const isAdminOrigin = (origin) =>
  origin === "https://azcade.fun" ||
  origin === "https://azcade.zahdoan.space" ||
  origin === "https://azcade-builder.vercel.app";

export class AdminClientError extends Error {
  constructor(kind, status = null, payload = null, message = null) {
    const serverMessage =
      typeof payload?.error?.message === "string" &&
      payload.error.message.trim().length > 0
        ? payload.error.message
        : null;
    super(message || serverMessage || `Admin request: ${kind}`);
    this.name = "AdminClientError";
    this.kind = kind;
    this.status = status;
    this.payload = payload;
    this.code =
      typeof payload?.error?.code === "string" ? payload.error.code : null;
  }
}

export function validateAdminReason(reason, { required = true } = {}) {
  if (!required && (reason === undefined || reason === null)) {
    return undefined;
  }
  if (typeof reason !== "string") {
    throw new AdminClientError(
      "validation",
      null,
      {
        error: {
          code: "BAD_REQUEST",
          message: "Reason must be a string",
        },
      },
      "Reason must be a string",
    );
  }
  const trimmed = reason.trim();
  if (required && trimmed.length === 0) {
    throw new AdminClientError(
      "validation",
      null,
      {
        error: {
          code: "BAD_REQUEST",
          message: "Rejection reason must be between 1 and 1000 characters",
        },
      },
      "Rejection reason must be between 1 and 1000 characters",
    );
  }
  if (!required && trimmed.length === 0) {
    return undefined;
  }
  if (trimmed.length > MAX_ADMIN_REASON_LENGTH) {
    throw new AdminClientError(
      "validation",
      null,
      {
        error: {
          code: "BAD_REQUEST",
          message: "Reason must be 1000 characters or fewer",
        },
      },
      "Reason must be 1000 characters or fewer",
    );
  }
  return trimmed;
}

export function createAdminClient({ baseUrl = adminApiBaseUrl, fetch: send }) {
  const base = new URL(baseUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (
    (base.protocol !== "https:" && !(local && base.protocol === "http:")) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    typeof send !== "function"
  ) {
    throw new TypeError("Explicit safe Admin API base and fetch required");
  }
  base.pathname = base.pathname.replace(/\/$/, "") + "/";

  // Token lives strictly in closure memory, never in browser storage.
  let token = null;
  let generation = 0;

  function setToken(next) {
    if (typeof next !== "string") {
      throw new AdminClientError(
        "validation",
        null,
        {
          error: {
            code: "BAD_REQUEST",
            message: "Admin bearer token is required",
          },
        },
        "Admin bearer token is required",
      );
    }
    const trimmed = next.trim();
    if (!trimmed || /\s/.test(trimmed)) {
      throw new AdminClientError(
        "validation",
        null,
        {
          error: {
            code: "BAD_REQUEST",
            message: "Admin bearer token must not be empty or contain spaces",
          },
        },
        "Admin bearer token must not be empty or contain spaces",
      );
    }
    token = trimmed;
    generation += 1;
  }

  function clearToken() {
    token = null;
    generation += 1;
  }

  function hasToken() {
    return Boolean(token);
  }

  function component(value) {
    if (
      typeof value !== "string" ||
      !value ||
      value === "." ||
      value === ".."
    ) {
      throw new TypeError("Opaque identifier required");
    }
    return encodeURIComponent(value);
  }

  async function request(path, { method = "GET", body } = {}) {
    if (!token) {
      throw new AdminClientError(
        "signed-out",
        null,
        null,
        "Admin sign-in is required",
      );
    }
    const captured = token;
    const epoch = generation;
    const headers = {
      Accept: "application/json",
      Authorization: `Bearer ${captured}`,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response;
    try {
      response = await send(new URL(`v1/admin/${path}`, base).href, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      throw new AdminClientError(
        "uncertain",
        null,
        null,
        "Network request did not complete. Reload the queue before retrying.",
      );
    }

    if (generation !== epoch) {
      throw new AdminClientError(
        "session-changed",
        null,
        null,
        "Admin session changed while request was in flight.",
      );
    }

    if (response.status === 401) {
      clearToken();
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      throw new AdminClientError(
        response.ok ? "invalid-response" : "server",
        response.status,
        null,
      );
    }

    if (response.status !== 401 && generation !== epoch) {
      throw new AdminClientError(
        "session-changed",
        null,
        null,
        "Admin session changed while request was in flight.",
      );
    }

    if (!response.ok) {
      throw new AdminClientError("server", response.status, payload);
    }

    return { status: response.status, data: payload };
  }

  return Object.freeze({
    setToken,
    clearToken,
    hasToken,
    async listReviews() {
      const result = await request("reviews", { method: "GET" });
      if (!Array.isArray(result.data?.items)) {
        throw new AdminClientError(
          "invalid-response",
          result.status,
          result.data,
          "Unexpected review queue response",
        );
      }
      return result;
    },
    async approveRevision(gameId, revisionId) {
      return request(
        `games/${component(gameId)}/revisions/${component(revisionId)}/approve`,
        { method: "POST" },
      );
    },
    async rejectRevision(gameId, revisionId, { reason } = {}) {
      const trimmed = validateAdminReason(reason, { required: true });
      return request(
        `games/${component(gameId)}/revisions/${component(revisionId)}/reject`,
        {
          method: "POST",
          body: { reason: trimmed },
        },
      );
    },
    async unpublishGame(gameId, { reason } = {}) {
      const trimmed = validateAdminReason(reason, { required: false });
      return request(`games/${component(gameId)}/unpublish`, {
        method: "POST",
        body: trimmed === undefined ? undefined : { reason: trimmed },
      });
    },
  });
}

function formatAdminError(error) {
  if (error instanceof AdminClientError) {
    return {
      kind: error.kind,
      status: error.status,
      code: error.code,
      message: error.message,
    };
  }
  return {
    kind: "unknown",
    status: null,
    code: null,
    message: error instanceof Error ? error.message : "Admin request failed",
  };
}

export function createAdminController({ client, changed = () => {} }) {
  let loading = false;
  let busyKey = null;
  let authorized = false;
  let session = 0;
  let items = [];
  let error = null;
  let notice = "";

  const notify = () => changed();

  function snapshot() {
    return {
      enabled: true,
      signedIn: authorized && client.hasToken(),
      loading,
      busyKey,
      items: items.map((item) => ({ ...item })),
      error: error ? { ...error } : null,
      notice,
    };
  }

  function signOut(message = "Signed out of Admin Console.") {
    session++;
    authorized = false;
    client.clearToken();
    loading = false;
    busyKey = null;
    items = [];
    error = null;
    notice = message;
    notify();
  }

  async function refresh() {
    const active = session;
    if (!client.hasToken()) {
      items = [];
      loading = false;
      error = {
        kind: "signed-out",
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in with an admin bearer token.",
      };
      notify();
      return false;
    }
    loading = true;
    error = null;
    notify();
    try {
      const result = await client.listReviews();
      if (active !== session) return false;
      authorized = true;
      items = result.data.items;
      loading = false;
      notify();
      return true;
    } catch (err) {
      if (active !== session) return false;
      loading = false;
      if (!authorized || err.status === 403 || !client.hasToken()) {
        client.clearToken();
        authorized = false;
        items = [];
      }
      error = formatAdminError(err);
      notify();
      return false;
    }
  }

  async function signIn(token) {
    if (loading || busyKey) return false;
    session++;
    authorized = false;
    client.clearToken();
    items = [];
    error = null;
    notice = "";
    try {
      client.setToken(token);
    } catch (err) {
      error = formatAdminError(err);
      notify();
      return false;
    }
    const ok = await refresh();
    if (ok) {
      notice = "Admin session active.";
      notify();
    }
    return ok;
  }

  async function runMutation(key, work, successMessage) {
    if (!authorized || !client.hasToken() || busyKey || loading) return false;
    const active = session;
    busyKey = key;
    error = null;
    notice = "";
    notify();
    try {
      const result = await work();
      if (active !== session) return false;
      busyKey = null;
      notice = successMessage(result.data);
      notify();
      await refresh();
      return true;
    } catch (err) {
      if (active !== session) return false;
      busyKey = null;
      if (!client.hasToken()) {
        items = [];
      }
      error = formatAdminError(err);
      notify();
      return false;
    }
  }

  return Object.freeze({
    snapshot,
    signIn,
    signOut,
    refresh,
    approve(gameId, revisionId) {
      return runMutation(
        `approve:${revisionId}`,
        () => client.approveRevision(gameId, revisionId),
        (data) =>
          `Approved and published revision (v${data?.version ?? "?"}).`,
      );
    },
    reject(gameId, revisionId, reason) {
      return runMutation(
        `reject:${revisionId}`,
        () => client.rejectRevision(gameId, revisionId, { reason }),
        (data) =>
          `Rejected revision (${data?.status ?? "changesRequested"}, v${data?.version ?? "?"}).`,
      );
    },
    unpublish(gameId, reason) {
      return runMutation(
        `unpublish:${gameId}`,
        () => client.unpublishGame(gameId, reason ? { reason } : {}),
        () => "Unpublished game from public catalog.",
      );
    },
  });
}
