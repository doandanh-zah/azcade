import { renderQrSvg } from './qr.mjs';

export const PUBLIC_WAITLIST_URL = 'https://azcade.fun/#waitlist';
export const PUBLIC_CATALOG_API_BASE = 'https://tcqqicjicarycfwxbpks.supabase.co/functions/v1/api';

const CATALOG_CATEGORY_LIST = [
  ['gameFi', 'GameFi'],
  ['action', 'Action'],
  ['puzzle', 'Puzzle'],
  ['adventure', 'Adventure'],
  ['casual', 'Casual'],
  ['strategy', 'Strategy'],
  ['racing', 'Racing'],
  ['sports', 'Sports'],
  ['card', 'Card'],
  ['board', 'Board'],
  ['multiplayer', 'Multiplayer'],
  ['retro', 'Retro'],
];
const CATEGORY_LABEL_BY_ID = new Map(CATALOG_CATEGORY_LIST);
const CATEGORY_ID_BY_LOWER = new Map(
  CATALOG_CATEGORY_LIST.flatMap(([id, label]) => [
    [id.toLowerCase(), id],
    [label.toLowerCase(), id],
  ]),
);
const CATALOG_FILTER_LABELS = ['GameFi', 'Action', 'Puzzle', 'Adventure', 'Casual', 'Strategy', 'Racing', 'Retro'];

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

export function safeImageUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol === 'https:') return parsed.href;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeCategoryId(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  return CATEGORY_ID_BY_LOWER.get(raw.trim().toLowerCase()) || '';
}

function categoryLabel(raw) {
  const id = normalizeCategoryId(raw);
  return (id && CATEGORY_LABEL_BY_ID.get(id)) || (typeof raw === 'string' && raw.trim() ? raw.trim() : 'Game');
}

export async function fetchPublicCatalog({
  apiBase = PUBLIC_CATALOG_API_BASE,
  category = '',
  text = '',
  fetch: send = globalThis.fetch,
} = {}) {
  if (typeof send !== 'function') throw new TypeError('Fetch implementation is required');
  const params = new URLSearchParams();
  const categoryId = normalizeCategoryId(category);
  const queryText = typeof text === 'string' ? text.trim() : '';
  if (categoryId) params.set('category', categoryId);
  if (queryText) params.set('text', queryText);
  const queryString = params.toString();
  const url = `${apiBase.replace(/\/+$/, '')}/v1/catalog/games${queryString ? `?${queryString}` : ''}`;

  const response = await send(url, {
    method: 'GET',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code = typeof payload?.error?.code === 'string' ? payload.error.code : 'HTTP_ERROR';
    const message = code === 'PILOT_NOT_ACTIVE'
      ? 'Public catalog is not active yet.'
      : 'Could not load published games right now. Try again in a moment.';
    const error = new Error(message);
    error.status = response.status;
    error.code = code;
    throw error;
  }

  if (!Array.isArray(payload)) {
    const error = new Error('Received an unexpected catalog response.');
    error.code = 'INVALID_RESPONSE';
    throw error;
  }

  const games = payload
    .filter((item) => item && typeof item === 'object' && typeof item.name === 'string' && item.name.trim())
    .map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      name: item.name.trim(),
      azcPerRound: (() => {
        const value = Object.hasOwn(item, 'azcPerRound') ? item.azcPerRound : item.paintPerRound;
        return Number.isSafeInteger(value) && value >= 0 ? value : null;
      })(),
      maker: typeof item.maker === 'string' && item.maker.trim() ? item.maker.trim() : null,
      category: typeof item.category === 'string' ? item.category : '',
      description: typeof item.description === 'string' ? item.description.trim() : '',
      iconUrl: safeImageUrl(item.icon?.url),
      keyArtUrl: safeImageUrl(item.keyArt?.url),
    }));

  return { games };
}

const a = (path, label, kind = '') => `<a class="cs-link ${kind}" href="/${path}"${kind.includes('cs-current') ? ' aria-current="page"' : ''}>${label}</a>`;
const img = (file, alt = '', cls = '') => `<img class="${cls}" src="/assets/clean-studio/${file}" alt="${alt}" loading="lazy" decoding="async">`;
const dot = (label, live = false) => `<span class="cs-status">${img(live ? '7f93892a4ec36d2b.svg' : 'bd9f41204ca519e2.svg')} ${label}</span>`;

