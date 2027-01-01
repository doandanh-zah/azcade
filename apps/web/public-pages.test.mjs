import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import vm from 'node:vm';
import {
  publicRoute,
  renderPublic,
  publicGames,
  PUBLIC_WAITLIST_URL,
  PUBLIC_CATALOG_API_BASE,
  fetchPublicCatalog,
  safeImageUrl,
} from './public-pages.mjs';
import { createQrMatrix } from './qr.mjs';
import * as state from './state.mjs';
import { isBuilderOrigin } from './builder-wallet.mjs';
import { createDraftWorkspace } from './draft-workspace.mjs';
import { renderStorePreview, updateMetadataCounters } from './game-workspace.mjs';
import { renderStudio, studioHeader, studioLogin, studioCreate } from './studio.mjs';
import { renderAdminConsole } from './admin-console.mjs';
import {
  adminApiBaseUrl,
  isAdminOrigin,
  createAdminClient,
  createAdminController,
} from './admin-client.mjs';

test('public routes do not intercept owned game, dashboard or admin paths', () => {
  for (const path of ['/dashboard', '/game/id/rev/listing', '/admin', '#/dashboard', '#/game/id/rev/listing', '#/admin']) {
    assert.equal(publicRoute(path), null);
  }
  assert.equal(publicRoute('/quickstart?section=published').page, 'guide');
  assert.equal(publicRoute('#/quickstart?section=published').page, 'guide');
  assert.equal(publicRoute('/catalog?section=Puzzle').section, 'Puzzle');
  assert.equal(publicRoute('/catalog?section=Puzzle&text=bloom').text, 'bloom');
  assert.equal(publicRoute('#/catalog?section=Puzzle&text=bloom').text, 'bloom');
  assert.deepEqual(publicRoute('/#waitlist'), { page: 'home', section: 'waitlist', text: '' });
  assert.deepEqual(publicRoute('#waitlist'), { page: 'home', section: 'waitlist', text: '' });
  assert.equal(publicRoute('/catalog/unknown'), null);
});

test('catalog filters actual labeled MOCK records without inventing downloads', () => {
  const puzzle = renderPublic('catalog', 'Puzzle');
  assert.match(puzzle, /Block Bloom/);
  assert.doesNotMatch(puzzle, /Comet Courier/);
  assert.match(renderPublic('catalog', 'GameFi'), /No MOCK games/);
  for (const page of ['home', 'catalog', 'tools', 'guide', 'reference']) {
    const html = renderPublic(page);
    assert.match(html, /<main id="main" tabindex="-1"/);
    assert.doesNotMatch(html, /data-action="(?:submit|signin|copy)"|https:\/\/www\.figma\.com\/api\/mcp\/asset|[\u2013\u2014]/);
  }
});

test('readiness and non-executable SDK examples stay honest', () => {
  assert.match(renderPublic('home'), /Live today/);
  assert.match(renderPublic('home'), /Not enabled/);
  assert.match(renderPublic('guide'), /one hour/);
  assert.match(renderPublic('guide'), /Keep your signing key private/);
  assert.match(renderPublic('reference'), /Illustrative pseudocode/);
  assert.match(renderPublic('reference'), /<button disabled/);
  assert.doesNotMatch(renderPublic('reference'), /AzcadeClient\.|MOCK.*confirmed/);
  assert.doesNotMatch(renderPublic('reference', '<script>'), /<script>/);
});

test('all referenced approved static assets exist locally and are nonempty', async () => {
  const markup = ['home', 'catalog', 'tools'].map((p) => renderPublic(p)).join('');
  for (const m of markup.matchAll(/src="([^"]+)"/g)) {
    assert.ok(m[1].startsWith('/assets/'), `expected root-absolute asset path, got ${m[1]}`);
    assert.ok((await stat(new URL(`.${m[1]}`, import.meta.url))).size > 0);
  }
  assert.equal(publicGames.length, 6);
  const css = await readFile(new URL('./public.css', import.meta.url), 'utf8');
  assert.match(css, /align-items:stretch/);
  assert.match(css, /@media\(max-width:760px\)/);
});

