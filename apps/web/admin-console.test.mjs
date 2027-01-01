import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { adminPages, renderAdminConsole } from "./admin-console.mjs";
import {
  adminApiBaseUrl,
  createAdminClient,
  createAdminController,
} from "./admin-client.mjs";
test("all admin previews disable privileged actions and preserve navigable routes", () => {
  for (const page of Object.keys(adminPages)) {
    const html = renderAdminConsole(page);
    assert.match(html, /Proposed Admin API · Backend dependency/);
    assert.match(html, /No admin session, capability or live records/);
    assert.doesNotMatch(
      html,
      /\bonclick=|\baction=|data-action=|<script|\/v1\//,
    );
    for (const button of html.matchAll(/<button\b[^>]*>/g))
      assert.match(button[0], /\bdisabled\b/);
    for (const link of html.matchAll(/href="\/admin\/([^"#]+)"/g))
      assert.ok(Object.hasOwn(adminPages, link[1].split("/")[0]));
  }
});
test("unknown route cannot grant admin access", () => {
  assert.match(renderAdminConsole("reviewer"), /Access denied/);
  assert.match(renderAdminConsole("<script>"), /Access denied/);
  assert.doesNotMatch(
    renderAdminConsole("login"),
    /value="(admin|publisher|reviewer)"/,
  );
});
test("approval, publication and withdrawal remain separate", () => {
  assert.match(
    renderAdminConsole("inspect"),
    /Catalog publication is a separate step/,
  );
  assert.match(
    renderAdminConsole("publications"),
    /previous live version stays available/,
  );
  assert.match(renderAdminConsole("withdraw"), /Required audit reason/);
  assert.match(
    renderAdminConsole("withdraw"),
    /disabled[^>]*>Confirm withdrawal/,
  );
});
test("bundled artwork exists and module cannot access credentials or network", async () => {
  const source = await readFile(
    new URL("./admin-console.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /\bfetch\s*\(|localStorage|sessionStorage|Authorization|builder-client|builder-wallet|figma\.com/,
  );
  for (const page of Object.keys(adminPages))
    for (const image of renderAdminConsole(page).matchAll(/src="([^"]+)"/g)) {
      assert.ok(image[1].startsWith("/assets/"), `expected root-absolute asset path, got ${image[1]}`);
      await access(new URL(`.${image[1]}`, import.meta.url));
    }
});

test("selected Tide Tiles inspection cannot display Orbit Hop identity", () => {
  const html = renderAdminConsole("inspect/tide");
  assert.match(html, /Tide Tiles · Revision 1/);
  assert.doesNotMatch(html, /Orbit Hop|studio.novapixel.orbithop|34.2 MiB/);
  assert.match(renderAdminConsole("queue"), /href="\/admin\/inspect\/tide"/);
  assert.match(renderAdminConsole("inspect/unknown"), /Access denied/);
  assert.match(renderAdminConsole("inspect/tide/extra"), /Access denied/);
});

test("admin action groups and denied self-link stay clean", () => {
  const deniedHtml = renderAdminConsole("denied");
  assert.doesNotMatch(deniedHtml, /Preview access denied/);
  assert.match(renderAdminConsole("login"), /Preview access denied/);
  assert.match(
    renderAdminConsole("publications"),
    /<div class="ac-actions"><button[^>]*>Check publication status<\/button><button[^>]*>Publish to AZCADE<\/button><\/div>/,
  );
  assert.match(
    renderAdminConsole("builders"),
    /<div class="ac-actions"><button[^>]*>Record consent<\/button><a href="\/admin\/assets">View asset registry<\/a><\/div>/,
  );
});

test("candidate, protected live and withdrawn history keep distinct identities", () => {
  const comet = renderAdminConsole("publications/comet");
  assert.match(comet, /Comet Courier · Rev.3 \(v1.3.0\)/);
  assert.match(comet, /Comet Courier · Rev.2 \(v1.2.0\)/);
  assert.doesNotMatch(comet, /Publication failed|Previous attempt failed/);
  const withdrawal = renderAdminConsole("withdraw/comet");
  assert.match(withdrawal, /Comet Courier · Rev.2 \(v1.2.0\)/);
  assert.doesNotMatch(withdrawal, /Rev.3|v1.3.0/);
  assert.match(withdrawal, /Artifact ID<\/dt><dd>\[TBD: immutable artifact ID\]/);
  assert.match(withdrawal, /60-second URLs expire naturally/);
  assert.match(withdrawal, /Cancels any unresolved replacement/);
  assert.match(withdrawal, /href="\/admin\/publications\/comet"/);
  const rune = renderAdminConsole("publications/rune");
  assert.match(rune, /Rune Runner · Rev.4 \(v1.1.0\)/);
  assert.doesNotMatch(rune, /awaiting publication|Publication failed|Retry publication/);
  for (const key of ["bloom", "bloom-history"]) {
    const html = renderAdminConsole("publications/" + key);
    assert.doesNotMatch(html, /Currently live|href="\/admin\/withdraw/);
    const withdraw = renderAdminConsole("withdraw/" + key);
    assert.match(withdraw, /No active publication to withdraw/);
    assert.doesNotMatch(withdraw, /Confirm withdrawal|Required audit reason/);
  }
  const failed = renderAdminConsole("publications/bloom");
  assert.match(failed, /Block Bloom · Rev.2 \(v1.0.2\)/);
  assert.match(failed, /Publication failed/);
  const history = renderAdminConsole("publications/bloom-history");
  assert.match(history, /Block Bloom · Rev.1 \(v1.0.1\)/);
  assert.doesNotMatch(history, /Selected revision<\/dt><dd>Block Bloom · Rev.2/);
  assert.match(renderAdminConsole("catalog"), /href="\/admin\/publications\/bloom-history"/);
  assert.match(renderAdminConsole("queue"), /Comet Courier<\/strong><small>Rev.3 · v1.3.0/);
  assert.match(renderAdminConsole("publications/unknown"), /Access denied/);
  assert.match(renderAdminConsole("withdraw/comet/extra"), /Access denied/);
});
 test("audit fields retain labels and registry keeps individual owner and state",()=>{
   const audit=renderAdminConsole("audit");
   for (const label of ["Time","Capability","Revision","Action","Reason"]) assert.ok(audit.includes('data-label="'+label+'"'));
   const registry=renderAdminConsole("assets");
   assert.match(registry,/MOCK owner: Coral Labs/);
   assert.match(registry,/MOCK Approved · Featured Hero/);
   assert.match(registry,/MOCK Pending review/);
   assert.match(registry,/disabled[^>]*>Approve asset/);
 });

test("canonical live admin console renders explicit token sign-in and 3-button flows", async () => {
  const gameId = "11111111-1111-4111-8111-111111111111";
  const revisionId = "22222222-2222-4222-8222-222222222222";
  const queueItem = {
    gameId,
    slug: "orbit-hop",
    revisionId,
    version: 3,
    reviewState: "inReview",
    metadata: { name: "Orbit Hop" },
    submittedAt: "2026-12-19T00:00:00.000Z",
    isPublished: true,
    publishedRevisionId: revisionId,
    artifact: {
      id: "33333333-3333-4333-8333-333333333333",
      objectKey: "games/orbit-hop/rev3.apk",
      byteLength: 35861299,
      sha256: "b".repeat(64),
      status: "uploaded",
    },
    latestReason: null,
    updatedAt: "2026-12-19T01:00:00.000Z",
  };

  let items = [queueItem];
  const calls = [];
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body });
      if (url.endsWith("/v1/admin/reviews")) {
        return { ok: true, status: 200, json: async () => ({ items }) };
      }
      if (url.endsWith("/approve")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            gameId,
            revisionId,
            publishedRevisionId: revisionId,
            status: "published",
            version: 3,
          }),
        };
      }
      if (url.endsWith("/reject")) {
        const parsed = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            gameId,
            revisionId,
            status: "changesRequested",
            reason: parsed.reason,
            version: 3,
          }),
        };
      }
      if (url.endsWith("/unpublish")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ gameId, status: "unpublished" }),
        };
      }
      throw new Error(`Unexpected URL ${url}`);
    },
  });

  const controller = createAdminController({ client });

  // Signed-out canonical login has explicit password input (never auto-filled)
  const loginHtml = renderAdminConsole("login", controller.snapshot());
  assert.match(loginHtml, /data-admin-form="signin"/);
  assert.match(loginHtml, /type="password" name="token"/);
  assert.doesNotMatch(loginHtml, /value="[^"]+"/);
  assert.match(loginHtml, /Builder sessions are isolated and never used/);

  // Sign in loads live queue and renders all 3 minimal controls
  assert.equal(await controller.signIn("adm_live_token"), true);
  const queueHtml = renderAdminConsole("queue", controller.snapshot());
  assert.match(queueHtml, /Orbit Hop/);
  assert.match(queueHtml, /data-admin-action="approve"/);
  assert.match(queueHtml, /data-admin-form="reject"/);
  assert.match(queueHtml, /data-admin-form="unpublish"/);
  assert.match(queueHtml, /data-admin-action="signout"/);
  assert.match(queueHtml, new RegExp("b".repeat(64)));

  // Live inspection route renders full item details and 3 buttons
  const inspectHtml = renderAdminConsole(
    `inspect/${gameId}/${revisionId}`,
    controller.snapshot(),
  );
  assert.match(inspectHtml, /Live revision inspection/);
  assert.match(inspectHtml, /games\/orbit-hop\/rev3\.apk/);
  assert.match(inspectHtml, /data-admin-action="approve"/);
  assert.match(inspectHtml, /data-admin-form="reject"/);
  assert.match(inspectHtml, /data-admin-form="unpublish"/);

  // Approve, Reject (with reason), Unpublish (with optional reason)
  assert.equal(await controller.approve(gameId, revisionId), true);
  assert.match(controller.snapshot().notice, /Approved and published revision/);

  assert.equal(await controller.reject(gameId, revisionId, "   "), false);
  assert.match(controller.snapshot().error.message, /1 and 1000/);

  assert.equal(
    await controller.reject(gameId, revisionId, "Missing privacy policy"),
    true,
  );
  assert.match(controller.snapshot().notice, /Rejected revision/);

  assert.equal(await controller.unpublish(gameId, "Emergency kill-switch"), true);
  assert.match(controller.snapshot().notice, /Unpublished game/);

  // Sign out clears in-memory token and all loaded admin queue state immediately
  controller.signOut();
  const afterSignOut = controller.snapshot();
  assert.equal(afterSignOut.signedIn, false);
  assert.deepEqual(afterSignOut.items, []);
  assert.equal(client.hasToken(), false);
  assert.match(
    renderAdminConsole("queue", afterSignOut),
    /Admin sign-in required/,
  );

  // Empty state renders honestly
  items = [];
  assert.equal(await controller.signIn("adm_live_token"), true);
  assert.match(
    renderAdminConsole("queue", controller.snapshot()),
    /No games in the review queue/,
  );
});