export const publicRoutes = new Set(['home', 'catalog', 'guide', 'tools', 'reference']);
export function publicRoute(input = '/') {
  const raw = String(input ?? '/');
  const [beforeHash, hashPart = ''] = raw.split('#');
  let target = beforeHash;
  if (hashPart.startsWith('/')) {
    target = hashPart;
  } else if (hashPart === 'waitlist' && (!beforeHash || beforeHash === '/')) {
    return { page: 'home', section: 'waitlist', text: '' };
  }
  const [rawPath, query = ''] = target.split('?');
  const path = rawPath.replace(/^\/+/, '').replace(/\/+$/, '');
  const params = new URLSearchParams(query);
  if (path.startsWith('listing/')) {
    let slug = '';
    try { slug = decodeURIComponent(path.slice(8)); } catch { /* Invalid escape. */ }
    return { page: 'listing', slug, section: '', text: '' };
  }
  if (path === 'listing') return { page: 'catalog', section: '', text: '', shelf: true };
  if (path === '') return { page: 'home', section: '', text: '' };
  if (path === 'waitlist') return { page: 'home', section: 'waitlist', text: '' };
  if (path === 'quickstart') return { page: 'guide', section: params.get('section') || '', text: '' };
  return publicRoutes.has(path)
    ? { page: path, section: params.get('section') || '', text: params.get('text') || '' }
    : null;
}

export const publicGames = [
  ['Comet Courier', 'Action', '1.2.0', 'c43b0ca823c51c68.png', '74e94e4ee4f2cf79.png'],
  ['Block Bloom', 'Puzzle', '1.0.2', 'a6a5faea9eca1811.png', '3e7d9e400ea76d01.png'],
  ['Orbit Hop', 'Arcade', '1.3.0', '7e34a1cba619ef64.png', '5502b1f39635e81d.png'],
  ['Ember Run', 'Adventure', '1.0.0', 'fe12500a401d3fee.png', 'f5ae951496b02c61.png'],
  ['Tide Tiles', 'Casual', '1.0.0', '5bc9c958002daba8.png', '3ab54212212bde0c.png'],
  ['Rune Runner', 'Strategy', '1.1.0', '14d762fe5098e562.png', 'f5a1b6683fdb00a6.png'],
];

// Preview-only art supplied with the Round 3 design. Never append to the API feed.
const examples = [
  ['Cinderstep Courier', 'Action', 'Lantern Studio', 'f870927c410e5aed.png', 'Deliver letters across a moonlit cliff city by lantern light. Chain jumps to keep your streak alive.'],
  ['Kelpward Tactics', 'Strategy', 'Harbor Games', '2f2ea8099adb4481.png', 'Lead a reef squad across an underwater battlefield.'],
  ['Glasshouse Signal', 'Puzzle', 'Prism Yard', '8ce169d0ac6b637d.png', 'Bend light through crystals to reconnect the signal.'],
  ['Risobloom Express', 'Racing', 'Two Lanes', '918e8e0513a97dfb.png', 'Race through the mountains on a winding sunset road.'],
  ['Vellum Beat Radio', 'Casual', 'Loud Paper', '02c01ab0a7fa726a.png', 'Find the beat and keep the rhythm going.'],
  ['Mossmail Sundays', 'Adventure', 'Small Fern', 'e26920dbb7c4563f.png', 'Explore a woodland village on your Sunday mail route.'],
].map(([name, category, maker, art, description]) => ({
  id: name.toLowerCase().replaceAll(' ', '-'), name, category, maker, description,
  keyArtUrl: '/assets/clean-studio/' + art,
}));

const brandLogo = '<img class="cs-brand-logo" src="/assets/brand/azcade-logo.webp" alt="" width="24" height="24" decoding="async">';

function nav(page) {
  const links = [['', 'Overview'], ['catalog', 'Catalog'], ['tools', 'Tools & APK'], ['guide', 'Guide'], ['reference', 'API & SDK'], ['admin', 'Admin']];
  const desktop = page === 'home'
    ? '<a href="#how-it-works">How it works</a>' + a('listing', 'Listing examples')
    : '';
  if (desktop) links.unshift(['#how-it-works', 'How it works'], ['dashboard', 'Sign in to Studio']);
  const items = links.map(([href, label]) => a(href, label, (href || 'home') === page ? 'cs-current' : '')).join('');
  return `<header class="cs-header"><a class="cs-brand" href="/">${img("b60b3ec4979d9868.png", "AZCADE", "cs-wordmark")}</a><nav class="cs-desktop-nav" aria-label="Public navigation">${desktop || items}</nav><details class="cs-mobile-nav"><summary>Menu</summary><nav aria-label="Mobile navigation">${items}</nav></details>${a('dashboard', 'Sign in to Studio', 'cs-primary')}</header>`;
}