test('public current page has semantic state and mobile home includes approved compact copy', () => {
  assert.match(renderPublic('catalog'), /href="\/catalog" aria-current="page"/);
  assert.match(renderPublic('home'), /Publish your mobile game on AZCADE for Seeker/);
  assert.match(renderPublic('reference', 'setup'), /shared round-result example/);
});

test('root index.html exposes OpenGraph, Twitter Card, and canonical metadata with a real brand asset', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /[\u2013\u2014]/);
  assert.match(html, /<meta property="og:type" content="website" \/>/);
  assert.match(html, /<meta property="og:site_name" content="AZCADE" \/>/);
  assert.match(html, /<meta property="og:title" content="[^"]+" \/>/);
  assert.match(html, /<meta\s+property="og:description"\s+content="[^"]+"\s*\/>/);
  assert.match(html, /<meta property="og:url" content="https:\/\/azcade\.fun\/" \/>/);
  const ogImage = html.match(/<meta property="og:image" content="https:\/\/azcade\.fun\/([^"]+)" \/>/);
  assert.ok(ogImage, 'og:image must point to a real asset under https://azcade.fun/');
  assert.ok((await stat(new URL(`./${ogImage[1]}`, import.meta.url))).size > 0);
  assert.match(html, /<meta name="twitter:card" content="(?:summary|summary_large_image)" \/>/);
  assert.match(html, /<meta name="twitter:title" content="[^"]+" \/>/);
  assert.match(html, /<meta\s+name="twitter:description"\s+content="[^"]+"\s*\/>/);
  assert.match(html, new RegExp(`<meta name="twitter:image" content="https://azcade\\.fun/${ogImage[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" />`));
  assert.match(html, /<link rel="canonical" href="https:\/\/azcade\.fun\/" \/>/);
});

test('landing QR waitlist section renders a valid QR matrix SVG and canonical waitlist URL', () => {
  assert.equal(PUBLIC_WAITLIST_URL, 'https://azcade.fun/#waitlist');
  const matrix = createQrMatrix(PUBLIC_WAITLIST_URL);
  assert.equal(matrix.version, 3);
  assert.equal(matrix.size, 29);

  // Verify all 3 finder patterns (7x7 outer ring + 3x3 center) and timing patterns
  const finderOrigins = [[0, 0], [0, matrix.size - 7], [matrix.size - 7, 0]];
  for (const [or, oc] of finderOrigins) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const expected =
          r === 0 || r === 6 || c === 0 || c === 6 ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4)
            ? 1 : 0;
        assert.equal(matrix.modules[or + r][oc + c], expected);
      }
    }
  }
  for (let i = 8; i < matrix.size - 8; i++) {
    assert.equal(matrix.modules[6][i], i % 2 === 0 ? 1 : 0);
    assert.equal(matrix.modules[i][6], i % 2 === 0 ? 1 : 0);
  }
  assert.equal(matrix.modules[matrix.size - 8][8], 1);

  const homeHtml = renderPublic('home');
  assert.match(homeHtml, /id="waitlist"/);
  assert.match(homeHtml, /class="cs-qr-svg" viewBox="0 0 37 37" role="img"/);
  assert.match(homeHtml, /href="https:\/\/azcade\.fun\/#waitlist"/);
  assert.match(homeHtml, /data-waitlist-copy="https:\/\/azcade\.fun\/#waitlist"/);
});

