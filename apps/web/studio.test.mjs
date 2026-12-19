import test from "node:test";
import assert from "node:assert/strict";
import {
  renderStudio,
  studioHeader,
  studioLogin,
  studioCreate,
} from "./studio.mjs";
const identity = { wallet: "synthetic-wallet" };
test("wallet chip opens account; logout is explicit on account screen", () => {
  const header = studioHeader(identity);
  assert.match(header, /href="\/account"/);
  assert.doesNotMatch(header, /data-action="logout"/);
  assert.match(
    renderStudio({ view: "account", identity }),
    /data-action="logout">Sign out of builder session/,
  );
});
test("real owned names are escaped and live remains separate from draft review", () => {
  const html = renderStudio({
    rows: [
      {
        state: "loaded",
        game: { id: "a", slug: "opaque", publishedRevisionId: "live" },
        revision: {
          metadata: { name: "<Private>" },
          review: { state: "changesRequested" },
        },
        published: { id: "live", publication: { state: "live" } },
      },
    ],
  });
  assert.match(html, /&lt;Private&gt;/);
  assert.match(html, /Changes requested/);
  assert.match(html, /Live on AZCADE/);
  assert.match(html, /Open game/);
});
test("failed row offers read retry without hiding successfully loaded rows", () => {
  const html = renderStudio({
    rows: [
      { state: "error", game: { id: "a" } },
      {
        state: "loaded",
        game: { id: "b" },
        revision: {
          metadata: { name: "Saved game" },
          review: { state: "draft" },
        },
      },
    ],
  });
  assert.match(html, /data-owned-retry="a"/);
  assert.match(html, /Saved game/);
});
test("Privy is primary login above divider and Phantom is secondary; create preserves name safely", () => {
  const login = studioLogin({ allowPrivyToken: true });
  assert.equal((login.match(/ disabled/g) || []).length, 0);
  assert.match(login, /Continue with Privy/);
  assert.match(login, /cmxu4163r002u0hjo296jixkf/);
  assert.match(login, /data-builder-form="privy-email-send"/);
  assert.match(login, /data-privy-oauth="google"/);
  assert.match(login, /data-privy-oauth="github"/);
  assert.match(login, /data-privy-oauth="twitter"/);
  assert.match(login, /<details class="st-privy-manual">/);
  assert.match(login, /Or continue with Solana wallet/);
  assert.match(login, /Continue with Phantom/);
  assert.ok(
    login.indexOf("Continue with Privy") < login.indexOf("Or continue with Solana wallet"),
    "Privy must appear before the wallet divider",
  );
  assert.ok(
    login.indexOf("Or continue with Solana wallet") < login.indexOf("Continue with Phantom"),
    "Phantom must appear below the wallet divider as secondary option",
  );

  // OTP step renders 6-digit verification form with resend and change-email controls
  const otp = studioLogin({
    allowPrivyToken: true,
    privy: { step: "otp", email: "dev+<test>@studio.com" },
  });
  assert.match(otp, /data-builder-form="privy-email-verify"/);
  assert.match(otp, /dev\+&lt;test&gt;@studio\.com/);
  assert.match(otp, /Verify & sign in/);
  assert.match(otp, /data-privy-action="resend-code"/);
  assert.match(otp, /data-privy-action="change-email"/);

  // Non-canonical preview disables OAuth buttons and hides interactive forms
  const previewLogin = studioLogin({ allowPrivyToken: false });
  assert.equal((previewLogin.match(/ disabled/g) || []).length, 3);
  assert.doesNotMatch(previewLogin, /data-builder-form="privy-email-send"/);
  assert.doesNotMatch(previewLogin, /data-builder-form="privy-signin"/);

  assert.match(studioCreate({ name: "<draft>" }), /value="&lt;draft&gt;"/);
});
test("analytics and consent do not manufacture measurements or verification", () => {
  assert.match(renderStudio({ view: "analytics" }), /\[TBD\]/);
  assert.match(
    renderStudio({ view: "assets" }),
    /Backend verification required/,
  );
  assert.doesNotMatch(renderStudio({ view: "assets" }), />Verified</);
});
