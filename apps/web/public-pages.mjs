const a = (path, label, kind = '') => `<a class="cs-link ${kind}" href="#/${path}"${kind.includes("cs-current") ? ' aria-current="page"' : ""}>${label}</a>`;
const img = (file, alt = '', cls = '') => `<img class="${cls}" src="assets/clean-studio/${file}" alt="${alt}" loading="lazy">`;
const dot = (label, live = false) => `<span class="cs-status">${img(live ? '7f93892a4ec36d2b.svg' : 'bd9f41204ca519e2.svg')} ${label}</span>`;
export const publicRoutes = new Set(['home','catalog','guide','tools','reference']);
export function publicRoute(hash) {
  const [path, query] = hash.replace(/^#\/?/, '').split('?');
  if (path === '') return {page:'home'};
  if (path === 'quickstart') return {page:'guide'};
  return publicRoutes.has(path) ? {page:path, section:new URLSearchParams(query).get('section') || ''} : null;
}
export const publicGames = [
  ['Comet Courier','Action','1.2.0','c43b0ca823c51c68.png','74e94e4ee4f2cf79.png'],
  ['Block Bloom','Puzzle','1.0.2','a6a5faea9eca1811.png','3e7d9e400ea76d01.png'],
  ['Orbit Hop','Arcade','1.3.0','7e34a1cba619ef64.png','5502b1f39635e81d.png'],
  ['Ember Run','Adventure','1.0.0','fe12500a401d3fee.png','f5ae951496b02c61.png'],
  ['Tide Tiles','Casual','1.0.0','5bc9c958002daba8.png','3ab54212212bde0c.png'],
  ['Rune Runner','Strategy','1.1.0','14d762fe5098e562.png','f5a1b6683fdb00a6.png'],
];
const brandLogo = '<img class="cs-brand-logo" src="assets/brand/azcade-logo.webp" alt="" width="24" height="24">';
function nav(page) {
  const links = [['','Overview'],['catalog','Catalog'],['tools','Tools & APK'],['guide','Guide'],['reference','API & SDK'],['admin','Admin']];
  const items = links.map(([href,label]) => a(href,label,(href || 'home') === page ? 'cs-current' : '')).join('');
  return `<header class="cs-header"><a class="cs-brand" href="#/">${brandLogo}AZCADE</a><nav class="cs-desktop-nav" aria-label="Public navigation">${items}</nav><details class="cs-mobile-nav"><summary>Menu</summary><nav aria-label="Mobile navigation">${items}</nav></details>${a('dashboard','Builder Login','cs-primary')}</header>`;
}
function footer() {
  return `<footer class="cs-footer"><div class="cs-footer-grid"><div><a class="cs-brand" href="#/">${brandLogo}AZCADE</a><p>Mobile game publishing & catalog platform for the Solana Seeker ecosystem.</p>${dot('Network: solana:devnet · Stage 1 Pilot',true)}</div><div><h3>PLATFORM</h3>${a('','Overview')}${a('catalog','Catalog preview (MOCK)')}${a('tools','Tools & APK specs')}${a('guide','Publishing guide')}</div><div><h3>PORTALS</h3>${a('dashboard','Builder Portal')}${a('admin','Admin Operations')}${a('guide?section=session','Account & session policy')}</div><div><h3>POLICY & SCOPE</h3>${a('guide?section=apk','Stage 1 APK Pilot rules')}${a('guide?section=rights','Owner consent & rights')}${a('guide?section=later','Stage 2 roadmap')}${a('guide?section=publication','Solana dApp Store separation')}</div></div><div class="cs-footer-bottom"><span>AZCADE · Sample games and catalog counts are MOCK until pilot activation.</span><span>No tradable project token · Paint is non-transferable (Stage 2)</span></div></footer>`;
}
function games(items, catalog = false) {
  return `<div class="cs-games">${items.map(([name,category,version,art,icon]) => `<article class="cs-game">${img(art,`${name}, MOCK key art`,'cs-game-art')}<div class="cs-game-meta">${img(icon,'','cs-game-icon')}<div><h3>${name}</h3><p>${category} · ${catalog ? `v${version}` : 'Nova Pixel Studio'} · MOCK</p></div>${catalog ? '<span class="cs-mono">Android APK</span>' : ''}</div></article>`).join('')}</div>`;
}
const pipeline = [
  ['Draft store listing','Sign in with Phantom, name your game, fill listing metadata, and pick approved art when available.'],
  ['Upload signed APK','Pilot target: signed Android/Unity APK, up to 50 MiB. Upload is not enabled yet.'],
  ['Immutable review','Pilot target: reviewers approve, request changes with notes, or reject a submitted revision.'],
  ['Catalog publication','Pilot target: Ops publishes approved revisions separately, preserving the existing live build.'],
];
function home() {
  return `<main id="main" tabindex="-1" class="cs-content cs-home"><section class="cs-hero"><div><p class="cs-eyebrow">SEEKER GAME PUBLISHING · STAGE 1 APK PILOT</p><h1><span class="cs-desktop-copy">Bring your Android & Unity game to Seeker players.</span><span class="cs-mobile-copy">Publish your mobile game on AZCADE for Seeker.</span></h1><p class="cs-mobile-copy cs-mobile-intro">Draft listings live today. Signed APK upload and review are Stage 1 pilot features, not enabled yet.</p><p class="cs-lead cs-desktop-copy">One clean studio portal to draft store listings, validate signed Android APKs, track immutable reviews, and publish to the AZCADE catalog. No Paint, payment, or onchain integration required to start.</p><div class="cs-actions">${a('dashboard','Open Builder Portal','cs-primary')}${a('catalog','Browse catalog preview','cs-secondary')}${a('guide','Publishing guide →')}</div></div><aside class="cs-hero-preview">${img(publicGames[0][3],'Comet Courier, MOCK preview','cs-game-art')}<div class="cs-game-meta">${img(publicGames[0][4],'','cs-game-icon')}<div><h3>Comet Courier</h3><p>Action · Android APK · MOCK preview</p></div><span class="cs-mono">Seeker</span></div></aside></section><section><div class="cs-section-heading"><div><h2>What players see in AZCADE Lobby</h2><p>Your store listing, approved key art, and theme power your Seeker store page. Sample games below are MOCK.</p></div>${a('catalog','View full catalog preview →','cs-secondary')}</div>${games(publicGames.slice(0,3))}</section><section><h2>From build to Seeker catalog</h2><p>AZCADE review approval, AZCADE catalog publication, and Solana dApp Store approval are three separate steps.</p><div class="cs-pipeline">${pipeline.map(([title,body],i) => `<article><span class="cs-mono">0${i+1}</span><h3>${title}</h3>${dot(i ? 'Stage 1 Pilot · Not enabled' : 'Live today',!i)}<p>${body}</p></article>`).join('')}</div></section><section class="cs-rules"><div><p class="cs-eyebrow">BUILT FOR INDIE & UNITY TEAMS</p><h2>Transparent rules, zero hidden requirements.</h2><p>Stage 1 focuses on Android/Unity APKs in the AZCADE catalog. Stage 2 adds verified gameplay rewards and revenue splits.</p>${a('tools','Inspect APK & SDK specs →','cs-secondary')}</div>${table([['Stage 1 · Catalog Pilot','Free Android/Unity APK intake, review and catalog listing. Upload and publication are not enabled yet.'],['Stage 2 · Verified Paint','Non-transferable Token-2022 Paint from verified play. Daily cap enforced onchain.'],['Stage 2 · Season Pass','Cosmetic only. 60% developer pool / 40% platform.'],['Stage 2 · Paid games & IAP','90% developer / 10% platform. Paid checkout is not enabled.']])}</section></main>`;
}
function table(rows) { return `<dl class="cs-table">${rows.map(([name,value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`; }
function catalog(section) {
  const category = ['GameFi','Action','Puzzle','Adventure','Casual','Strategy','Racing','Retro'].includes(section) ? section : '';
  const selected = category ? publicGames.filter(g => g[1] === category) : publicGames;
  return `<main id="main" tabindex="-1" class="cs-content"><div class="cs-section-heading"><div><h1>AZCADE Seeker Catalog</h1><p>Preview of Stage 1 Android/Unity games. All 6 titles are MOCK. Downloads are not enabled.</p></div>${a('dashboard','Prepare your game','cs-primary')}</div><nav class="cs-filter" aria-label="MOCK catalog categories">${['','GameFi','Action','Puzzle','Adventure','Casual','Strategy','Racing','Retro'].map(c => a(`catalog${c ? '?section='+c : ''}`,c || 'All (6)',category === c ? 'cs-current' : '')).join('')}</nav>${selected.length ? games(selected,true) : '<p role="status">No MOCK games in this category.</p>'}</main>`;
}
const guideSections = [
  ['session','1. Sign in with Phantom (Live today)','Approve an offchain sign-in message on solana:devnet. No SOL, transaction or Seeker Genesis Token is required. Sessions stay in browser memory for one hour. Reloading requires a fresh Login.'],
  ['listing','2. Create & edit your store draft (Live today)','Start with a game name, then add description, maker, category, store theme and approved artwork. Incomplete drafts can be saved. An empty approved-artwork registry stays empty.'],
  ['apk','3. Upload signed Android APK (Stage 1 Pilot)','Pilot cap: 50 MiB. Upload is not enabled yet. Keep your signing key private. Package, hash, version and signing certificate must be verified from stored APK bytes.'],
  ['review','4. Review & revisions (Stage 1 Pilot)','Submission is not enabled yet. Submitted revisions are immutable. Requested changes create a new revision, retaining the previous feedback.'],
  ['publication','5. Catalog publication (Stage 1 Pilot)','Review approval is separate from AZCADE publication and Solana dApp Store approval. A replacement must not hide the previous live build before successful publication.'],
  ['rights','Owner consent & rights','Publication requires verified ownership and applicable distribution consent. Catalog-first does not grant third-party dApp Store publishing rights.'],
  ['later','Stage 2 roadmap','Verified gameplay, non-transferable Paint, paid checkout and payouts are later integrations. They are not required to prepare a Stage 1 listing draft.'],
];
function guide() {
  return `<main id="main" tabindex="-1" class="cs-content cs-guide"><nav aria-label="Guide contents"><h3>GUIDE</h3><a href="#/guide">Pilot overview</a>${guideSections.map(([id,title]) => a('guide?section='+id,title)).join('')}</nav><article><h1>Publishing Guide</h1><p class="cs-lead">One clean guide for the Stage 1 Android/Unity catalog pilot. Paint, payments and Solana dApp Store approval are not required here.</p>${guideSections.map(([id,title,body]) => `<section id="guide-${id}"><h2>${title}</h2><p>${body}</p></section>`).join('')}<div class="cs-actions">${a('dashboard','Open Builder Login','cs-primary')}${a('','← Back to Overview')}</div></article></main>`;
}
function tools() {
  return `<main id="main" tabindex="-1" class="cs-content"><h1>Android APK Specs & Builder Toolkit</h1><p class="cs-lead">Technical requirements for the Stage 1 Android/Unity APK pilot, plus upcoming Stage 2 developer tools.</p><section><p class="cs-eyebrow">STAGE 1 · ANDROID / UNITY APK REQUIREMENTS</p>${table([['Package format','Signed Android APK (.apk only). Web games are outside the pilot.'],['Pilot file size cap','Up to 50 MiB (52,428,800 bytes). Provider capacity and upload activation remain prerequisites.'],['Signing & key custody','Sign locally with your studio keystore. Never upload private signing keys to AZCADE.'],['Update continuity','Keep package name and signing certificate SHA-256, with a strictly higher versionCode.'],['Server verification','Validate stored bytes, manifest, SHA-256 and signing certificate without executing the game.']])}</section><div class="cs-tool-grid">${[['Unity C# SDK','Start verified rounds and unlock achievements. Not required for the Stage 1 catalog pilot.'],['AZCADE Agent Skill','SDK integration and submission assistance. Package and install instructions are [TBD].'],['AZCADE MCP Server','Agent tooling for sandbox rounds and metadata preparation. Endpoint is [TBD].']].map(([title,body]) => `<article><h2>${title}</h2><span class="cs-status">${img('0b27a9bd374e820b.svg')} Stage 2 · [TBD]</span><p>${body}</p>${a('reference','Read API & SDK reference →')}</article>`).join('')}</div></main>`;
}
const referenceMethods = [
  ['setup','Infrastructure setup'],['start','StartRoundAsync'],['submit','SubmitRoundResultAsync'],['result','GetRoundResultAsync'],['achievements','Achievements & events'],['agent','Agent & MCP infrastructure'],['errors','Error & retry codes'],
];
function reference(section) {
  const choice = referenceMethods.some(([id]) => id === section) ? section : 'submit';
  const intro = {setup:['Infrastructure setup','SDK installation, game keys and verifier configuration remain Stage 2 dependencies. No public install command is available.'],start:['StartRoundAsync','POST /v1/sdk/sessions creates a round session for an approved game and verified player. The SDK retains the nonce privately.'],result:['GetRoundResultAsync','GET /v1/sdk/sessions/:id/result reads the bound player result. Polling never mints. Pending responses do not increase the displayed balance.'],achievements:['Achievements & events','Achievement evidence and reward configuration require their own verified game policy. Daily Paint allowance covers both rounds and achievements.'],agent:['Agent & MCP infrastructure','Package, command and endpoint details are [TBD]. No install or connection command is offered.'],errors:['Error & retry codes','SESSION_REJECTED rejects an invalid claim. Pending results use GET-only polling with backoff. A retry must not create a second award.']}[choice];
  const html = `<main id="main" tabindex="-1" class="cs-reference"><nav class="cs-reference-tree" aria-label="API reference contents"><strong>Unity C# SDK · [TBD]</strong><p class="cs-eyebrow">STAGE 2 REFERENCE</p>${referenceMethods.map(([id,label]) => a('reference?section='+id,label,id === choice ? 'cs-current' : '')).join('')}</nav><article class="cs-reference-spec"><p class="cs-eyebrow">API & SDK Reference / Rounds & Paint</p><h1>${intro ? intro[0] : 'SubmitRoundResultAsync'}</h1><code>POST /v1/sdk/sessions/:id/result</code><p>${intro ? intro[1] : 'Submit verified round evidence for an open session. The server verifies game rules before confirming non-transferable Paint up to the daily cap.'}</p><p>Stage 2 contract · Not enabled. Requires a verified player session and X-Game-Key. Game evidence schema: [TBD].</p><h2>Request body parameters</h2>${table([['nonce · string · required','Server nonce retained by the SDK. One-hour expiry, bound to the original round session.'],['outcome · required','win, loss or complete. Claims must match game verification rules.'],['score · number · required','Finite score checked against per-game bounds.'],['durationMs · integer · required','Non-negative duration checked against server elapsed time.'],['evidence · object · required','Independently verifiable evidence. Schema [TBD] per game.']])}<h2>HTTP responses & recovery</h2>${table([['200 OK','Confirmed onchain, returns grant and transaction signature.'],['202 Accepted','Pending. Poll GET with backoff; never add unconfirmed Paint.'],['422 Unprocessable','SESSION_REJECTED: invalid evidence, expired nonce or conflicting replay.'],['429 Too Many','PAINT_CAP_REACHED or RATE_LIMITED. Honor Retry-After.']])}</article><aside class="cs-reference-code"><section><div class="cs-section-heading"><strong>Unity C#</strong><button disabled title="SDK method signatures are not released">Copy unavailable</button></div><p>Stage 2 · Illustrative pseudocode, shared round-result example, not a released SDK</p><pre><code>// SDK method signatures: [TBD]
// Start a verified game session.
// Retain its nonce inside the SDK.
// Submit approved evidence once.
// Poll the same result while pending.</code></pre></section><section><h2>Response · 202 Pending (MOCK)</h2><pre><code>{
  "status": "pending",
  "sessionId": "MOCK_SESSION"
}</code></pre><p>No confirmed balance is included while pending.</p></section><section><h2>DEVNET · STAGE 2</h2><p>Token-2022 NonTransferable Paint. SDK execution and game-key configuration are not enabled.</p>${a('tools','Read SDK readiness →','cs-secondary')}</section></aside></main>`;
  if (!intro) return html;
  return html.replace(/<article class="cs-reference-spec">[\s\S]*?<\/article>/, `<article class="cs-reference-spec"><p class="cs-eyebrow">API & SDK Reference / Stage 2</p><h1>${intro[0]}</h1><p>${intro[1]}</p><p>This reference does not install an SDK, issue a game key or make an API request. Executable integration examples remain [TBD].</p>${a('reference?section=submit','Read round result request and recovery →','cs-secondary')}</article>`);
}
export function renderPublic(page, section = '') {
  const renderers = {home, catalog, guide, tools, reference};
  if (!Object.hasOwn(renderers,page)) throw Error('Unknown public page');
  return `<div class="cs-public${page === 'home' ? ' cs-public-home' : ''}">${nav(page)}${renderers[page](section)}${page === 'reference' || page === 'guide' ? '' : footer()}</div>`;
}