test('live public catalog client fetches read-only API, escapes XSS, validates image URLs, and handles empty/error honestly', async () => {
  const requests = [];
  const sampleApiGames = [
    {
      id: 'star-hop<script>',
      name: 'Star <img src=x onerror=alert(1)> Hop',
      maker: '<b>Indie</b> Studio',
      category: 'puzzle',
      themeKey: 'blockBloom',
      icon: { kind: 'url', url: 'javascript:alert(1)' },
      keyArt: { kind: 'url', url: 'https://cdn.example.com/star-hop.webp' },
      screenshots: [],
      description: 'Dodge "asteroids" & collect <stars>.',
      paintPerRound: null,
      price: { kind: 'free' },
      owned: true,
    },
  ];
  const { games } = await fetchPublicCatalog({
    category: 'Puzzle',
    text: 'star',
    fetch: async (url, init) => {
      requests.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => sampleApiGames,
      };
    },
  });

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, `${PUBLIC_CATALOG_API_BASE}/v1/catalog/games?category=puzzle&text=star`);
  assert.equal(requests[0].init.method, 'GET');
  assert.equal(requests[0].init.credentials, 'omit');
  assert.equal(requests[0].init.headers.Authorization, undefined);
  assert.equal(games.length, 1);
  assert.equal(games[0].iconUrl, null);
  assert.equal(games[0].keyArtUrl, 'https://cdn.example.com/star-hop.webp');
  assert.equal(safeImageUrl('http://localhost:8080/icon.png'), 'http://localhost:8080/icon.png');
  assert.equal(safeImageUrl('http://example.com/icon.png'), null);
  assert.equal(safeImageUrl('data:image/svg+xml,<svg/>'), null);

  const readyHtml = renderPublic('catalog', 'Puzzle', {
    liveCatalog: { status: 'ready', games, message: '', text: 'star' },
  });
  assert.match(readyHtml, /Star &lt;img src=x onerror=alert\(1\)&gt; Hop/);
  assert.match(readyHtml, /&lt;b&gt;Indie&lt;\/b&gt; Studio/);
  assert.match(readyHtml, /https:\/\/cdn\.example\.com\/star-hop\.webp/);
  assert.doesNotMatch(readyHtml, /<script>|javascript:|<img src=x|Comet Courier|Block Bloom/);

  const emptyHtml = renderPublic('catalog', '', {
    liveCatalog: { status: 'empty', games: [], message: '', text: '' },
  });
  const emptyMain = emptyHtml.match(/<main[\s\S]*?<\/main>/)?.[0] || '';
  assert.match(emptyMain, /No published games found/);
  assert.doesNotMatch(emptyMain, /Comet Courier|Block Bloom|MOCK/);

  const errorHtml = renderPublic('catalog', '', {
    liveCatalog: { status: 'error', games: [], message: 'Public catalog is not active yet.', text: '' },
  });
  const errorMain = errorHtml.match(/<main[\s\S]*?<\/main>/)?.[0] || '';
  assert.match(errorMain, /Could not load the live catalog/);
  assert.match(errorMain, /data-catalog-retry/);
  assert.doesNotMatch(errorMain, /Comet Courier|Block Bloom|MOCK/);
});