function footer() {
  return `<footer class="cs-footer"><div class="cs-footer-grid"><div><a class="cs-brand" href="/">${brandLogo}AZCADE</a><p>Mobile game publishing & catalog platform for the Solana Seeker ecosystem.</p>${dot('Network: solana:devnet · Stage 1 Pilot', true)}</div><div><h3>PLATFORM</h3>${a('', 'Overview')}${a('catalog', 'Catalog preview (MOCK)')}${a('tools', 'Tools & APK specs')}${a('guide', 'Publishing guide')}</div><div><h3>PORTALS</h3>${a('dashboard', 'Builder Portal')}${a('admin', 'Admin Operations')}${a('guide?section=session', 'Account & session policy')}</div><div><h3>POLICY & SCOPE</h3>${a('guide?section=apk', 'Stage 1 APK Pilot rules')}${a('guide?section=rights', 'Owner consent & rights')}${a('guide?section=later', 'Stage 2 roadmap')}${a('guide?section=publication', 'Solana dApp Store separation')}</div></div><div class="cs-footer-bottom"><span>AZCADE · Sample games and catalog counts are MOCK until pilot activation.</span><span>No tradable project token · Paint is non-transferable (Stage 2)</span></div></footer>`;
}

function games(items, catalogView = false) {
  return `<div class="cs-games">${items.map(([name, category, version, art, icon]) => `<article class="cs-game">${img(art, `${name}, MOCK key art`, 'cs-game-art')}<div class="cs-game-meta">${img(icon, '', 'cs-game-icon')}<div><h3>${name}</h3><p>${category} · ${catalogView ? `v${version}` : 'Nova Pixel Studio'} · MOCK</p></div>${catalogView ? '<span class="cs-mono">Android APK</span>' : ''}</div></article>`).join('')}</div>`;
}

function liveGameCard(game, showLink = true) {
  const safeName = escapeHtml(game.name);
  const safeMaker = game.maker ? escapeHtml(game.maker) : 'Independent Studio';
  const safeCategory = escapeHtml(categoryLabel(game.category));
  const safeSlug = escapeHtml(game.id);
  const safeDesc = escapeHtml(game.description);
  const art = game.keyArtUrl
    ? `<img class="cs-game-art" src="${escapeHtml(game.keyArtUrl)}" alt="${safeName} key art" loading="lazy" decoding="async">`
    : '<div class="cs-game-art cs-game-art-empty" aria-hidden="true"></div>';
  const iconMarkup = game.iconUrl
    ? `<img class="cs-game-icon" src="${escapeHtml(game.iconUrl)}" alt="" loading="lazy" decoding="async">`
    : '<div class="cs-game-icon cs-game-icon-empty" aria-hidden="true"></div>';
  const detail = showLink && game.id ? a('listing/' + encodeURIComponent(game.id), 'View listing') : '';
  return `<article class="cs-game" data-game-slug="${safeSlug}">${art}<div class="cs-game-meta">${iconMarkup}<div><h3>${safeName}</h3><p>${safeCategory} · ${safeMaker}</p></div><span class="cs-mono">Android APK</span></div>${safeDesc ? `<p class="cs-game-desc">${safeDesc}</p>` : ''}${detail}</article>`;
}

function waitlistSection() {
  const qrSvg = renderQrSvg(PUBLIC_WAITLIST_URL, {
    label: `QR code for AZCADE waitlist: ${PUBLIC_WAITLIST_URL}`,
  });
  return `<section id="waitlist" class="cs-waitlist" aria-labelledby="waitlist-heading"><div class="cs-waitlist-copy"><p class="cs-eyebrow">SEEKER WAITLIST · EARLY ACCESS</p><h2 id="waitlist-heading">Join the AZCADE waitlist</h2><p>Scan the QR code on Solana Seeker or open the link below to follow the Stage 1 APK catalog pilot and upcoming game drops.</p><div class="cs-waitlist-url-row"><code class="cs-waitlist-url">${escapeHtml(PUBLIC_WAITLIST_URL)}</code><button type="button" class="cs-secondary" data-waitlist-copy="${escapeHtml(PUBLIC_WAITLIST_URL)}">Copy URL</button></div><div class="cs-actions"><a class="cs-primary" href="${escapeHtml(PUBLIC_WAITLIST_URL)}">Open waitlist link</a>${a('catalog', 'Browse catalog →', 'cs-secondary')}</div></div><div class="cs-waitlist-qr">${qrSvg}<p class="cs-mono">Scan with Seeker or phone camera</p></div></section>`;
}

