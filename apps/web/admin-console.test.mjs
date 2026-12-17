import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { adminPages, renderAdminConsole } from "./admin-console.mjs";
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
    for (const link of html.matchAll(/href="#\/admin\/([^"#]+)"/g))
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
    for (const image of renderAdminConsole(page).matchAll(/src="([^"]+)"/g))
      await access(new URL(image[1], import.meta.url));
});

test("selected Tide Tiles inspection cannot display Orbit Hop identity", () => {
  const html = renderAdminConsole("inspect/tide");
  assert.match(html, /Tide Tiles · Revision 1/);
  assert.doesNotMatch(html, /Orbit Hop|studio.novapixel.orbithop|34.2 MiB/);
  assert.match(renderAdminConsole("queue"), /href="#\/admin\/inspect\/tide"/);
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
    /<div class="ac-actions"><button[^>]*>Record consent<\/button><a href="#\/admin\/assets">View asset registry<\/a><\/div>/,
  );
});

 test("publication context survives withdrawal and rejects unknown contexts", () => {
   for (const [key,name,revision] of [["comet","Comet Courier","Rev.2 (v1.2.0)"],["bloom","Block Bloom","Rev.2 (v1.0.2)"]]) {
     const publication=renderAdminConsole("publications/"+key);
     assert.ok(publication.includes(name));
     assert.ok(publication.includes(revision));
     assert.ok(publication.includes('href="#/admin/withdraw/'+key+'"'));
     const withdrawal=renderAdminConsole("withdraw/"+key);
     assert.ok(withdrawal.includes(name));
     assert.ok(withdrawal.includes('href="#/admin/publications/'+key+'"'));
     assert.match(withdrawal,/60-second URLs expire naturally/);
     assert.match(withdrawal,/Cancels any unresolved replacement/);
     assert.match(withdrawal,/disabled[^>]*>Confirm withdrawal/);
   }
   assert.match(renderAdminConsole("publications/unknown"),/Access denied/);
   assert.match(renderAdminConsole("withdraw/comet/extra"),/Access denied/);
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