test('app composition wires live catalog only on canonical origins and keeps non-canonical origins on MOCK with zero fetch calls', async () => {
  const source = (await readFile(new URL('./app.mjs', import.meta.url), 'utf8'))
    .replace(/import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/g, '');

  function mountApp({ origin, fetchImpl, initialUrl = '/catalog' }) {
    let clicks, popstate;
    const loadedModules = [];
    const screen = {
      innerHTML: '',
      querySelector: () => null,
      addEventListener(type, fn) {
        if (type === 'click') clicks = fn;
      },
    };
    const parsedInitial = new URL(initialUrl, origin);
    const location = {
      origin,
      pathname: parsedInitial.pathname,
      search: parsedInitial.search,
      hash: parsedInitial.hash,
    };
    function applyLocation(url) {
      const parsed = new URL(url, `${origin}${location.pathname}`);
      location.pathname = parsed.pathname;
      location.search = parsed.search;
      location.hash = parsed.hash;
    }
    const document = {
      querySelector: (selector) =>
        selector === '#app' ? screen
          : selector === '#announcement' ? { textContent: '' }
            : selector === '.skip' ? { addEventListener() {} }
              : null,
      body: { classList: { toggle() {} } },
    };
    const context = {
      history: { replaceState(_a, _b, url) { applyLocation(url); }, pushState(_a, _b, url) { applyLocation(url); } },
      FormData: function FormDataMock(form) { return Object.entries(form.values || {}); },
      __azcadeLoadModule: async (specifier) => {
        loadedModules.push(specifier);
        const map = {
          './studio.mjs': { renderStudio, studioHeader, studioLogin, studioCreate },
          './draft-workspace.mjs': { createDraftWorkspace },
          './game-workspace.mjs': { renderStorePreview, updateMetadataCounters },
          './admin-console.mjs': { renderAdminConsole },
          './admin-client.mjs': { adminApiBaseUrl, isAdminOrigin, createAdminClient, createAdminController },
        };
        if (!map[specifier]) throw new Error(`Unexpected lazy module: ${specifier}`);
        return map[specifier];
      },
      publicRoute,
      renderPublic,
      fetchPublicCatalog,
      PUBLIC_CATALOG_API_BASE,
      ...state,
      document,
      location,
      URL,
      URLSearchParams,
      navigator: {},
      Date,
      setTimeout() {},
      setInterval() {},
      requestAnimationFrame() {},
      window: {
        fetch: fetchImpl,
        addEventListener(type, fn) {
          if (type === 'popstate') popstate = fn;
        },
        scrollTo() {},
      },
      isBuilderOrigin,
      createBuilderWalletController: () => ({
        crud: {},
        signedIn: () => false,
        retryAt: () => 0,
      }),
      discoverBuilderWallets: () => ({ get: () => [] }),
      iconPaths: new Proxy({}, { get: () => ({ d: '' }) }),
    };
    vm.runInNewContext(source, context);
    return {
      html: () => screen.innerHTML,
      loadedModules: () => [...loadedModules],
      retry: () => clicks({ target: { closest: (sel) => sel === '[data-catalog-retry]' ? {} : null } }),
      navigate: async (url) => {
        applyLocation(url);
        await popstate();
      },
    };
  }

  // Non-canonical origin: zero network calls, zero lazy studio/admin module loads, labeled MOCK catalog preview
  let previewCalls = 0;
  const preview = mountApp({
    origin: 'https://preview.invalid',
    fetchImpl: async () => {
      previewCalls++;
      throw new Error('non-canonical origin must not fetch');
    },
  });
  await new Promise(setImmediate);
  assert.equal(previewCalls, 0);
  assert.deepEqual(preview.loadedModules(), []);
  assert.match(preview.html(), /All 6 titles are MOCK/);
  assert.match(preview.html(), /Comet Courier/);

  // Canonical origin: fetches live catalog, handles error + explicit retry -> empty state, never shows MOCK
  let canonicalCalls = 0;
  const canonical = mountApp({
    origin: 'https://azcade.fun',
    fetchImpl: async (url) => {
      canonicalCalls++;
      assert.equal(url, `${PUBLIC_CATALOG_API_BASE}/v1/catalog/games`);
      if (canonicalCalls === 1) {
        return { ok: false, status: 503, json: async () => ({ error: { code: 'PILOT_NOT_ACTIVE' } }) };
      }
      return { ok: true, status: 200, json: async () => [] };
    },
  });
  assert.equal(canonical.loadedModules().length, 0);
  assert.match(canonical.html(), /Loading published games/);
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(canonicalCalls, 1);
  assert.match(canonical.html(), /Public catalog is not active yet/);
  assert.doesNotMatch(canonical.html(), /Comet Courier|Block Bloom/);

  canonical.retry();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(canonicalCalls, 2);
  assert.match(canonical.html(), /No published games found/);
  assert.doesNotMatch(canonical.html(), /Comet Courier|Block Bloom/);
});

test('Cloudflare Pages _headers is copied into dist/_headers with expected Cache-Control rules', async () => {
  const srcHeaders = await readFile(new URL('./_headers', import.meta.url), 'utf8');
  const distHeaders = await readFile(new URL('./dist/_headers', import.meta.url), 'utf8');
  assert.equal(distHeaders, srcHeaders);
  assert.match(distHeaders, /\/assets\/\*\r?\n  Cache-Control: public, max-age=31536000, immutable/);
  assert.match(distHeaders, /\/\*\.mjs\r?\n  Cache-Control: no-cache, must-revalidate/);
  assert.match(distHeaders, /\/bundle\.css\r?\n  Cache-Control: no-cache, must-revalidate/);
});

test('public home page reflects locked $0 upfront, 15% Standard / 30% Full-Service tiers and 0% Founding Dev promo', () => {
  const homeHtml = renderPublic('home');
  assert.match(homeHtml, /\$0 upfront listing fee/);
  assert.match(homeHtml, /15% Standard/);
  assert.match(homeHtml, /85% Dev \/ 15% AZCADE/);
  assert.match(homeHtml, /30% Full-Service/);
  assert.match(homeHtml, /70% Dev \/ 30% AZCADE/);
  assert.match(homeHtml, /0% platform fee for Season 0 Founding Developers/);
  assert.doesNotMatch(homeHtml, /[\u2013\u2014]/);
});