function liveShelf(catalog) {
  if (catalog.status === 'loading') return '<p role="status">Loading published games...</p>';
  if (catalog.status === 'error') return `<p role="alert">${escapeHtml(catalog.message)}</p>
    <button type="button" class="cs-secondary" data-catalog-retry>Retry catalog</button>`;
  if (!catalog.games.length) return '<p>No published games yet.</p>';
  return `<div class="cs-games">${catalog.games.slice(0,3).map(game => liveGameCard(game)).join('')}</div>`;
}

function rail(items, title, preview = false) {
  const cards = items.filter(game => game.id).map(game => {
    const art = game.keyArtUrl ? `<img alt="" loading="lazy" src="${escapeHtml(game.keyArtUrl)}">` : '';
    return a('listing/' + encodeURIComponent(game.id),
      `${art}<span>${escapeHtml(categoryLabel(game.category))}</span>
       <strong>${escapeHtml(game.name)}</strong>
       <small>by ${escapeHtml(game.maker || 'Independent Studio')}</small>`, 'cs-cover');
  });
  if (!cards.length) return '';
  return `<section class="cs-shelf">
    <div class="cs-section-heading"><h2>${a('listing', title + ' ›')}</h2>
      <div class="cs-actions"${cards.length === 1 ? ' hidden' : ''}>
        <button type="button" data-scroll-games="-1" aria-label="Previous games">‹</button>
        <button type="button" data-scroll-games="1" aria-label="Next games">›</button>
      </div>
    </div>
    ${preview ? '<p>How approved games look in Azcade Lobby. Use them to pick key art that still reads at card size. · MOCK</p>' : ''}
    <div class="cs-track" role="region" aria-label="${title}" tabindex="0">${cards.join('')}</div>
  </section>`;
}

function detail(game, preview) {
  const title = escapeHtml(game.name);
  return `<article>
    <h1>${title}</h1><p>by ${escapeHtml(game.maker || 'Independent Studio')}${preview ? ' · MOCK' : ''}</p>
    <div class="cs-detail">
      <div class="cs-gallery">
        ${game.keyArtUrl ? `<div class="cs-frame"><img src="${escapeHtml(game.keyArtUrl)}" alt="${title} key art"></div>` : ''}
        ${preview && game.keyArtUrl ? `<div class="cs-thumbs" aria-label="Artwork views">
          ${["center", "left", "right", "top", "bottom", "full"].map((view, i) =>
            `<button type="button" aria-label="Show artwork view ${i+1}" data-crop="${view}" aria-pressed="${i===0}"><img src="${escapeHtml(game.keyArtUrl)}" alt=""></button>`).join('')}
        </div>` : ''}
        <h2>About this game</h2><p>${escapeHtml(game.description || 'No description available.')}</p>
      </div>
      <aside><h2>In Azcade Lobby</h2>
        <p>Find and play on Seeker. No web download.</p>
        ${table([['Platform','Android · Seeker'],['Genre',escapeHtml(categoryLabel(game.category))]])}
        ${a('new','Publish a game like this','cs-primary')}
      </aside>
    </div>
  </article>`;
}

function listing(_, { liveCatalog, slug }) {
  const records = liveCatalog ? liveCatalog.games || [] : examples;
  const game = slug && records.find(item => item.id === slug);
  const content = liveCatalog && ['loading', 'error'].includes(liveCatalog.status)
    ? liveShelf(liveCatalog)
    : game ? detail(game, !liveCatalog) + rail(records.filter(item => item.id !== slug), 'Similar games')
      : '<h1>Listing not found</h1><p>This game is unavailable.</p>';
  return `<main id="main" tabindex="-1" class="cs-content cs-listing">
    ${a('listing', 'Listing examples')}${content}</main>`;
}

function showcase(live) {
  const slides = live ? (live.games || []).slice(0, 5) : examples.slice(0, 5);
  if (!slides.length) return `<aside class="cs-hero-preview">${img('7f59b32c5952bb9b.png','Android APK export','cs-build-art')}</aside>`;
  return `<aside class="cs-hero-preview" aria-label="Featured games">
    ${slides.map((game, index) => `
      <figure data-slide="${index}"${index ? ' hidden' : ''}>
        ${game.keyArtUrl ? `<img class="cs-game-art" alt="" src="${escapeHtml(game.keyArtUrl)}">` : ''}
        <figcaption>
          <small>${live ? 'IN AZCADE LOBBY' : 'LISTING EXAMPLE · MOCK'} · ${index + 1}/${slides.length}</small>
          <strong>${escapeHtml(game.name)}</strong>
          <span>by ${escapeHtml(game.maker || 'Independent Studio')}</span>
          ${game.id ? a('listing/' + encodeURIComponent(game.id), 'View listing →') : ''}
        </figcaption>
      </figure>`).join('')}
    ${slides.length < 2 ? '' : `<div class="cs-pager">${slides.map((game,index) => `
      <button type="button" data-slide-to="${index}" aria-label="Show ${escapeHtml(game.name)}" aria-pressed="${index === 0}"></button>`).join('')}</div>`}
  </aside>`;
}

