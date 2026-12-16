import {renderStudio,studioHeader,studioLogin,studioCreate} from "./studio.mjs";
import {publicRoute, renderPublic} from "./public-pages.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as state from './state.mjs';
import {isBuilderOrigin} from './builder-wallet.mjs';
import {createDraftWorkspace} from './draft-workspace.mjs';
const source = (await readFile(new URL('./app.mjs', import.meta.url), 'utf8')).replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g, '');
function portal({ real = true, wallet = true, failure = false, cooldown = false, logoutResult = { data: { revoked: true } }, logoutFailure = false, origin = real ? 'https://azcade-builder.vercel.app' : 'https://preview.invalid' } = {}) {
  let active = false, ticks, clicks, verifies = 0, logouts = 0;
  const screen = { querySelector:()=>null, innerHTML: '', addEventListener(type, fn) { if (type === 'click') clicks = fn; } };
  const announcement = { textContent: '' };
  const location = { origin, hash: '#/dashboard' };
  const document = { querySelector: selector => selector === '#app' ? screen : selector === '#announcement' ? announcement : selector === '.skip' ? { addEventListener() {} } : null, body: { classList: { toggle() {} } } };
  const controller = { crud: {games:async()=>({data:[]})}, signedIn: () => active, retryAt: () => cooldown ? Date.now() + 60000 : 0,
    async signIn() { verifies++; if (failure) throw Error('cancelled'); active = true; return { builder: { wallet: '1'.repeat(32) } }; },
    async logout() { active = false; logouts++; if (failure || logoutFailure) throw Error('network'); return logoutResult; } };
  const context = {history:{replaceState(_a,_b,hash){location.hash=hash;}}, renderStudio,studioHeader,studioLogin,studioCreate, publicRoute, renderPublic, ...state, createDraftWorkspace, document, location, navigator: {}, Date, setTimeout() {}, setInterval(fn) { ticks = fn; }, requestAnimationFrame() {},
    window: { fetch() { throw Error('unexpected API request'); }, addEventListener() {}, scrollTo() {} },
    isBuilderOrigin, createBuilderWalletController: () => controller,
    discoverBuilderWallets: () => ({ get: () => wallet ? [{ name: 'Phantom' }] : [] }),
    iconPaths: new Proxy({}, { get: () => ({ d: '' }) }) };
  vm.runInNewContext(source, context);
  return { html: () => screen.innerHTML, message: () => announcement.textContent,
    navigate: hash => {location.hash=hash;context.render();},
    workspace: workspaceAction => clicks({target:{closest:()=>({dataset:{workspaceAction}})}}),
    click: action => clicks({ target: { closest: () => ({ dataset: { action } }) } }),
    expire() { active = false; ticks(); }, counts: () => ({ verifies, logouts }) };
}
test('stable portal authenticates, hides mock data and revokes logout', async () => {
  const page = portal(); assert.match(page.html(), /Login/);
  await page.click('signin'); assert.match(page.html(), /My games/);
  assert.doesNotMatch(page.html(), /New submission|Comet Courier|Block Bloom|Publication previews/);
  await page.click('new'); assert.equal(page.counts().verifies, 1);
  await page.click('logout'); assert.equal(page.counts().logouts, 1); assert.match(page.message(), /revoked/);
});
test('missing provider, cancellation and cooldown never become mock success', async () => {
  for (const options of [{ wallet: false }, { failure: true }, { cooldown: true }]) {
    const page = portal(options); await page.click('signin');
    assert.doesNotMatch(page.html(), /Builder connected|Publication previews|New submission/);
    if (options.cooldown) { assert.match(page.html(), /disabled/); assert.equal(page.counts().verifies, 0); }
    else assert.match(page.message(), options.wallet === false ? /enable Phantom/ : /not completed/);
  }
});
test('session invalidation clears identity; preview stays explicitly mock', async () => {
  const page = portal(); await page.click('signin'); page.expire(); assert.match(page.html(), /session ended/);
  const demo = portal({ real: false }); assert.match(demo.html(), /Login/);
  await demo.click('signin'); assert.equal(demo.counts().verifies, 0); assert.match(demo.html(), /MOCK preview/);
});
test('logout claims revocation only with explicit server confirmation', async () => {
  for (const logoutResult of [null, {}, { data: { revoked: false } }]) {
    const page = portal({ logoutResult }); await page.click('signin');
    await page.click('logout');
    assert.equal(page.message(), 'Signed out.');
    assert.doesNotMatch(page.html(), /Builder connected/);
  }
  const uncertain = portal({ logoutFailure: true }); await uncertain.click('signin');
  await uncertain.click('logout');
  assert.match(uncertain.message(), /Server logout could not be confirmed/);
  assert.doesNotMatch(uncertain.html(), /Builder connected/);
});

test('custom domain uses real login and never falls back to mock on failed backend auth', async () => {
  for (const failure of [false, true]) {
    const page = portal({origin:'https://azcade.zahdoan.space', failure});
    await page.click('signin');
    assert.equal(page.counts().verifies, 1);
    assert.doesNotMatch(page.html(), /Publication previews|Comet Courier|Block Bloom/);
    if (failure) assert.match(page.message(), /not completed/);
    else assert.match(page.html(), /No games yet/);
  }
});

test('Create preserves input while Account takes route precedence',async()=>{
 const page=portal();await page.click('signin');await page.workspace('new');assert.match(page.html(),/Create a new game/);page.navigate('#/account');assert.match(page.html(),/Account &amp; session|Account & session/);assert.doesNotMatch(page.html(),/Create a new game/);page.navigate('#/dashboard');assert.match(page.html(),/Create a new game/);
});
