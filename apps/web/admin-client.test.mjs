import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  AdminClientError,
  MAX_ADMIN_REASON_LENGTH,
  adminApiBaseUrl,
  createAdminClient,
  isAdminOrigin,
} from "./admin-client.mjs";

const GAME_ID = "11111111-1111-4111-8111-111111111111";
const REVISION_ID = "22222222-2222-4222-8222-222222222222";

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test("admin-client stays strictly isolated from builder client and browser storage", async () => {
  const source = await readFile(
    new URL("./admin-client.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /builder-client|builder-wallet|localStorage|sessionStorage/,
  );
  assert.equal(isAdminOrigin("https://azcade.fun"), true);
  assert.equal(isAdminOrigin("https://azcade.zahdoan.space"), true);
  for (const origin of ["http://azcade.fun", "https://azcade.fun/", "https://azcade.fun:443", "https://azcade.fun.evil.invalid", "https://www.azcade.fun"]) {
    assert.equal(isAdminOrigin(origin), false);
  }
  assert.equal(isAdminOrigin("https://azcade-builder.vercel.app"), true);
  assert.equal(isAdminOrigin("http://127.0.0.1:8065"), false);
  assert.equal(isAdminOrigin("https://preview.azcade.zahdoan.space"), false);
});

test("in-memory token lifecycle rejects empty/whitespace tokens and blocks signed-out calls", async () => {
  let calls = 0;
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async () => {
      calls += 1;
      return jsonResponse(200, { items: [] });
    },
  });

  assert.equal(client.hasToken(), false);
  await assert.rejects(
    () => client.listReviews(),
    (error) => error instanceof AdminClientError && error.kind === "signed-out",
  );
  assert.throws(
    () => client.setToken("   "),
    (error) => error instanceof AdminClientError && error.kind === "validation",
  );
  assert.throws(
    () => client.setToken("token with spaces"),
    (error) => error instanceof AdminClientError && error.kind === "validation",
  );

  client.setToken("admin-secret-token");
  assert.equal(client.hasToken(), true);
  client.clearToken();
  assert.equal(client.hasToken(), false);
  assert.equal(calls, 0);
});