function home(_, { liveCatalog }) {
  return `<main id="main" tabindex="-1" class="cs-content cs-home">
    <section class="cs-hero" aria-label="Publish your mobile game on AZCADE for Seeker">
      <div>

        <h1><span class="cs-desktop-copy">Publish your game.<br>On Seeker.</span><span class="cs-mobile-copy">Publish your game.<br>On Seeker.</span></h1>
        <p class="cs-lead">Seeker is Solana Mobile's Android phone. AZCADE reviews and hosts your game so players can find it in Azcade Lobby.</p>
        <ul class="cs-benefits"><li>Free to publish</li><li>No SDK</li><li>No Web3 experience</li><li>No wallet required</li></ul>
        <div class="cs-actions">${a('new', 'Create game', 'cs-primary')}
          <a class="cs-secondary" href="#studio-tour">Explore Studio</a>
        </div>
      </div>
      ${showcase(liveCatalog)}
    </section>
    <section id="how-it-works" class="cs-road">
      <div><h2>From APK to Lobby</h2>
        <ol><li><strong>Upload</strong>Upload a signed APK.</li>
          <li><strong>Check</strong>We check the build and play your game.</li>
          <li><strong>Publish</strong>Approved releases appear in Azcade Lobby.</li></ol>
      </div>
      <div class="cs-road-art">
        ${[['f9c20a725dc2a50a.svg','Signed APK'],['de74caa81b8e04e0.svg','Human review'],['a7171b17415dffbd.svg','Live in Lobby']].map(([image,label]) =>
          `<figure>${img(image)}<figcaption>${label}</figcaption></figure>`).join('')}
      </div>
    </section>
    ${liveCatalog && (!liveCatalog.games?.length || liveCatalog.status !== 'ready')
      ? liveShelf(liveCatalog) : rail(liveCatalog ? liveCatalog.games : examples, 'Listing examples', !liveCatalog)}
    <section class="cs-story">
      ${img('7f59b32c5952bb9b.png','A game build and signed Android APK')}
      <div class="cs-pipeline">
        <article><small>01 · BUILD</small><h3>Bring your Unity or Godot build</h3><p>Export a signed Android APK. No Web3 code or SDK needed to submit.</p></article>
        <article><small>02 · REVIEW</small><h3>Checked by a person</h3><p>A reviewer checks the game and its store listing. Follow any requested changes in Studio.</p></article>
        <article><small>03 · PUBLISH</small><h3>Join the Lobby</h3><p>Published releases appear in the Seeker catalog.</p>${a('new','Start publishing','cs-primary')}</article>
      </div>
    </section>
    <section class="cs-tour" id="studio-tour">
      <div><small>BUILDER STUDIO</small><h2>Inside Studio</h2>
        <button type="button" data-tour="0" aria-pressed="true"><strong>Dashboard</strong>Track releases and see what needs your attention.</button>
        <button type="button" data-tour="1" aria-pressed="false"><strong>Game Editor</strong>Prepare your listing and check the player preview before submitting.</button>
      </div>
      <figure>${img('8e3c75b83e776bf4.png','Dashboard design preview')}</figure>
      <figure hidden>${img('6f089869d4be59a5.png','Game Editor design preview')}</figure>
    </section>
    <section class="cs-info">
      <article><h2>Pricing</h2><p>$0 upfront listing fee. 0% platform fee for Season 0 Founding Developers.</p>
        <div><strong>15% Standard</strong><p>85% Dev / 15% AZCADE. Self-serve listing and hosting.</p></div>
        <div><strong>30% Full-Service</strong><p>70% Dev / 30% AZCADE. Adds localization, marketing and growth support.</p></div></article>
      <article><h2>Builder tools</h2><p>Optional integrations for publishing from your editor.</p>
        ${a('tools','APK requirements →')}${a('reference','API & SDK →')}${a('guide','Publishing guide →')}</article>
      <article><h2>Your game stays live</h2><p>Players keep the published build while you prepare a new draft.</p>
        <strong>Live today</strong><p>Changing a draft does not update the live release.</p></article>
      <article><h2>FAQ</h2><details><summary>When does my game go live?</summary><p>Review and catalog publication are separate. Follow release status in Studio.</p></details>
        <details><summary>Is paid checkout available?</summary><p>Not enabled during Season 0.</p></details>
        <details><summary>Is this the Solana dApp Store?</summary><p>Solana dApp Store approval is separate.</p></details></article>
    </section>
    <section class="cs-season"><div><small>SEASON 0</small><h2>Get your game in front of players</h2></div>
      <div><details><summary>What does the reviewer check?</summary><p>Gameplay, listing accuracy, media and the signed Android build.</p></details>
      <details><summary>How long does review take?</summary><p>Track progress in Studio. There is no guaranteed turnaround.</p></details>
      <details><summary>How will payouts work?</summary><p>Paid checkout is planned after Season 0. Confirmed receipts and payouts are separate.</p></details></div>
    </section>
    ${waitlistSection()}
    <section class="cs-end"><h2>Ready to publish on Seeker?</h2>${a('new','Start a draft →','cs-primary')}</section>
  </main>`;
}