test('catalog azcPerRound preserves null and zero with legacy fallback',async()=>{
 const {games}=await fetchPublicCatalog({fetch:async()=>new Response(JSON.stringify([{name:'New',azcPerRound:0,paintPerRound:9},{name:'Null',azcPerRound:null,paintPerRound:9},{name:'Legacy',paintPerRound:3}]))});assert.deepEqual(games.map(g=>g.azcPerRound),[0,null,3]);
});

test("hero keeps creation available without preview records on live origins", () => {
  const html = renderPublic("home", "", { liveCatalog: {status:"empty",games:[]} });
  assert.match(html, /From APK to Lobby/);
  assert.match(html, /href="\/new">Create game/);
  assert.doesNotMatch(html, /Cinderstep Courier|data-slide-to/);
});

test("the home tour and examples keep demo titles out of live views", () => {
  const preview = renderPublic("home");
  assert.match(preview, /data-tour="1"/);
  assert.match(preview, /aria-label="Next games"/);
  const live = renderPublic("home", "", {liveCatalog:{status:"error",games:[],message:"Offline"}});
  assert.match(live, /data-catalog-retry/);
  assert.doesNotMatch(live, /Cinderstep Courier/);
});

test("example shelf remains distinct from the live catalog", () => {
  const route = publicRoute("/listing");
  assert.match(renderPublic(route.page, "", route), /data-grid/);
  const html = renderPublic(route.page, "", { ...route, liveCatalog:{status:"empty",games:[]} });
  assert.doesNotMatch(html, /Cinderstep Courier|data-grid/);
});

test("live landing offers draft creation without any demo cards, even on an empty feed", () => {
  const liveCatalog = {status:"ready",games:[{id:"board-1",name:"Board One",category:"board",description:"Test"}]};
  const html = renderPublic("home","",{liveCatalog});
  assert.match(html,/href="\/new">Create game/);
  assert.match(html,/Board One/);
  assert.doesNotMatch(html,/Comet Courier|Block Bloom|data-slide-to/);
  assert.match(renderPublic("home","",{liveCatalog:{status:"empty",games:[]}}),/No published games yet/);
  assert.match(renderPublic("listing","",{liveCatalog,slug:"board-1"}),/Board One/);
  assert.doesNotMatch(renderPublic("listing","",{liveCatalog,slug:"missing"}),/Board One/);
  assert.match(renderPublic("listing","",{liveCatalog,slug:"missing"}),/Listing not found/);
  assert.equal(publicRoute("/listing/%ZZ").slug,"");
});

test("Round 3 examples link to their own detail pages only in preview", () => {
  const preview = renderPublic("home");
  assert.match(preview, /href="\/listing\/cinderstep-courier"/);
  assert.match(preview, /aria-label="Next games"/);
  assert.equal(publicRoute("/listing").page, "catalog");
  const slug = "kelpward-tactics";
  assert.match(renderPublic("listing", "", { slug }), /<h1>Kelpward Tactics<\/h1>/);
  for (const page of ["home", "listing", "catalog"]) {
    const liveCatalog = { games: [], status: "empty" };
    const html = renderPublic(page, "", { slug, liveCatalog });
    assert.doesNotMatch(html, /Kelpward Tactics|Cinderstep Courier/);
    if (page === "listing") assert.match(html, /Listing not found/);
  }
});

test("the public rail escapes API records and encodes opaque ids", () => {
  const games = [{ id: "a/b?test", name: "<b>Game</b>", maker: "<img>", category: "board" }];
  const liveCatalog = { games, status: "ready" };
  const home = renderPublic("home", "", { liveCatalog });
  assert.match(home, /href="\/listing\/a%2Fb%3Ftest"/);
  assert.doesNotMatch(home, /<b>Game|by <img>/);
  const slug = publicRoute("/listing/a%2Fb%3Ftest").slug;
  assert.match(renderPublic("listing", "", { liveCatalog, slug }), /&lt;b&gt;Game/);
});