test("all four M1-BE-05 endpoints send exact paths, methods, headers and bodies", async () => {
  const seen = [];
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async (url, init) => {
      seen.push({ url, init });
      if (url.endsWith("/v1/admin/reviews")) {
        return jsonResponse(200, {
          items: [
            {
              gameId: GAME_ID,
              slug: "orbit-hop",
              revisionId: REVISION_ID,
              version: 3,
              reviewState: "inReview",
              metadata: { name: "Orbit Hop" },
              submittedAt: "2026-12-19T00:00:00.000Z",
              isPublished: false,
              publishedRevisionId: null,
              artifact: {
                id: "33333333-3333-4333-8333-333333333333",
                objectKey: "games/orbit-hop/rev3.apk",
                byteLength: 1024,
                sha256: "a".repeat(64),
                status: "uploaded",
              },
              latestReason: null,
              updatedAt: "2026-12-19T01:00:00.000Z",
            },
          ],
        });
      }
      if (url.endsWith("/approve")) {
        return jsonResponse(200, {
          gameId: GAME_ID,
          revisionId: REVISION_ID,
          publishedRevisionId: REVISION_ID,
          status: "published",
          version: 3,
        });
      }
      if (url.endsWith("/reject")) {
        return jsonResponse(200, {
          gameId: GAME_ID,
          revisionId: REVISION_ID,
          status: "changesRequested",
          reason: "Fix icon",
          version: 3,
        });
      }
      if (url.endsWith("/unpublish")) {
        return jsonResponse(200, {
          gameId: GAME_ID,
          status: "unpublished",
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  client.setToken("adm_tok_123");

  const list = await client.listReviews();
  assert.equal(list.status, 200);
  assert.equal(list.data.items.length, 1);

  const approved = await client.approveRevision(GAME_ID, REVISION_ID);
  assert.equal(approved.data.status, "published");
  assert.equal(approved.data.publishedRevisionId, REVISION_ID);

  const rejected = await client.rejectRevision(GAME_ID, REVISION_ID, {
    reason: "  Fix icon  ",
  });
  assert.equal(rejected.data.status, "changesRequested");
  assert.equal(rejected.data.reason, "Fix icon");

  const unpublishedNoReason = await client.unpublishGame(GAME_ID);
  assert.equal(unpublishedNoReason.data.status, "unpublished");

  const unpublishedWithReason = await client.unpublishGame(GAME_ID, {
    reason: "  Critical crash  ",
  });
  assert.equal(unpublishedWithReason.data.status, "unpublished");

  assert.equal(seen.length, 5);
  assert.equal(seen[0].url, `${adminApiBaseUrl}/v1/admin/reviews`);
  assert.equal(seen[0].init.method, "GET");
  assert.equal(seen[0].init.headers.Authorization, "Bearer adm_tok_123");
  assert.equal(seen[0].init.credentials, "omit");
  assert.equal(seen[0].init.cache, "no-store");
  assert.equal(seen[0].init.redirect, "error");
  assert.equal(seen[0].init.body, undefined);

  assert.equal(
    seen[1].url,
    `${adminApiBaseUrl}/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/approve`,
  );
  assert.equal(seen[1].init.method, "POST");
  assert.equal(seen[1].init.body, undefined);
  assert.equal(seen[1].init.headers["Content-Type"], undefined);

  assert.equal(
    seen[2].url,
    `${adminApiBaseUrl}/v1/admin/games/${GAME_ID}/revisions/${REVISION_ID}/reject`,
  );
  assert.equal(seen[2].init.method, "POST");
  assert.equal(seen[2].init.headers["Content-Type"], "application/json");
  assert.equal(seen[2].init.body, JSON.stringify({ reason: "Fix icon" }));

  assert.equal(
    seen[3].url,
    `${adminApiBaseUrl}/v1/admin/games/${GAME_ID}/unpublish`,
  );
  assert.equal(seen[3].init.method, "POST");
  assert.equal(seen[3].init.body, undefined);
  assert.equal(seen[3].init.headers["Content-Type"], undefined);

  assert.equal(
    seen[4].url,
    `${adminApiBaseUrl}/v1/admin/games/${GAME_ID}/unpublish`,
  );
  assert.equal(seen[4].init.method, "POST");
  assert.equal(seen[4].init.headers["Content-Type"], "application/json");
  assert.equal(
    seen[4].init.body,
    JSON.stringify({ reason: "Critical crash" }),
  );
});

test("reject and unpublish validate reason client-side before sending any request", async () => {
  let calls = 0;
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async () => {
      calls += 1;
      return jsonResponse(200, {});
    },
  });
  client.setToken("adm_tok_123");

  for (const bad of ["", "   ", "\n\t", "x".repeat(MAX_ADMIN_REASON_LENGTH + 1)]) {
    await assert.rejects(
      () => client.rejectRevision(GAME_ID, REVISION_ID, { reason: bad }),
      (error) =>
        error instanceof AdminClientError &&
        error.kind === "validation" &&
        error.code === "BAD_REQUEST",
    );
  }

  await assert.rejects(
    () =>
      client.unpublishGame(GAME_ID, {
        reason: "y".repeat(MAX_ADMIN_REASON_LENGTH + 1),
      }),
    (error) =>
      error instanceof AdminClientError &&
      error.kind === "validation" &&
      error.code === "BAD_REQUEST",
  );

  assert.equal(calls, 0);
});

test("401 clears in-memory token while 400/403/404/409/503 preserve error envelopes without auto-retry", async () => {
  const scenarios = [
    [400, "BAD_REQUEST", "Invalid game or revision ID"],
    [403, "FORBIDDEN", "Publisher role required"],
    [404, "NOT_FOUND", "Revision not found"],
    [409, "CONFLICT", "Uploaded R2 artifact is required before publishing"],
    [503, "ADMIN_REVIEW_NOT_CONFIGURED", "Admin review API is not configured"],
  ];

  for (const [status, code, message] of scenarios) {
    let calls = 0;
    const client = createAdminClient({
      baseUrl: adminApiBaseUrl,
      fetch: async () => {
        calls += 1;
        return jsonResponse(status, { error: { code, message } });
      },
    });
    client.setToken("adm_tok_123");

    await assert.rejects(
      () => client.approveRevision(GAME_ID, REVISION_ID),
      (error) =>
        error instanceof AdminClientError &&
        error.kind === "server" &&
        error.status === status &&
        error.code === code &&
        error.message === message &&
        error.payload?.error?.code === code,
    );
    assert.equal(calls, 1, `no auto-retry for HTTP ${status}`);
    assert.equal(client.hasToken(), true, `HTTP ${status} keeps token`);
  }

  let calls401 = 0;
  const client401 = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async () => {
      calls401 += 1;
      return jsonResponse(401, {
        error: { code: "UNAUTHORIZED", message: "UNAUTHORIZED" },
      });
    },
  });
  client401.setToken("expired_tok");
  await assert.rejects(
    () => client401.listReviews(),
    (error) =>
      error instanceof AdminClientError &&
      error.status === 401 &&
      error.code === "UNAUTHORIZED",
  );
  assert.equal(calls401, 1);
  assert.equal(client401.hasToken(), false);
});

test("network failure reports uncertain error with zero automatic retries", async () => {
  let calls = 0;
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async () => {
      calls += 1;
      throw new TypeError("Failed to fetch");
    },
  });
  client.setToken("adm_tok_123");

  await assert.rejects(
    () => client.approveRevision(GAME_ID, REVISION_ID),
    (error) => error instanceof AdminClientError && error.kind === "uncertain",
  );
  assert.equal(calls, 1);
  assert.equal(client.hasToken(), true);
});