test("canonical live admin console shows clear server error when R2 artifact is missing or 401/403 occurs", async () => {
  const gameId = "11111111-1111-4111-8111-111111111111";
  const revisionId = "22222222-2222-4222-8222-222222222222";
  let mode = "ok";
  const client = createAdminClient({
    baseUrl: adminApiBaseUrl,
    fetch: async (url) => {
      if (mode === "401") {
        return {
          ok: false,
          status: 401,
          json: async () => ({
            error: { code: "UNAUTHORIZED", message: "Invalid admin token" },
          }),
        };
      }
      if (mode === "403") {
        return {
          ok: false,
          status: 403,
          json: async () => ({
            error: { code: "FORBIDDEN", message: "Publisher role required" },
          }),
        };
      }
      if (url.endsWith("/approve")) {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            error: {
              code: "CONFLICT",
              message: "Uploaded R2 artifact is required before publishing",
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              gameId,
              slug: "no-apk-game",
              revisionId,
              version: 1,
              reviewState: "inReview",
              metadata: { name: "No APK Game" },
              submittedAt: null,
              isPublished: false,
              publishedRevisionId: null,
              artifact: null,
              latestReason: null,
              updatedAt: "2026-12-19T01:00:00.000Z",
            },
          ],
        }),
      };
    },
  });

  const controller = createAdminController({ client });
  assert.equal(await controller.signIn("adm_tok"), true);
  assert.equal(await controller.approve(gameId, revisionId), false);
  const conflictHtml = renderAdminConsole("queue", controller.snapshot());
  assert.match(conflictHtml, /No uploaded R2 artifact/);
  assert.match(conflictHtml, /HTTP 409 · CONFLICT/);
  assert.match(
    conflictHtml,
    /Uploaded R2 artifact is required before publishing/,
  );

  mode = "403";
  assert.equal(await controller.unpublish(gameId), false);
  const forbiddenHtml = renderAdminConsole("queue", controller.snapshot());
  assert.match(forbiddenHtml, /HTTP 403 · FORBIDDEN/);
  assert.match(forbiddenHtml, /Publisher role required/);
  assert.equal(controller.snapshot().signedIn, true);

  mode = "401";
  assert.equal(await controller.refresh(), false);
  const unauthSnap = controller.snapshot();
  assert.equal(unauthSnap.signedIn, false);
  assert.deepEqual(unauthSnap.items, []);
  const unauthHtml = renderAdminConsole("login", unauthSnap);
  assert.match(unauthHtml, /HTTP 401 · UNAUTHORIZED/);
});

