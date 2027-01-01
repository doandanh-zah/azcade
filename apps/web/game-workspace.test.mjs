import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderGameWorkspace,
  renderCreateGame,
  draftMetadata,
  renderStorePreview,
  updateMetadataCounters,
  isValidSolanaWallet,
  derivePipelineStatus,
} from './game-workspace.mjs';
const validSha = 'a'.repeat(64);
const validCert = 'b'.repeat(64);
const validArtifact = {
  id: 'artifact-live',
  byteLength: 2048,
  sha256: validSha,
  packageName: 'com.azcade.test',
  versionName: '1.0.0',
  versionCode: 1,
  signingCertificateSha256: validCert,
  validationStatus: 'passed',
  failure: null,
};
const validDestination = (publishedRevisionId = 'live', artifactId = validArtifact.id) => ({
  kind: 'azcadeApk',
  artifactId,
  publishedRevisionId,
});
const metadata={name:'Synthetic game',description:'Synthetic description',maker:null,category:null,themeKey:null,icon:null,keyArt:null,screenshots:[]};
const revision={id:'revision',version:1,metadata,artifact:null,submittedAt:null,review:{state:'draft',feedback:[]}};
const render=(changes={},extra={})=>renderGameWorkspace({game:{id:'game',slug:'synthetic'},revision:{...revision,...changes},...extra});
test('untrusted content cannot introduce markup or attributes',()=>{
  const html=render({metadata:{...metadata,name:'"><script>alert(1)</script>',description:'</textarea><img onerror=alert(1)>'}},{section:'listing',message:'<script>bad</script>'});
  assert.doesNotMatch(html,/<script>|<img onerror/); assert.match(html,/&lt;\/textarea&gt;/);
});
test('metadata replacement normalizes text, preserves null choices and does not mutate artifact or art',()=>{
  const previous={...metadata,icon:{kind:'url',url:'https://example.invalid/icon'},screenshots:[{kind:'url',url:'https://example.invalid/screen'}]};
  const result=draftMetadata({name:'  Cafe\u0301 ',description:'  text  ',maker:' ',category:'',themeKey:''},previous);
  assert.deepEqual(Object.keys(result),['name','description','maker','category','themeKey','icon','keyArt','screenshots']);
  assert.equal(result.name,'Café'); assert.equal(result.maker,null); assert.equal(result.category,null);
  assert.equal(result.icon,previous.icon); assert.notEqual(result.screenshots,previous.screenshots); assert.equal(previous.name,'Synthetic game');
});
test('immutable snapshot exposes readonly fields and no Save or enabled artwork mutation',()=>{
  for(const state of ['inReview','approved','rejected','changesRequested']) {
    const html=render({submittedAt:'2026-01-01',review:{state,feedback:[]}},{section:'listing'});
    assert.match(html,/name="name"[^>]* readonly/); assert.doesNotMatch(html,/Save draft/); assert.match(html,/data-workspace-action="artwork" disabled/);
  }
});
test('incomplete owner registry stays empty and cannot invent publication or upload',()=>{
  assert.match(render({}, {section:'listing'}),/No approved assets yet/);
  assert.match(render({}, {section:'builds'}),/data-workspace-action="upload" disabled/);
  assert.match(render({}, {section:'review'}),/data-workspace-action="submit" disabled/);
  assert.doesNotMatch(render(),/MOCK|Revision 1 • Validated/);
});
test('early failed null size remains unavailable and security uses fixed copy',()=>{
  const html=render({artifact:{byteLength:null,validationStatus:'failed',failure:{code:'security',message:'unsafe internal log'}}},{section:'builds'});
  assert.match(html,/>Bytes<\/dt><dd>\[TBD\]/); assert.match(html,/APK security validation failed\./); assert.doesNotMatch(html,/unsafe internal log/);
});
test('create name bounds use normalized codepoints and field remains name-only',()=>{
  assert.match(renderCreateGame(),/type="submit" disabled/);
  assert.doesNotMatch(renderCreateGame({name:'Café'}),/type="submit" disabled/);
  assert.match(renderCreateGame({name:'a'.repeat(81)}),/type="submit" disabled/);
  assert.deepEqual([...renderCreateGame().matchAll(/name="([^"]+)"/g)].map(x=>x[1]),['name']);
});

test('revision concurrency version is not displayed as a release ordinal',()=>{
 const html=render({version:47},{game:{id:'game',publishedRevisionId:'published-id'},publishedRevision:{...revision,gameId:'game',id:'published-id',version:91,artifact:validArtifact,publication:{state:'live',revisionId:'published-id',destination:validDestination('published-id'),failure:null}}});
 assert.match(html,/Revision revision/);assert.match(html,/Revision published-id/);
 assert.doesNotMatch(html,/Revision 47|Revision 91/);
});

test('all 8 navigation sections and target sub-views render without raw ETag or idempotency jargon',()=>{
 for(const section of ['overview','listing','artwork','pricing','builds','builds-upload','builds-security','sdk','review','preflight','publication','settings']){
  const html=render({},{section});
  assert.match(html,/class="gw-shell/);
  assert.doesNotMatch(html,/If-Match|Idempotency-Key|ETag|422.*quarantine/i);
 }
});

test('pricing view shows $0 upfront, 15% Standard, 30% Full-Service, 0% Founding Dev promo, Solana wallet validation, and never adds a 9th metadata field',()=>{
 const html=render({},{section:'pricing'});
 assert.match(html,/\$0 upfront listing fee/);
 assert.match(html,/15% Standard/);
 assert.match(html,/85% Dev \/ 15% AZCADE/);
 assert.match(html,/30% Full-Service Publishing/);
 assert.match(html,/70% Dev \/ 30% AZCADE/);
 assert.match(html,/0% platform fee for Season 0 Founding Developers/);
 assert.doesNotMatch(html,/[\u2013\u2014]/);

 assert.equal(isValidSolanaWallet('7Gm4PayoutKey1111111111111111111111111111111'),true);
 assert.equal(isValidSolanaWallet('11111111111111111111111111111111'),true);
 assert.equal(isValidSolanaWallet('0OIlInvalidBase58Chars11111111111111111111'),false);
 assert.equal(isValidSolanaWallet('short'),false);

 const validHtml=render({},{section:'pricing',pricing:{tier:'fullService',payoutWallet:'7Gm4PayoutKey1111111111111111111111111111111',savedLocally:true}});
 assert.match(validHtml,/value="fullService" checked/);
 assert.match(validHtml,/Valid Base58 Solana address/);
 assert.match(validHtml,/Saved locally in this browser tab/);
 assert.doesNotMatch(validHtml,/data-workspace-action="save-pricing" disabled/);

 const invalidHtml=render({},{section:'pricing',pricing:{tier:'standard',payoutWallet:'bad-wallet-0OIl',savedLocally:false}});
 assert.match(invalidHtml,/Invalid Solana wallet address/);
 assert.match(invalidHtml,/data-workspace-action="save-pricing" disabled/);

 const patched=draftMetadata({...metadata,distributionTier:'fullService',payoutWallet:'7Gm4PayoutKey1111111111111111111111111111111'},metadata);
 assert.equal(Object.keys(patched).length,8);
 assert.equal('distributionTier' in patched,false);
 assert.equal('payoutWallet' in patched,false);
});

test('artifact status follows API contract: pending 202 and terminal 200 passed or failed',()=>{
 const pending=render({artifact:{byteLength:1024,validationStatus:'pending',packageName:null,versionName:null,sha256:null,signingCertificateSha256:null}},{section:'builds'});
 assert.match(pending,/HTTP 202/);
 const passed=render({artifact:validArtifact},{section:'builds'});
 assert.match(passed,/Validation passed \(HTTP 200\)/);
 assert.match(passed,/com\.azcade\.test/);
 const failed=render({artifact:{byteLength:2048,validationStatus:'failed',failure:{code:'bad',message:'internal stack'}}},{section:'builds'});
 assert.match(failed,/HTTP 200/);
 assert.doesNotMatch(failed,/422|Quarantined|internal stack/i);
});

test('in-review snapshot renders locked timeline and publication keeps live pointer separate',()=>{
 const locked=render({submittedAt:'2026-12-15T19:04:00Z',review:{state:'inReview',feedback:[]}},{section:'review'});
 assert.match(locked,/is in AZCADE review/);
 assert.match(locked,/Locked immutable snapshot/);
 const pub=render({review:{state:'draft',feedback:[]},publication:null},{section:'publication',game:{id:'game',publishedRevisionId:'live-rev-2'},publishedRevision:{...revision,gameId:'game',id:'live-rev-2',artifact:validArtifact,publication:{state:'live',revisionId:'live-rev-2',destination:validDestination('live-rev-2'),failure:null}}});
 assert.match(pub,/Currently live on AZCADE: Revision live-rev-2/);
 assert.match(pub,/Publication state: Not started/);
});

test('save lifecycle renders Unsaved, Saving and Saved indicators and recovery actions',()=>{
 assert.match(render({},{section:'listing',saveState:'saved'}),/>Saved</);
 assert.match(render({},{section:'listing',dirty:true,saveState:'unsaved'}),/>Unsaved</);
 assert.match(render({},{section:'listing',busy:true,saveState:'saving'}),/>Saving\.\.\.</);
 const conflictHtml=render({},{section:'listing',conflict:true});
 assert.match(conflictHtml,/Discard edits and reload/);
 assert.match(conflictHtml,/data-workspace-action="reload"/);
 const pendingHtml=render({},{section:'listing',pending:true,locked:true});
 assert.match(pendingHtml,/Retry same save/);
 assert.match(pendingHtml,/data-workspace-action="retry"/);
});

test("palette choices expose only authoritative known themes and readonly actions stay disabled", () => {
  const options = {
    categories: [],
    themeKeys: ["cometCourier", "blockBloom", "untrusted-theme"],
    assets: [],
  };
  const html = render(
    { metadata: { ...metadata, themeKey: "blockBloom" } },
    { section: "listing", options },
  );
  assert.match(html, /data-theme-choice="blockBloom" aria-pressed="true"/);
  assert.match(html, /class="gw-palette" data-theme="cometCourier"/);
  assert.doesNotMatch(html, /data-theme-choice="untrusted-theme"/);
  assert.match(html, /<option value="untrusted-theme"/);
  const locked = render(
    { submittedAt: "2026-01-01", review: { state: "inReview", feedback: [] } },
    { section: "listing", options },
  );
  assert.match(
    locked,
    /data-theme-choice="blockBloom" aria-pressed="false" disabled/,
  );
});
test("store preview reflects each draft value, escapes input and never substitutes missing owner art", () => {
  const first = renderStorePreview({
    ...metadata,
    name: "First",
    themeKey: "cometCourier",
  });
  const second = renderStorePreview(
    {
      ...metadata,
      name: "<Second>",
      maker: "Maker",
      description: "New text",
      category: "puzzle",
      themeKey: "blockBloom",
    },
    [{ id: "puzzle", name: "Puzzle" }],
  );
  assert.match(first, /data-theme="cometCourier"/);
  assert.match(second, /data-theme="blockBloom"/);
  assert.match(second, /&lt;Second&gt;/);
  assert.match(second, /Puzzle · Maker/);
  assert.match(second, /Artwork preview/);
  assert.doesNotMatch(second, /<img/);
  const owner = renderStorePreview({
    ...metadata,
    keyArt: { kind: "url", url: "https://example.invalid/owned.png" },
  });
  assert.match(owner, /https:\/\/example.invalid\/owned.png/);
  assert.doesNotMatch(
    renderStorePreview({ ...metadata, themeKey: '"><script>' }),
    /<script>/,
  );
});

test('live metadata counters use normalized codepoints and update only hints, retaining fields and caret',()=>{
 const fields={name:{value:'MOCK Preview Live',selectionStart:7},maker:{value:'  Cafe\u0301  ',selectionStart:4},description:{value:'  A😀B  ',selectionStart:3}};
 const counters=Object.fromEntries(Object.keys(fields).map(name=>[name,{textContent:'stale'}]));
 const form={elements:fields,querySelector:selector=>counters[selector.match(/="([^"]+)"/)[1]]};
 updateMetadataCounters(form);
 assert.equal(counters.name.textContent,'17 / 80 characters · Required');
 assert.equal(counters.maker.textContent,'4 / 80 characters');
 assert.equal(counters.description.textContent,'3 / 4,000 characters · Required for review');
 assert.equal(form.elements,fields); assert.equal(fields.name.selectionStart,7);
 assert.equal(fields.description.value,'  A😀B  ');
 fields.name.value=''; updateMetadataCounters(form);
 assert.equal(counters.name.textContent,'0 / 80 characters · Required');
});

const liveRevision = {...revision, id:'live', gameId:'game', artifact:validArtifact, publication:{id:'live-attempt',state:'live',revisionId:'live',destination:validDestination('live'),failure:null}};
const liveGame = {id:'game',slug:'synthetic',publishedRevisionId:'live'};
test('only matching active pointer and publication can claim a protected live revision',()=>{
 for (const section of ['overview','builds','publication','preflight']) {
  for (const changed of [{publication:{state:'withdrawn',revisionId:'live',destination:validDestination('live')}},{publication:{state:'live',revisionId:'other',destination:validDestination('live')}},{gameId:'other'}]) {
   const html=render({}, {section,game:liveGame,publishedRevision:{...liveRevision,...changed}});
   assert.doesNotMatch(html,/Currently live on AZCADE: Revision live|Protected live build: Revision live|>Protected</);
  }
  const missingPointer=render({}, {section,publishedRevision:liveRevision});
  assert.doesNotMatch(missingPointer,/Currently live on AZCADE: Revision live|Protected live build: Revision live|>Protected</);
 }
});
test('pending and failed replacement keep verified old live separate from current attempt',()=>{
 for(const state of ['publishing','failed','withdrawn','live']) {
  const html=render({review:{state:'approved',feedback:[]},publication:{id:'replacement-attempt',state,revisionId:'revision'}},{section:'publication',game:liveGame,publishedRevision:liveRevision});
  assert.match(html,/Currently live on AZCADE: Revision live/);
  assert.match(html,new RegExp('Publication state: '+state));
  assert.match(html,/Attempt: replacement-attempt/);
  assert.doesNotMatch(html,/Currently live on AZCADE: Revision revision/);
 }
 const mismatch=render({review:{state:'approved',feedback:[]},publication:{id:'wrong',state:'live',revisionId:'other'}},{section:'publication'});
 assert.match(mismatch,/Unavailable, revision mismatch/);
 assert.doesNotMatch(mismatch,/\(Current\)/);
});
test('review readiness reflects validation and feedback stays escaped',()=>{
 assert.match(render({artifact:validArtifact}),/Review not submitted/);
 for(const artifact of [null,{validationStatus:'pending'},{validationStatus:'failed'}]) {
  const html=render({submittedAt:'2026-01-01',review:{state:'inReview',feedback:[]},artifact},{section:'review'});
  assert.match(html,/APK validation not confirmed/);
  assert.doesNotMatch(html,/>2\. APK validated</);
 }
 for(const state of ['rejected','changesRequested','approved']) {
  const html=render({submittedAt:'2026-01-01',review:{state,feedback:[{id:'feedback',message:'<script>private</script>'}]}},{section:'review'});
  assert.match(html,/&lt;script&gt;private&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>/);
 }
});

test('pending byte observation and unknown statuses never invent identity or messages',()=>{
 for(const validationStatus of ['pending','unexpected internal state']) {
  const html=render({artifact:{validationStatus,byteLength:null,packageName:null,sha256:null,failure:{message:'raw scanner log'}}},{section:'builds'});
  assert.match(html,/>Bytes<\/dt><dd>\[TBD\]/);
  assert.doesNotMatch(html,/raw scanner log|unexpected internal state/);
 }
 const historical=render({review:{state:'approved',feedback:[]},publication:{id:'old',state:'live',revisionId:'revision'}},{section:'publication'});
 assert.doesNotMatch(historical,/Live on AZCADE<[^]*?\(Current\)/);
});

test('mismatched destination kind, publishedRevisionId or artifactId blocks live and protected claims',()=>{
 const badDestinations = [
  null,
  {kind:'externalUrl',artifactId:validArtifact.id,publishedRevisionId:'live'},
  {kind:'azcadeApk',artifactId:validArtifact.id,publishedRevisionId:'other-rev'},
  {kind:'azcadeApk',artifactId:'wrong-artifact',publishedRevisionId:'live'},
  {kind:'azcadeApk',artifactId:'',publishedRevisionId:'live'},
 ];
 for (const destination of badDestinations) {
  const badPub = {id:'live-attempt',state:'live',revisionId:'live',destination,failure:null};
  for (const section of ['overview','builds','publication','preflight']) {
   const html = render({}, {
    section,
    game: liveGame,
    publishedRevision: {...liveRevision, publication: badPub},
   });
   assert.doesNotMatch(html, /Currently live on AZCADE: Revision live|Protected live build: Revision live|>Protected<|Live on AZCADE<[^]*?\(Current\)/);
   assert.match(html, /unverified|Unverified/);
  }
  const ownPub = render(
   {id:'live',gameId:'game',artifact:validArtifact,review:{state:'approved',feedback:[]},publication:badPub},
   {section:'publication',game:liveGame},
  );
  assert.match(ownPub, /Live catalog status unverified/);
  assert.match(ownPub, /Publication state: Unverified, destination or artifact mismatch/);
  assert.doesNotMatch(ownPub, /Currently live on AZCADE|Live on AZCADE<[^]*?\(Current\)/);
 }
});

test('passed artifact with incomplete or invalid identity cannot claim passed, validated or live',()=>{
 const invalidArtifacts = [
  {...validArtifact, id:''},
  {...validArtifact, byteLength:null},
  {...validArtifact, byteLength:0},
  {...validArtifact, byteLength:-5},
  {...validArtifact, byteLength:12.5},
  {...validArtifact, versionCode:0},
  {...validArtifact, versionCode:-1},
  {...validArtifact, sha256:'A'.repeat(64)},
  {...validArtifact, sha256:'abc123'},
  {...validArtifact, signingCertificateSha256:'B'.repeat(64)},
  {...validArtifact, signingCertificateSha256:'short'},
  {...validArtifact, packageName:'   '},
  {...validArtifact, versionName:''},
  {...validArtifact, failure:{code:'digest',message:'mismatch'}},
 ];
 for (const artifact of invalidArtifacts) {
  const buildsHtml = render({artifact}, {section:'builds'});
  assert.match(buildsHtml, /Validation status unverified/);
  assert.match(buildsHtml, /No verified build/);
  assert.doesNotMatch(buildsHtml, /Validation passed|gw-dot-success/);

  const overviewHtml = render({artifact}, {section:'overview'});
  assert.match(overviewHtml, /Waiting for APK/);
  assert.doesNotMatch(overviewHtml, /Review not submitted|Validation passed/);

  const reviewHtml = render(
   {submittedAt:'2026-01-01',review:{state:'inReview',feedback:[]},artifact},
   {section:'review'},
  );
  assert.match(reviewHtml, /APK validation not confirmed/);
  assert.doesNotMatch(reviewHtml, />2\. APK validated</);

  const liveHtml = render(
   {},
   {
    section:'publication',
    game: liveGame,
    publishedRevision: {
     ...liveRevision,
     artifact,
     publication: {
      id:'live-attempt',
      state:'live',
      revisionId:'live',
      destination: validDestination('live', artifact.id || 'artifact-live'),
      failure:null,
     },
    },
   },
  );
  assert.match(liveHtml, /Live catalog status unverified/);
  assert.doesNotMatch(liveHtml, /Currently live on AZCADE|Live on AZCADE<[^]*?\(Current\)/);
 }
});

test('valid previous livePublication stays protected during pending or failed replacement while invalid one does not',()=>{
 const validPrevLive = {
  id:'prev-live',
  state:'live',
  revisionId:'live',
  destination: validDestination('live', 'artifact-prev'),
  failure:null,
 };
 for (const replacementState of ['publishing', 'failed']) {
  for (const section of ['overview', 'builds', 'publication', 'preflight']) {
   const html = render(
    {
     review:{state:'approved',feedback:[]},
     publication:{id:'rep-1',state:replacementState,revisionId:'revision',destination:null,failure:null},
    },
    {section, game:liveGame, livePublication:validPrevLive},
   );
   assert.match(html, /Live · live/);
   if (section === 'overview' || section === 'publication') {
    assert.match(html, /Currently live on AZCADE: Revision live/);
   }
   if (section === 'builds') {
    assert.match(html, /Protected live build: Revision live/);
   }
   if (section === 'preflight') {
    assert.match(html, />Protected</);
   }
  }
 }
 for (const invalidPrev of [
  {...validPrevLive, destination:null},
  {...validPrevLive, destination:{kind:'other',artifactId:'artifact-prev',publishedRevisionId:'live'}},
  {...validPrevLive, destination:{kind:'azcadeApk',artifactId:'artifact-prev',publishedRevisionId:'wrong'}},
  {...validPrevLive, destination:{kind:'azcadeApk',artifactId:'',publishedRevisionId:'live'}},
  {...validPrevLive, state:'withdrawn'},
 ]) {
  for (const section of ['overview', 'builds', 'publication', 'preflight']) {
   const html = render(
    {
     review:{state:'approved',feedback:[]},
     publication:{id:'rep-1',state:'failed',revisionId:'revision',destination:null,failure:null},
    },
    {section, game:liveGame, livePublication:invalidPrev},
   );
   assert.doesNotMatch(html, /Currently live on AZCADE: Revision live|Protected live build: Revision live|>Protected<|Live · live/);
   assert.match(html, /unverified|Unverified/);
  }
 }
});

test('Builds tab renders R2 APK upload lifecycle states, disables readonly revisions, and escapes errors', () => {
  const baseUpload = {
    enabled: true,
    phase: 'idle',
    fileName: '',
    byteLength: 0,
    sha256: null,
    artifact: null,
    error: '',
    canRetryConfirm: false,
    canRetryUpload: false,
    uncertainPut: false,
  };
  const idleHtml = render({}, { section: 'builds', apkUpload: baseUpload });
  assert.match(idleHtml, /accept="\.apk,application\/vnd\.android\.package-archive"/);
  assert.match(idleHtml, />Idle</);
  assert.match(idleHtml, /data-workspace-action="apk-upload" disabled/);

  for (const [phase, label] of [
    ['selected', 'Selected \\(2\\.00 MiB\\)'],
    ['hashing', 'Hashing SHA-256\\.\\.\\.'],
    ['presigning', 'Requesting upload URL\\.\\.\\.'],
    ['uploading', 'Uploading to R2\\.\\.\\.'],
    ['confirming', 'Confirming upload\\.\\.\\.'],
  ]) {
    const html = render({}, {
      section: 'builds',
      apkUpload: { ...baseUpload, phase, fileName: 'release.apk', byteLength: 2 * 1024 * 1024 },
    });
    assert.match(html, new RegExp(label));
  }

  const uploadedHtml = render({}, {
    section: 'builds',
    apkUpload: {
      ...baseUpload,
      phase: 'uploaded',
      artifact: {
        artifactId: '33333333-3333-4333-8333-333333333333',
        byteLength: 4096,
        sha256: validSha,
        confirmedAt: '2026-12-19T12:00:00.000Z',
      },
    },
  });
  assert.match(uploadedHtml, />Uploaded</);
  assert.match(uploadedHtml, /33333333-3333-4333-8333-333333333333/);
  assert.match(uploadedHtml, /4096/);
  assert.match(uploadedHtml, new RegExp(validSha));
  assert.match(uploadedHtml, /2026-12-19T12:00:00\.000Z/);

  const errorHtml = render({}, {
    section: 'builds',
    apkUpload: {
      ...baseUpload,
      phase: 'error',
      error: '<script>bad</script> exceeds 512 MiB',
      canRetryUpload: true,
      uncertainPut: true,
    },
  });
  assert.match(errorHtml, /&lt;script&gt;bad&lt;\/script&gt; exceeds 512 MiB/);
  assert.doesNotMatch(errorHtml, /<script>/);
  assert.match(errorHtml, /Start new upload attempt/);

  const readonlyHtml = render(
    { submittedAt: '2026-12-19T00:00:00Z', review: { state: 'inReview', feedback: [] } },
    { section: 'builds', apkUpload: { ...baseUpload, phase: 'selected', byteLength: 1024 } },
  );
  assert.match(readonlyHtml, /data-apk-file disabled/);
  assert.match(readonlyHtml, /data-workspace-action="upload" disabled/);
});

test('Settings & IDs exposes copy buttons for Game ID and Public Game Key', () => {
  const html = render({}, {
    section: 'settings',
    game: {
      id: 'game-uuid-123',
      slug: 'my-game',
      gameKey: 'azc_pub_live_key_999',
    },
  });
  assert.match(html, /data-copy-value="game-uuid-123"/);
  assert.match(html, /data-copy-label="Game ID"/);
  assert.match(html, /data-copy-value="azc_pub_live_key_999"/);
  assert.match(html, /data-copy-label="Game Key"/);
});

test('Builds tab renders live upload progress bar and 3-step Pending Scan -> In Review -> Live pipeline', () => {
  const uploadingHtml = render({}, {
    section: 'builds',
    apkUpload: {
      enabled: true,
      phase: 'uploading',
      fileName: 'demo.apk',
      byteLength: 10 * 1024 * 1024,
      progress: { loaded: 6 * 1024 * 1024, total: 10 * 1024 * 1024, percent: 60 },
      error: '',
      artifact: null,
      canRetryConfirm: false,
      canRetryUpload: false,
      uncertainPut: false,
    },
  });
  assert.match(uploadingHtml, /role="progressbar"/);
  assert.match(uploadingHtml, /aria-valuenow="60"/);
  assert.match(uploadingHtml, /60% \(6\.00 MiB \/ 10\.00 MiB\)/);

  // Pipeline: Pending Scan active when APK uploaded or validationStatus pending
  const pendingSteps = derivePipelineStatus({
    revision: { ...revision, artifact: { validationStatus: 'pending' } },
    publishedRevision: null,
  });
  assert.deepEqual(pendingSteps.map((s) => [s.label, s.state]), [
    ['Pending Scan', 'active'],
    ['In Review', 'pending'],
    ['Live', 'pending'],
  ]);

  // Pipeline: In Review active when review state is inReview
  const inReviewSteps = derivePipelineStatus({
    revision: { ...revision, artifact: validArtifact, review: { state: 'inReview', feedback: [] } },
    publishedRevision: null,
  });
  assert.deepEqual(inReviewSteps.map((s) => [s.label, s.state]), [
    ['Pending Scan', 'done'],
    ['In Review', 'active'],
    ['Live', 'pending'],
  ]);

  // Pipeline: Live ONLY when verified publishedRevision is present
  const liveHtml = render({}, {
    section: 'overview',
    game: liveGame,
    publishedRevision: liveRevision,
  });
  assert.match(liveHtml, /data-pipeline-step="scan" data-pipeline-state="done"/);
  assert.match(liveHtml, /data-pipeline-step="review" data-pipeline-state="done"/);
  assert.match(liveHtml, /data-pipeline-step="live" data-pipeline-state="done"/);

  const unverifiedHtml = render({}, {
    section: 'builds',
    game: liveGame,
    publishedRevision: { ...liveRevision, publication: { ...liveRevision.publication, state: 'withdrawn' } },
  });
  assert.match(unverifiedHtml, /data-pipeline-step="live" data-pipeline-state="pending"/);
});

test('SDK Quickstart panel exposes copyable GameID, 3-line C# snippet copy, and honest disabled .unitypackage slot', () => {
  const html = render({}, {
    section: 'sdk',
    game: { id: 'game-sdk-777', slug: 'sdk-demo' },
  });
  assert.match(html, /SDK Quickstart/);
  assert.match(html, /data-copy-value="game-sdk-777" data-copy-label="Game ID"/);
  assert.match(html, /AZCADE Unity SDK v1 \(\.unitypackage\) - Coming with SDK v1/);
  assert.match(html, /data-workspace-action="sdk-download" disabled/);
  assert.doesNotMatch(html, /href="[^"]*\.unitypackage"/i);
  assert.match(html, /new AzcadeClient\(&quot;game-sdk-777&quot;\)/);
  assert.match(html, /StartRoundAsync\(\)/);
  assert.match(html, /SubmitRoundAsync\(/);
  assert.match(html, /data-copy-label="C# quickstart snippet"/);
  assert.match(html, />Copy snippet<\/button>/);
  assert.doesNotMatch(html, /[\u2013\u2014]/);
});

test('revenue escapes server values and constructs safe devnet receipt links',async()=>{
 const {renderPricing}=await import('./game-workspace-views.mjs');const html=renderPricing({revenue:{status:'ready',data:{publishingTier:'<script>bad</script>',feeBps:1500,payoutWallet:'<img src=x>',totals:{salesCount:1,byCurrency:{}},receipts:[{txSignature:'1'.repeat(64),solscanUrl:'javascript:evil',currency:'USDC',totalBaseUnits:'100',devBaseUnits:'85',platformBaseUnits:'15'}]}}});assert.match(html,/solscan.io\/tx\/1+\?cluster=devnet/);assert.doesNotMatch(html,/<script>|<img src=x>|javascript:evil/);assert.match(html,/Total 100, Dev 85, Platform 15/);
});

test('R2 storage predicate rejects malformed confirmation and never grants scan status',async()=>{
 const {hasConfirmedR2,derivePipelineStatus}=await import('./game-workspace-views.mjs');
 const a={id:'r2',status:'uploaded',byteLength:1,sha256:'a'.repeat(64),confirmedAt:'2026-12-21T00:00:00Z'};
 assert.equal(hasConfirmedR2(a),true);
 for(const change of [{status:'pending'},{byteLength:0},{byteLength:536870913},{confirmedAt:'bad'},{sha256:'wrong'}])assert.equal(hasConfirmedR2({...a,...change}),false);
 assert.equal(derivePipelineStatus({revision:{r2Artifact:a,review:{state:'approved'}},publishedRevision:{id:'live'}})[0].detail,'Storage confirmed, not scanned');
});

test("Draft review links only to fields that still need work", () => {
  const review = render({}, { section: "review" });
  assert.doesNotMatch(review, /data-fix="(name|description)"/);
  assert.match(review, /data-fix="apk"/);
  assert.match(review, /data-fix="category"/);
  const incomplete = render({metadata:{...metadata, description:"  "}}, {section:"preflight"});
  assert.match(incomplete, /data-fix="description"/);
  assert.doesNotMatch(incomplete, /data-fix="name"/);
});

test("Board stays selected, even when it is missing from refreshed metadata options", () => {
  const data = {metadata:{...metadata,category:"board"}};
  for (const categories of [[],[{id:"board",name:"Board"}]]) {
    const html = render(data,{section:"listing",options:{categories,assets:[],themeKeys:[]}});
    assert.match(html,/value="board" selected/);
  }
});