function table(rows) {
  return `<dl class="cs-table">${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function liveCatalogView(section, liveCatalog) {
  const categoryId = normalizeCategoryId(section);
  const activeLabel = categoryId ? (CATEGORY_LABEL_BY_ID.get(categoryId) || '') : '';
  const searchText = typeof liveCatalog.text === 'string' ? liveCatalog.text.trim() : '';
  const filterHref = (label) => {
    const params = new URLSearchParams();
    if (label) params.set('section', label);
    if (searchText) params.set('text', searchText);
    const qs = params.toString();
    return `catalog${qs ? `?${qs}` : ''}`;
  };

  let body = '';
  if (liveCatalog.status === 'loading') {
    body = '<div class="cs-catalog-state" role="status" aria-live="polite"><p>Loading published games...</p></div>';
  } else if (liveCatalog.status === 'error') {
    body = `<div class="cs-catalog-state cs-catalog-error" role="alert"><h2>Could not load the live catalog</h2><p>${escapeHtml(liveCatalog.message || 'Try again in a moment.')}</p><button type="button" class="cs-primary" data-catalog-retry>Retry</button></div>`;
  } else if (!Array.isArray(liveCatalog.games) || liveCatalog.games.length === 0) {
    const emptyText = activeLabel || searchText
      ? 'No published games match this filter.'
      : 'No published games in the AZCADE catalog yet. Approved Stage 1 titles will appear here.';
    body = `<div class="cs-catalog-state" role="status"><h2>No published games found</h2><p>${emptyText}</p></div>`;
  } else {
    body = `<div class="cs-games">${liveCatalog.games.map(game => liveGameCard(game)).join('')}</div>`;
  }

  return `<main id="main" tabindex="-1" class="cs-content"><div class="cs-section-heading"><div><h1>AZCADE Seeker Catalog</h1><p>Live read-only catalog of published Android and Unity games for Solana Seeker. Install games from AZCADE Lobby on Seeker.</p></div>${a('dashboard', 'Prepare your game', 'cs-primary')}</div><div class="cs-catalog-toolbar"><nav class="cs-filter" aria-label="Published catalog categories">${['', ...CATALOG_FILTER_LABELS].map((label) => a(filterHref(label), label || 'All', activeLabel === label ? 'cs-current' : '')).join('')}</nav><form class="cs-catalog-search" data-catalog-search role="search"><label class="sr-only" for="catalog-search-input">Search published games</label><input id="catalog-search-input" name="text" type="search" value="${escapeHtml(searchText)}" placeholder="Search published games" /><button type="submit" class="cs-secondary">Search</button></form></div>${body}</main>`;
}

function catalog(section, options = {}) {
  if (options?.liveCatalog) return liveCatalogView(section, options.liveCatalog);
  if (options.shelf) return `<main id="main" tabindex="-1" class="cs-content cs-examples">
    ${a('', '← Back to the store')}
    <div class="cs-section-heading"><h1>Listing examples</h1>
    <button class="cs-secondary" type="button" aria-pressed="false" data-grid>View all games</button></div>
    ${rail(examples,'Game listings',true)}
    ${a('catalog', 'Browse catalog →')}
  </main>`;
  const category = CATALOG_FILTER_LABELS.includes(section) ? section : '';
  const selected = category ? publicGames.filter((g) => g[1] === category) : publicGames;
  return `<main id="main" tabindex="-1" class="cs-content"><div class="cs-section-heading"><div><h1>AZCADE Seeker Catalog</h1><p>Preview of Stage 1 Android/Unity games. All 6 titles are MOCK. Downloads are not enabled.</p></div>${a('dashboard', 'Prepare your game', 'cs-primary')}</div><nav class="cs-filter" aria-label="MOCK catalog categories">${['', ...CATALOG_FILTER_LABELS].map((c) => a(`catalog${c ? `?section=${c}` : ''}`, c || 'All (6)', category === c ? 'cs-current' : '')).join('')}</nav>${selected.length ? games(selected, true) : '<p role="status">No MOCK games in this category.</p>'}</main>`;
}

const guideSections = [
  ['session', '1. Sign in with Privy or Phantom (Live today)', 'Sign in with Privy or approve an offchain Phantom sign-in message on solana:devnet. No SOL, transaction or Seeker Genesis Token is required. Sessions last one hour, persist in this browser tab across reloads, and clear on Sign out, expiry, or 401.'],
  ['listing', '2. Create & edit your store draft (Live today)', 'Start with a game name, then add description, maker, category, store theme and approved artwork. Incomplete drafts can be saved. An empty approved-artwork registry stays empty.'],
  ['apk', '3. Upload signed Android APK (Stage 1 Pilot)', 'Pilot cap: 50 MiB. Upload is not enabled yet. Keep your signing key private. Package, hash, version and signing certificate must be verified from stored APK bytes.'],
  ['review', '4. Review & revisions (Stage 1 Pilot)', 'Submission is not enabled yet. Submitted revisions are immutable. Requested changes create a new revision, retaining the previous feedback.'],
  ['publication', '5. Catalog publication (Stage 1 Pilot)', 'Review approval is separate from AZCADE publication and Solana dApp Store approval. A replacement must not hide the previous live build before successful publication.'],
  ['rights', 'Owner consent & rights', 'Publication requires verified ownership and applicable distribution consent. Catalog-first does not grant third-party dApp Store publishing rights.'],
  ['later', 'Stage 2 roadmap', 'Verified gameplay, non-transferable Paint, paid checkout and payouts are later integrations. They are not required to prepare a Stage 1 listing draft.'],
];

function guide() {
  return `<main id="main" tabindex="-1" class="cs-content cs-guide"><nav aria-label="Guide contents"><h3>GUIDE</h3><a href="/guide">Pilot overview</a>${guideSections.map(([id, title]) => a(`guide?section=${id}`, title)).join('')}</nav><article><h1>Publishing Guide</h1><p class="cs-lead">One clean guide for the Stage 1 Android/Unity catalog pilot. Paint, payments and Solana dApp Store approval are not required here.</p>${guideSections.map(([id, title, body]) => `<section id="guide-${id}"><h2>${title}</h2><p>${body}</p></section>`).join('')}<div class="cs-actions">${a('dashboard', 'Open Builder Login', 'cs-primary')}${a('', '← Back to Overview')}</div></article></main>`;
}

function tools() {
  return `<main id="main" tabindex="-1" class="cs-content"><h1>Android APK Specs & Builder Toolkit</h1><p class="cs-lead">Technical requirements for the Stage 1 Android/Unity APK pilot, plus upcoming Stage 2 developer tools.</p><section><p class="cs-eyebrow">STAGE 1 · ANDROID / UNITY APK REQUIREMENTS</p>${table([['Package format', 'Signed Android APK (.apk only). Web games are outside the pilot.'], ['Pilot file size cap', 'Up to 50 MiB (52,428,800 bytes). Provider capacity and upload activation remain prerequisites.'], ['Signing & key custody', 'Sign locally with your studio keystore. Never upload private signing keys to AZCADE.'], ['Update continuity', 'Keep package name and signing certificate SHA-256, with a strictly higher versionCode.'], ['Server verification', 'Validate stored bytes, manifest, SHA-256 and signing certificate without executing the game.']])}</section><div class="cs-tool-grid">${[['Unity C# SDK', 'Start verified rounds and unlock achievements. Not required for the Stage 1 catalog pilot.'], ['AZCADE Agent Skill', 'SDK integration and submission assistance. Package and install instructions are [TBD].'], ['AZCADE MCP Server', 'Agent tooling for sandbox rounds and metadata preparation. Endpoint is [TBD].']].map(([title, body]) => `<article><h2>${title}</h2><span class="cs-status">${img('0b27a9bd374e820b.svg')} Stage 2 · [TBD]</span><p>${body}</p>${a('reference', 'Read API & SDK reference →')}</article>`).join('')}</div></main>`;
}

const referenceMethods = [
  ['setup', 'Infrastructure setup'], ['start', 'StartRoundAsync'], ['submit', 'SubmitRoundResultAsync'], ['result', 'GetRoundResultAsync'], ['achievements', 'Achievements & events'], ['agent', 'Agent & MCP infrastructure'], ['errors', 'Error & retry codes'],
];

function reference(section) {
  const choice = referenceMethods.some(([id]) => id === section) ? section : 'submit';
  const intro = {
    setup: ['Infrastructure setup', 'SDK installation, game keys and verifier configuration remain Stage 2 dependencies. No public install command is available.'],
    start: ['StartRoundAsync', 'POST /v1/sdk/sessions creates a round session for an approved game and verified player. The SDK retains the nonce privately.'],
    result: ['GetRoundResultAsync', 'GET /v1/sdk/sessions/:id/result reads the bound player result. Polling never mints. Pending responses do not increase the displayed balance.'],
    achievements: ['Achievements & events', 'Achievement evidence and reward configuration require their own verified game policy. Daily Paint allowance covers both rounds and achievements.'],
    agent: ['Agent & MCP infrastructure', 'Package, command and endpoint details are [TBD]. No install or connection command is offered.'],
    errors: ['Error & retry codes', 'SESSION_REJECTED rejects an invalid claim. Pending results use GET-only polling with backoff. A retry must not create a second award.'],
  }[choice];
  const html = `<main id="main" tabindex="-1" class="cs-reference"><nav class="cs-reference-tree" aria-label="API reference contents"><strong>Unity C# SDK · [TBD]</strong><p class="cs-eyebrow">STAGE 2 REFERENCE</p>${referenceMethods.map(([id, label]) => a(`reference?section=${id}`, label, id === choice ? 'cs-current' : '')).join('')}</nav><article class="cs-reference-spec"><p class="cs-eyebrow">API & SDK Reference / Rounds & Paint</p><h1>${intro ? intro[0] : 'SubmitRoundResultAsync'}</h1><code>POST /v1/sdk/sessions/:id/result</code><p>${intro ? intro[1] : 'Submit verified round evidence for an open session. The server verifies game rules before confirming non-transferable Paint up to the daily cap.'}</p><p>Stage 2 contract · Not enabled. Requires a verified player session and X-Game-Key. Game evidence schema: [TBD].</p><h2>Request body parameters</h2>${table([['nonce · string · required', 'Server nonce retained by the SDK. One-hour expiry, bound to the original round session.'], ['outcome · required', 'win, loss or complete. Claims must match game verification rules.'], ['score · number · required', 'Finite score checked against per-game bounds.'], ['durationMs · integer · required', 'Non-negative duration checked against server elapsed time.'], ['evidence · object · required', 'Independently verifiable evidence. Schema [TBD] per game.']])}<h2>HTTP responses & recovery</h2>${table([['200 OK', 'Confirmed onchain, returns grant and transaction signature.'], ['202 Accepted', 'Pending. Poll GET with backoff; never add unconfirmed Paint.'], ['422 Unprocessable', 'SESSION_REJECTED: invalid evidence, expired nonce or conflicting replay.'], ['429 Too Many', 'PAINT_CAP_REACHED or RATE_LIMITED. Honor Retry-After.']])}</article><aside class="cs-reference-code"><section><div class="cs-section-heading"><strong>Unity C#</strong><button disabled title="SDK method signatures are not released">Copy unavailable</button></div><p>Stage 2 · Illustrative pseudocode, shared round-result example, not a released SDK</p><pre><code>// SDK method signatures: [TBD]
// Start a verified game session.
// Retain its nonce inside the SDK.
// Submit approved evidence once.
// Poll the same result while pending.</code></pre></section><section><h2>Response · 202 Pending (MOCK)</h2><pre><code>{
  "status": "pending",
  "sessionId": "MOCK_SESSION"
}</code></pre><p>No confirmed balance is included while pending.</p></section><section><h2>DEVNET · STAGE 2</h2><p>Token-2022 NonTransferable Paint. SDK execution and game-key configuration are not enabled.</p>${a('tools', 'Read SDK readiness →', 'cs-secondary')}</section></aside></main>`;
  if (!intro) return html;
  return html.replace(/<article class="cs-reference-spec">[\s\S]*?<\/article>/, `<article class="cs-reference-spec"><p class="cs-eyebrow">API & SDK Reference / Stage 2</p><h1>${intro[0]}</h1><p>${intro[1]}</p><p>This reference does not install an SDK, issue a game key or make an API request. Executable integration examples remain [TBD].</p>${a('reference?section=submit', 'Read round result request and recovery →', 'cs-secondary')}</article>`);
}

export function renderPublic(page, section = '', options = {}) {
  const renderers = { home, listing, catalog, guide, tools, reference };
  if (!Object.hasOwn(renderers, page)) throw Error('Unknown public page');
  return `<div class="cs-public${page === 'home' ? ' cs-public-home' : ''}">${nav(page)}${renderers[page](section, options)}${page === 'reference' || page === 'guide' ? '' : footer()}</div>`;
}