test("admin access requires successful verification and expires on denied queue reads", async () => {
  let denied = true;
  const client = createAdminClient({baseUrl:adminApiBaseUrl,fetch:async () => denied
    ? {ok:false,status:403,json:async()=>({error:{code:"FORBIDDEN",message:"Denied"}})}
    : {ok:true,status:200,json:async()=>({items:[]})}});
  const controller = createAdminController({client});
  const pending = controller.signIn("DEMO");
  assert.equal(controller.snapshot().signedIn,false);
  assert.equal(await pending,false);
  assert.equal(client.hasToken(),false);
  assert.equal(await controller.approve("x","y"),false);
  denied=false;
  assert.equal(await controller.signIn("test-session"),true);
  denied=true;
  await controller.refresh();
  assert.equal(controller.snapshot().signedIn,false);
});

test("publication filter only includes matching rows", () => {
  const live = {enabled:true, signedIn:true, items:[true,false].map(isPublished => ({
    gameId: isPublished ? "first" : "second", revisionId:"rev", isPublished, version:1,
  }))};
  const html = renderAdminConsole("queue", live, "published");
  assert.match(html, /inspect\/first\/rev/);
  assert.doesNotMatch(html, /inspect\/second\/rev/);
});

test("live inspection follows the filtered queue and rejects unknown filters", () => {
  const items = ["one","two","three"].map((id,i) => ({
    gameId:id, revisionId:id, version:1, isPublished:i!==1, metadata:{name:id},
  }));
  const live = {enabled:true, signedIn:true, items};
  const filtered = renderAdminConsole("inspect/one/one",live,"published");
  assert.match(filtered,/inspect\/three\/three\?filter=published/);
  assert.doesNotMatch(filtered,/inspect\/two/);
  assert.match(renderAdminConsole("inspect/three/three",live,"published"),/inspect\/one\/one\?filter=published/);
  const unknown = renderAdminConsole("inspect/one/one",live,"invalid");
  assert.match(unknown,/inspect\/two\/two"/);
  assert.doesNotMatch(unknown,/filter=invalid/);
  assert.match(renderAdminConsole("inspect/two/two",live,"published"),/Revision not found/);
});

test("request changes preview cannot submit a rejection", () => {
  const live = {enabled:true, signedIn:true, items:[{gameId:"g",revisionId:"r",version:2}]};
  const html = renderAdminConsole("inspect/g/r",live);
  const preview = html.split('<details class="ac-request">')[1].split("</details>")[0];
  assert.match(preview, /<fieldset disabled>/);
  assert.match(preview, /type="button" disabled>Send feedback/);
  assert.doesNotMatch(preview, /<form|data-admin-/);
});
