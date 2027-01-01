import test from 'node:test';
import assert from 'node:assert/strict';
import {createDraftWorkspace} from './draft-workspace.mjs';
const metadata={name:'Synthetic',description:'',maker:null,category:null,themeKey:null,icon:null,keyArt:null,screenshots:[]};
const revision={id:'revision',version:1,metadata,submittedAt:null,artifact:null,review:{state:'draft',feedback:[]}};
function fixture(){
 const calls=[];const api={games:async()=>({data:[]}),game:async()=>({data:{game:{id:'game',slug:'synthetic',draftRevisionId:'revision',publishedRevisionId:null}}}),metadataOptions:async()=>({data:{categories:[],themeKeys:[],assets:[]}}),revision:async()=>({data:structuredClone(revision),etag:'"opaque"'}),review:async()=>({data:{review:revision.review,decisions:[]}}),mutate:async(...args)=>{calls.push(args);return {data:revision};}};
 let id=0;return {api,calls,model:createDraftWorkspace({api,changed:()=>{},key:()=>`key${++id}`})};
}
test('full PATCH preserves all metadata keys and opaque ETag',async()=>{
 const {model,calls}=fixture();await model.open('game');await model.save({...metadata,name:' Changed '});assert.equal(calls[0][1].etag,'"opaque"');assert.deepEqual(Object.keys(calls[0][1].body.metadata),Object.keys(metadata));assert.equal(calls[0][1].body.metadata.name,'Changed');
});
test('uncertain write retry retains original body, key and ETag',async()=>{
 const {model,api}=fixture();const calls=[];api.mutate=async(action,op)=>{calls.push(structuredClone(op));if(calls.length===1)throw Error('network');return {data:revision};};await model.open('game');await model.save({...metadata,name:'First'});await model.save({...metadata,name:'Second'});assert.equal(calls.length,1);assert.equal(model.snapshot().revision.metadata.name,'First');await model.action('retry');assert.deepEqual(calls[0],calls[1]);
});
test('409 preserves input until deliberate reload',async()=>{
 const {model,api}=fixture();api.mutate=async()=>{throw {status:409};};await model.open('game');await model.save({...metadata,name:'Unsaved'});assert.equal(model.snapshot().revision.metadata.name,'Unsaved');await model.action('reload');assert.equal(model.snapshot().revision.metadata.name,'Synthetic');
});
test('late owner read cannot restore cleared session data',async()=>{
 const {model,api}=fixture();let done;api.games=()=>new Promise(resolve=>{done=resolve;});const read=model.list();model.clear();done({data:[{id:'private',slug:'private'}]});await read;assert.deepEqual(model.snapshot().games,[]);assert.doesNotMatch(model.render(),/private/);
});
test('failed parallel read clears busy and offers explicit recovery',async()=>{
 const {model,api}=fixture();api.metadataOptions=async()=>{throw Error('offline');};await model.open('game');assert.equal(model.snapshot().busy,false);assert.match(model.render(),/Retry/);
});
test('429 minimum delay prevents immediate requests',async()=>{
 const {model,api}=fixture();let count=0;api.games=async()=>{count++;throw {status:429,retryAfter:'60'};};await model.list();await model.list();assert.equal(count,1);
});
test('confirmed create with failed refresh retains the new resource for read recovery',async()=>{
 const {model,api}=fixture();api.createGame=async()=>({data:{game:{id:'created'},revision}});api.game=async()=>{throw Error('offline');};await model.create('Synthetic');assert.equal(model.snapshot().game.id,'created');assert.equal(model.snapshot().refreshRequired,true);assert.match(model.render(),/Saved, but/);
});
test('readonly navigation capture cannot erase disabled selections',async()=>{
 const {model,api}=fixture();api.revision=async()=>({data:{...revision,submittedAt:'synthetic',review:{state:'approved',feedback:[]},metadata:{...metadata,category:'action'}},etag:'"x"'});await model.open('game');model.capture({name:'Tampered'});assert.equal(model.snapshot().revision.metadata.category,'action');
});
test('pending write recovery remains reachable after listing navigation',async()=>{
 const {model,api}=fixture();api.mutate=async()=>{throw Error('offline');};await model.open('game');await model.save({...metadata,name:'Uncertain'});await model.list();assert.match(model.render(),/earlier write is unconfirmed/);assert.match(model.render(),/data-workspace-action="retry"/);
});
test('create name remains visible during busy and failed creation',async()=>{
 const {model,api}=fixture();await model.action('new');let fail;api.createGame=()=>new Promise((_,reject)=>{fail=reject;});const write=model.create('Retained name');assert.match(model.render(),/value="Retained name"/);fail({status:400});await write;assert.match(model.render(),/value="Retained name"/);
});
test('successful save refresh clears recovery actions before further unsaved edits',async()=>{
 const {model}=fixture();await model.open('game');await model.save({...metadata,name:'Saved'});model.capture({...metadata,name:'Unsaved'});assert.equal(model.snapshot().revision.metadata.name,'Unsaved');assert.doesNotMatch(model.render(),/data-workspace-action="retry"|data-workspace-action="reload"|Refreshing/);
});
test('workspace recovery notice is contained in focusable main',async()=>{
 const {model,api}=fixture();await model.open('game');api.mutate=async()=>{throw {status:409};};await model.save({...metadata,name:'Changed'});const html=model.render();assert.match(html,/<main id="main" tabindex="-1"/);assert.ok(html.indexOf('<main')<html.indexOf('role="status"'));
});
test('uncertain save recovery is outside the disabled edit fieldset',async()=>{
 const {model,api}=fixture();await model.open('game');model.action('listing');api.mutate=async()=>{throw Error('offline');};await model.save({...metadata,name:'Uncertain'});const html=model.render();const retry=html.indexOf('data-workspace-action="retry"');const lock=html.indexOf('<fieldset class="gw-lock" disabled>');assert.ok(retry>=0 && lock>retry);assert.ok(html.indexOf('</button>',retry)<lock);
});

test('row-level 429 also prevents later workspace reads before cooldown',async()=>{
 const {model,api}=fixture();let reads=0;api.games=async()=>({data:[{id:'game'}]});api.game=async()=>{reads++;throw {status:429,retryAfter:'60'};};await model.list();await model.open('game');assert.equal(reads,1);
});

test('412 conflict preserves input and offers Discard edits and reload',async()=>{
 const {model,api}=fixture();api.mutate=async()=>{throw {status:412};};await model.open('game');model.action('listing');await model.save({...metadata,name:'Local Edit'});assert.equal(model.snapshot().revision.metadata.name,'Local Edit');assert.equal(model.snapshot().conflict,true);const html=model.render();assert.match(html,/Discard edits and reload/);assert.match(html,/data-workspace-action="reload"/);await model.action('reload');assert.equal(model.snapshot().revision.metadata.name,'Synthetic');assert.equal(model.snapshot().conflict,false);
});

test('dirty tracking transitions Saved -> Unsaved -> Discard -> Saved',async()=>{
 const {model}=fixture();await model.open('game');model.action('listing');assert.match(model.render(),/>Saved</);model.capture({...metadata,name:'Edited locally'});assert.match(model.render(),/>Unsaved</);model.action('discard');assert.equal(model.snapshot().revision.metadata.name,'Synthetic');assert.match(model.render(),/>Saved</);
});

test('new workspace sections navigate cleanly and update destination route',async()=>{
 const {model}=fixture();await model.open('game');
 for(const sec of ['pricing','builds','sdk','review','publication','settings']){
  model.action(sec);
  assert.equal(model.destination(),`/game/game/revision/${sec}`);
 }
 model.action('builds-upload');assert.equal(model.destination(),'/game/game/revision/builds');
 model.action('builds-security');assert.equal(model.destination(),'/game/game/revision/builds');
 model.action('preflight');assert.equal(model.destination(),'/game/game/revision/review');
 model.action('back');assert.equal(model.destination(),'/dashboard');
});

test('owner artwork picker toggles assets from registry only and stays immutable on submitted revisions',async()=>{
 const {model,api}=fixture();
 api.metadataOptions=async()=>({data:{categories:[],themeKeys:[],assets:[{id:'ico-1',kind:'icon',url:'https://example.invalid/ico.png'},{id:'shot-1',kind:'screenshot',url:'https://example.invalid/shot.png'}]}});
 await model.open('game');model.action('listing');model.action('artwork');
 assert.match(model.render(),/Choose approved artwork/);
 model.action('asset:ico-1');model.action('asset:shot-1');
 assert.equal(model.snapshot().revision.metadata.icon.url,'https://example.invalid/ico.png');
 assert.equal(model.snapshot().revision.metadata.screenshots.length,1);
 model.action('asset:shot-1');
 assert.equal(model.snapshot().revision.metadata.screenshots.length,0);
 api.revision=async()=>({data:{...revision,submittedAt:'2026-12-15T19:00:00Z',review:{state:'approved',feedback:[]}},etag:'"locked"'});
 api.review=async()=>({data:{review:{state:'approved',feedback:[]},decisions:[]}});
 await model.open('game');model.action('listing');model.action('artwork');model.action('asset:ico-1');
 assert.equal(model.snapshot().artOpen,false);
 assert.equal(model.snapshot().revision.metadata.icon,null);
});

test('settled uncertain write keeps Retry same save enabled, locks edit fields, and does not show Saving',async()=>{
 const {model,api}=fixture();
 api.mutate=async()=>{throw Error('network timeout');};
 await model.open('game');model.action('listing');
 await model.save({...metadata,name:'Uncertain Edit'});
 assert.equal(model.snapshot().busy,false);
 const html=model.render('7Gm4WalletOwner11111111111111111111111111111');
 assert.match(html,/data-workspace-action="retry">Retry same save<\/button>/);
 assert.doesNotMatch(html,/data-workspace-action="retry" disabled/);
 assert.match(html,/<fieldset class="gw-lock" disabled>/);
 assert.doesNotMatch(html,/>Saving\.\.\.</);
 assert.match(html,/>Unsaved</);
 model.action('settings');
 assert.match(model.render('7Gm4WalletOwner11111111111111111111111111111'),/7Gm4WalletOwner11111111111111111111111111111/);
});

test('Direct R2 APK upload UI completes full lifecycle, sends zero bearer to R2, and refreshes revision', async () => {
  const gameId = '11111111-1111-4111-8111-111111111111';
  const revisionId = '22222222-2222-4222-8222-222222222222';
  const artifactId = '33333333-3333-4333-8333-333333333333';
  const r2Origin = 'https://acct123456.r2.cloudflarestorage.com';
  const apkBytes = new TextEncoder().encode('SIGNED-APK-BYTES');
  const apkFile = new Blob([apkBytes], { type: 'application/vnd.android.package-archive' });
  Object.defineProperty(apkFile, 'name', { value: 'game-release.apk' });

  const phases = [];
  const puts = [];
  const presigns = [];
  const confirms = [];
  let revisionReads = 0;

  const api = {
    games: async () => ({ data: [] }),
    game: async () => ({
      data: {
        game: {
          id: gameId,
          slug: 'r2-game',
          draftRevisionId: revisionId,
          publishedRevisionId: null,
        },
      },
    }),
    metadataOptions: async () => ({ data: { categories: [], themeKeys: [], assets: [] } }),
    revision: async () => {
      revisionReads += 1;
      return {
        data: { ...structuredClone(revision), id: revisionId, gameId },
        etag: `"v${revisionReads}"`,
      };
    },
    review: async () => ({ data: { review: revision.review, decisions: [] } }),
    presignR2ApkUpload: async (args) => {
      presigns.push(structuredClone(args));
      const hashBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) hashBytes[i] = parseInt(args.sha256.slice(i * 2, i * 2 + 2), 16);
      const checksum = btoa(String.fromCharCode(...hashBytes));
      const objectKey = `apks/${args.gameId}/${args.revisionId}/${args.sha256}.apk`;
      return {
        status: 201,
        data: {
          artifactId,
          objectKey,
          uploadUrl: `${r2Origin}/azcade-apks/${objectKey}?X-Amz-Signature=SECRET_SIG`,
          method: 'PUT',
          headers: {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': String(args.byteLength),
            'x-amz-checksum-sha256': checksum,
          },
          expiresAt: '2099-01-01T00:00:00.000Z',
          byteLength: args.byteLength,
          sha256: args.sha256,
        },
      };
    },
    confirmR2ApkUpload: async (id) => {
      confirms.push(id);
      const last = presigns.at(-1);
      return {
        status: 200,
        data: {
          artifactId: id,
          objectKey: `apks/${last.gameId}/${last.revisionId}/${last.sha256}.apk`,
          byteLength: last.byteLength,
          sha256: last.sha256,
          status: 'uploaded',
          confirmedAt: '2026-12-19T12:00:00.000Z',
        },
      };
    },
  };

  let model;
  model = createDraftWorkspace({
    api,
    changed: () => {
      if (model) phases.push(model.snapshot().apkUpload.phase);
    },
    r2Enabled: true,
    uploadFetch: async (url, init) => {
      puts.push({ url, init });
      return { ok: true, status: 200 };
    },
  });

  await model.open(gameId, revisionId);
  model.action('builds');
  assert.equal(revisionReads, 1);

  model.selectApkFile(apkFile);
  assert.equal(model.snapshot().apkUpload.phase, 'selected');
  assert.match(model.render(), /Selected \(16 B\)/);

  await model.action('apk-upload');
  assert.deepEqual(
    phases.filter((p, i, arr) => i === 0 || p !== arr[i - 1]).slice(-6),
    ['selected', 'hashing', 'presigning', 'uploading', 'confirming', 'uploaded'],
  );
  assert.equal(presigns.length, 1);
  assert.equal(presigns[0].byteLength, apkBytes.byteLength);
  assert.equal(presigns[0].sha256.length, 64);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].init.method, 'PUT');
  assert.equal(puts[0].init.credentials, 'omit');
  assert.equal(puts[0].init.redirect, 'error');
  assert.equal(puts[0].init.headers.Authorization, undefined);
  assert.deepEqual(confirms, [artifactId]);
  assert.equal(revisionReads, 2);

  const html = model.render();
  assert.match(html, />Uploaded</);
  assert.match(html, new RegExp(artifactId));
  assert.match(html, new RegExp(presigns[0].sha256));
  assert.match(html, /2026-12-19T12:00:00\.000Z/);
  assert.doesNotMatch(html, /SECRET_SIG/);
});

test('Direct R2 APK upload rejects > 512 MiB, non-draft revisions, untrusted origin, uncertain PUT auto-retry, and clears on logout or game switch', async () => {
  const gameA = '11111111-1111-4111-8111-111111111111';
  const gameB = '44444444-4444-4444-8444-444444444444';
  const revA = '22222222-2222-4222-8222-222222222222';
  const revB = '55555555-5555-4555-8555-555555555555';
  let presignCalls = 0;
  let putCalls = 0;
  let untrusted = false;
  let failPut = false;
  let revState = 'draft';
  let submittedAt = null;

  const api = {
    games: async () => ({ data: [] }),
    game: async (id) => ({
      data: {
        game: {
          id,
          slug: id === gameA ? 'game-a' : 'game-b',
          draftRevisionId: id === gameA ? revA : revB,
          publishedRevisionId: null,
        },
      },
    }),
    metadataOptions: async () => ({ data: { categories: [], themeKeys: [], assets: [] } }),
    revision: async (gId, rId) => ({
      data: {
        ...structuredClone(revision),
        id: rId,
        gameId: gId,
        submittedAt,
        review: { state: revState, feedback: [] },
      },
      etag: '"v1"',
    }),
    review: async () => ({ data: { review: { state: revState, feedback: [] }, decisions: [] } }),
    presignR2ApkUpload: async (args) => {
      presignCalls += 1;
      const hashBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) hashBytes[i] = parseInt(args.sha256.slice(i * 2, i * 2 + 2), 16);
      const checksum = btoa(String.fromCharCode(...hashBytes));
      const objectKey = `apks/${args.gameId}/${args.revisionId}/${args.sha256}.apk`;
      return {
        status: 201,
        data: {
          artifactId: '33333333-3333-4333-8333-333333333333',
          objectKey,
          uploadUrl: untrusted
            ? `https://evil.example/${objectKey}`
            : `https://acct123.r2.cloudflarestorage.com/bucket/${objectKey}?sig=1`,
          method: 'PUT',
          headers: {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': String(args.byteLength),
            'x-amz-checksum-sha256': checksum,
          },
          expiresAt: '2099-01-01T00:00:00.000Z',
          byteLength: args.byteLength,
          sha256: args.sha256,
        },
      };
    },
    confirmR2ApkUpload: async () => ({ status: 200, data: {} }),
  };

  const model = createDraftWorkspace({
    api,
    changed: () => {},
    r2Enabled: true,
    uploadFetch: async () => {
      putCalls += 1;
      if (failPut) throw new Error('network drop');
      return { ok: true, status: 200 };
    },
  });

  await model.open(gameA, revA);
  model.action('builds');

  // > 512 MiB rejected before any API call
  const oversized = new Blob(['x']);
  Object.defineProperty(oversized, 'size', { value: 512 * 1024 * 1024 + 1 });
  model.selectApkFile(oversized);
  assert.equal(model.snapshot().apkUpload.phase, 'error');
  assert.match(model.snapshot().apkUpload.error, /512 MiB/);
  assert.equal(presignCalls, 0);

  // Untrusted origin rejected with zero PUTs
  untrusted = true;
  model.selectApkFile(new Blob(['APK']));
  await model.uploadApk();
  assert.equal(model.snapshot().apkUpload.phase, 'error');
  assert.match(model.snapshot().apkUpload.error, /untrusted origin/i);
  assert.equal(putCalls, 0);

  // Uncertain PUT fails once, never auto-retries, and offers manual new attempt
  untrusted = false;
  failPut = true;
  await model.uploadApk();
  assert.equal(putCalls, 1);
  assert.equal(model.snapshot().apkUpload.phase, 'error');
  assert.equal(model.snapshot().apkUpload.uncertainPut, true);
  assert.match(model.render(), /Start new upload attempt/);

  // Switching games clears upload state
  await model.open(gameB, revB);
  assert.equal(model.snapshot().apkUpload.phase, 'idle');
  assert.equal(model.snapshot().apkUpload.error, '');

  // Logout (clear) clears upload state
  model.selectApkFile(new Blob(['APK']));
  assert.equal(model.snapshot().apkUpload.phase, 'selected');
  model.clear();
  assert.equal(model.snapshot().apkUpload.phase, 'idle');

  // Non-draft / submitted revision blocks file selection and upload
  revState = 'inReview';
  submittedAt = '2026-12-19T00:00:00Z';
  await model.open(gameA, revA);
  model.action('builds');
  model.selectApkFile(new Blob(['APK']));
  assert.equal(model.snapshot().apkUpload.phase, 'error');
  assert.match(model.snapshot().apkUpload.error, /editable draft/i);
  assert.match(model.render(), /data-apk-file disabled/);
});

test('Pricing tier and Solana payout wallet persist locally per gameId without altering 8-field PATCH', async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const calls = [];
  const api = {
    games: async () => ({ data: [] }),
    game: async () => ({
      data: {
        game: {
          id: 'game-pricing-1',
          slug: 'pricing-demo',
          draftRevisionId: 'revision',
          publishedRevisionId: null,
        },
      },
    }),
    metadataOptions: async () => ({ data: { categories: [], themeKeys: [], assets: [] } }),
    revision: async () => ({ data: structuredClone(revision), etag: '"etag-1"' }),
    review: async () => ({ data: { review: revision.review, decisions: [] } }),
    mutate: async (...args) => {
      calls.push(args);
      return { data: revision };
    },
  };
  const model = createDraftWorkspace({ api, changed: () => {}, storage });
  await model.open('game-pricing-1');
  model.action('pricing');

  // Invalid Solana wallet rejected
  const badOk = model.savePricing({ tier: 'fullService', payoutWallet: 'not-a-valid-wallet-0OIl' });
  assert.equal(badOk, false);
  assert.equal(model.snapshot().pricing.savedLocally, false);
  assert.equal(store.size, 0);

  // Valid Base58 Solana wallet persisted locally by gameId
  const wallet = '7Gm4PayoutKey1111111111111111111111111111111';
  const ok = model.savePricing({ tier: 'fullService', payoutWallet: wallet });
  assert.equal(ok, true);
  assert.equal(model.snapshot().pricing.tier, 'fullService');
  assert.equal(model.snapshot().pricing.payoutWallet, wallet);
  assert.equal(model.snapshot().pricing.savedLocally, true);
  assert.equal(calls.length, 0);

  // Reopening restores stored pricing prefs for gameId
  model.clear();
  assert.equal(model.snapshot().pricing.tier, 'standard');
  await model.open('game-pricing-1');
  assert.equal(model.snapshot().pricing.tier, 'fullService');
  assert.equal(model.snapshot().pricing.payoutWallet, wallet);
  assert.equal(model.snapshot().pricing.savedLocally, true);

  // Saving listing metadata still sends exact 8-field PATCH payload
  await model.save({ ...metadata, name: 'Updated Game' });
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.keys(calls[0][1].body.metadata), Object.keys(metadata));
});

test('Direct R2 APK upload updates live upload progress via XHR callback and renders progress bar', async () => {
  const gameId = '11111111-1111-4111-8111-111111111111';
  const revisionId = '22222222-2222-4222-8222-222222222222';
  const artifactId = '33333333-3333-4333-8333-333333333333';
  const r2Origin = 'https://acct123456.r2.cloudflarestorage.com';
  const apkBytes = new Uint8Array(1000);
  const apkFile = new Blob([apkBytes], { type: 'application/vnd.android.package-archive' });
  const observedPercents = [];
  let midUploadHtml = '';

  const api = {
    games: async () => ({ data: [] }),
    game: async () => ({
      data: {
        game: { id: gameId, slug: 'progress-game', draftRevisionId: revisionId, publishedRevisionId: null },
      },
    }),
    metadataOptions: async () => ({ data: { categories: [], themeKeys: [], assets: [] } }),
    revision: async () => ({ data: { ...structuredClone(revision), id: revisionId, gameId }, etag: '"v1"' }),
    review: async () => ({ data: { review: revision.review, decisions: [] } }),
    presignR2ApkUpload: async (args) => {
      const hashBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) hashBytes[i] = parseInt(args.sha256.slice(i * 2, i * 2 + 2), 16);
      const checksum = btoa(String.fromCharCode(...hashBytes));
      const objectKey = `apks/${args.gameId}/${args.revisionId}/${args.sha256}.apk`;
      return {
        status: 201,
        data: {
          artifactId,
          objectKey,
          uploadUrl: `${r2Origin}/azcade-apks/${objectKey}?sig=1`,
          method: 'PUT',
          headers: {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': String(args.byteLength),
            'x-amz-checksum-sha256': checksum,
          },
          expiresAt: '2099-01-01T00:00:00.000Z',
          byteLength: args.byteLength,
          sha256: args.sha256,
        },
      };
    },
    confirmR2ApkUpload: async (id) => ({
      status: 200,
      data: {
        artifactId: id,
        objectKey: `apks/${gameId}/${revisionId}/${model.snapshot().apkUpload.sha256 || 'a'.repeat(64)}.apk`,
        byteLength: apkBytes.byteLength,
        sha256: lastSha,
        status: 'uploaded',
        confirmedAt: '2026-12-20T12:00:00.000Z',
      },
    }),
  };
  let lastSha = '';
  const origPresign = api.presignR2ApkUpload;
  api.presignR2ApkUpload = async (args) => {
    lastSha = args.sha256;
    return origPresign(args);
  };
  api.confirmR2ApkUpload = async (id) => ({
    status: 200,
    data: {
      artifactId: id,
      objectKey: `apks/${gameId}/${revisionId}/${lastSha}.apk`,
      byteLength: apkBytes.byteLength,
      sha256: lastSha,
      status: 'uploaded',
      confirmedAt: '2026-12-20T12:00:00.000Z',
    },
  });

  let model;
  model = createDraftWorkspace({
    api,
    changed: () => {
      if (!model) return;
      const snap = model.snapshot();
      if (snap.apkUpload.phase === 'uploading') {
        observedPercents.push(snap.apkUpload.progress.percent);
        if (snap.apkUpload.progress.percent === 50) {
          midUploadHtml = model.render();
        }
      }
    },
    r2Enabled: true,
    uploadFetch: async () => ({ ok: true, status: 200 }),
    uploadXhr: () => {
      const fake = {
        headers: {},
        upload: {},
        status: 200,
        responseURL: '',
        open(method, url) { this.method = method; this.url = url; this.responseURL = url; },
        setRequestHeader(k, v) { this.headers[k] = v; },
        send() {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 500, total: 1000 });
          this.upload.onprogress?.({ lengthComputable: true, loaded: 1000, total: 1000 });
          this.onload?.();
        },
        abort() {},
      };
      return fake;
    },
  });

  await model.open(gameId, revisionId);
  model.action('builds');
  model.selectApkFile(apkFile);
  await model.uploadApk();

  assert.ok(observedPercents.includes(0));
  assert.ok(observedPercents.includes(50));
  assert.ok(observedPercents.includes(100));
  assert.match(midUploadHtml, /role="progressbar"/);
  assert.match(midUploadHtml, /aria-valuenow="50"/);
  assert.equal(model.snapshot().apkUpload.phase, 'uploaded');
});

test('revenue displays live data, honest 503, and discards logout race',async()=>{
 const {model,api}=fixture();api.getGameRevenue=async()=>({data:{publishingTier:'founding_0',feeBps:0,payoutWallet:null,totals:{salesCount:0,byCurrency:{}},receipts:[]}});await model.open('game');model.action('pricing');assert.match(model.render(),/Active publishing tier: founding_0/);assert.match(model.render(),/No confirmed receipts yet/);api.getGameRevenue=async()=>{throw {status:503};};await model.open('game');assert.match(model.render(),/unavailable \(503\)/);assert.doesNotMatch(model.render(),/Confirmed sales: 0/);let done;api.getGameRevenue=()=>new Promise(r=>done=r);const read=model.open('game');await new Promise(r=>setImmediate(r));model.clear();done({data:{payoutWallet:'private'}});await read;assert.doesNotMatch(model.render(),/private/);
});

const r2 = {id:'r2',status:'uploaded',byteLength:123,sha256:'a'.repeat(64),confirmedAt:'2026-12-21T12:00:00Z'};
const readyMetadata = {...metadata,description:'A real test description',category:'action',themeKey:'cometCourier',icon:{kind:'url',url:'https://example.com/icon'},keyArt:{kind:'url',url:'https://example.com/key'},screenshots:[{kind:'url',url:'https://example.com/shot'}]};
const readyOptions = {categories:[{id:'action'}],themeKeys:['cometCourier'],assets:[{kind:'icon',url:'https://example.com/icon'},{kind:'keyArt',url:'https://example.com/key'},{kind:'screenshot',url:'https://example.com/shot'}]};
function r2Fixture() {
 const f=fixture(); let current={...revision,gameId:'game',metadata:readyMetadata,r2Artifact:r2};
 f.api.review=async()=>({data:{review:current.review,decisions:[]}});
 f.api.metadataOptions=async()=>({data:readyOptions}); f.api.revision=async()=>({data:structuredClone(current),etag:'"revision:1"'});
 f.api.mutate=async(action,op)=>{ f.calls.push([action,structuredClone(op)]);current={...current,submittedAt:'2026-12-21T13:00:00Z',review:{state:'inReview',feedback:[]}};return {data:{revisionId:current.id,review:current.review}};};
 return f;
}
test('R2 reload shows confirmed storage and submit uses authoritative tag/body then locks',async()=>{
 const {model,calls}=r2Fixture(); await model.open('game'); await model.action('builds'); assert.match(model.render(),/R2 uploaded/);assert.match(model.render(),/not scanned/);assert.doesNotMatch(model.render(),/Scan passed/);
 await model.action('preflight'); assert.match(model.render(),/data-workspace-action="submit">/);
 await model.action('submit'); assert.equal(calls[0][0],'submit');assert.deepEqual(calls[0][1].body,{revisionId:'revision'});assert.equal(calls[0][1].etag,'"revision:1"');assert.equal(model.snapshot().revision.review.state,'inReview');await model.action('submit');assert.equal(calls.length,1);
});
test('R2 submit rejects unregistered artwork and locally dirty metadata',async()=>{
 const f=r2Fixture();f.api.metadataOptions=async()=>({data:{...readyOptions,assets:[]}});await f.model.open('game');await f.model.action('submit');assert.equal(f.calls.length,0);
 const g=r2Fixture();await g.model.open('game');g.model.capture({...readyMetadata,name:'Unsaved'});await g.model.action('submit');assert.equal(g.calls.length,0);
});
test('R2 uncertain submit retry freezes key and ETag and refreshes exact revision',async()=>{
 const f=r2Fixture();const original=f.api.mutate;let first=true;
 f.api.mutate=async(a,op)=>{if(first){first=false;f.calls.push([a,structuredClone(op)]);throw Error('offline');}return original(a,op);};
 await f.model.open('game');await f.model.action('submit');await f.model.action('retry');assert.deepEqual(f.calls[0],f.calls[1]);assert.equal(f.model.snapshot().revision.id,'revision');assert.equal(f.model.snapshot().revision.review.state,'inReview');
});
test('R2 submit stale tag stays non-success and requires explicit reload',async()=>{
 const f=r2Fixture();f.api.mutate=async()=>{throw {status:409};};await f.model.open('game');await f.model.action('submit');assert.equal(f.model.snapshot().revision.review.state,'draft');assert.equal(f.model.snapshot().conflict,true);assert.doesNotMatch(f.model.render(),/earlier write is unconfirmed/);
});

test('replacement PUT blocks submit across Review navigation until confirm and reload',async()=>{
 const game='10000000-0000-4000-8000-000000000001',id='20000000-0000-4000-8000-000000000002',artifactId='30000000-0000-4000-8000-000000000003';
 const origin='https://acct123.r2.cloudflarestorage.com',sha='a'.repeat(64),objectKey=`apks/${game}/${id}/${sha}.apk`;
 let current={...revision,id,gameId:game,metadata:readyMetadata,r2Artifact:r2};let release,started;
 const startedPut=new Promise(resolve=>{started=resolve;});const put=new Promise(resolve=>{release=resolve;});let submissions=0;
 const api={game:async()=>({data:{game:{id:game,draftRevisionId:id,publishedRevisionId:null}}}),metadataOptions:async()=>({data:readyOptions}),revision:async()=>({data:structuredClone(current),etag:'"revision:1"'}),review:async()=>({data:{review:current.review,decisions:[]}}),
 presignR2ApkUpload:async()=>({status:201,data:{artifactId,objectKey,uploadUrl:`${origin}/bucket/${objectKey}?sig=synthetic`,method:'PUT',byteLength:12,sha256:sha,expiresAt:'2030-01-01T00:00:00Z',headers:{'Content-Type':'application/vnd.android.package-archive','Content-Length':'12','x-amz-checksum-sha256':Buffer.alloc(32,170).toString('base64')}}}),
 confirmR2ApkUpload:async()=>{current={...current,r2Artifact:{...r2,id:artifactId}};return {status:200,data:{artifactId,objectKey,byteLength:12,sha256:sha,status:'uploaded',confirmedAt:r2.confirmedAt}};},mutate:async()=>{submissions++;throw {status:409};}};
 const model=createDraftWorkspace({api,changed:()=>{},r2Enabled:true,uploadFetch:async()=>{started();await put;return {ok:true,status:200};},digest:async()=>Buffer.alloc(32,170).buffer});
 await model.open(game);model.selectApkFile(new File([new Uint8Array(12)], 'replacement.apk', {type:'application/vnd.android.package-archive'}));const upload=model.action('apk-upload');await startedPut;
 await model.action('review');assert.match(model.render(),/data-workspace-action="submit" disabled/);await model.action('submit');assert.equal(submissions,0);
 release();await upload;assert.equal(model.snapshot().revision.r2Artifact.id,artifactId);await model.action('preflight');assert.match(model.render(),/data-workspace-action="submit">/);
});

function jsonbKeyOrder(value) {
 if(Array.isArray(value))return value.map(jsonbKeyOrder);
 if(value && typeof value==='object')return Object.fromEntries(Object.keys(value).sort((a,b)=>a.length-b.length||a.localeCompare(b)).map(k=>[k,jsonbKeyOrder(value[k])]));
 return value;
}
test('JSONB object key ordering does not make unchanged listing capture dirty',async()=>{
 const f=r2Fixture();const read=f.api.revision;
 f.api.metadataOptions=async()=>({data:{...readyOptions,assets:readyOptions.assets.map(a=>a.kind==='icon'?{...a,id:'icon'}:a)}});
 f.api.revision=async(...args)=>{const result=await read(...args);return {...result,data:{...result.data,metadata:jsonbKeyOrder(result.data.metadata)}};};
 await f.model.open('game');assert.notEqual(JSON.stringify(f.model.snapshot().revision.metadata),JSON.stringify(readyMetadata));
 f.model.capture(readyMetadata);f.model.action('artwork');f.model.action('asset:icon');await f.model.action('review');await f.model.action('preflight');
 assert.match(f.model.render(),/data-workspace-action="submit">/);await f.model.action('submit');assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'submit');assert.deepEqual(f.calls[0][1].body,{revisionId:'revision'});
});
test('real listing changes and screenshot order remain dirty after JSONB capture',async()=>{
 const f=r2Fixture();const read=f.api.revision;
 f.api.revision=async(...args)=>{const result=await read(...args);return {...result,data:{...result.data,metadata:jsonbKeyOrder(result.data.metadata)}};};
 await f.model.open('game');f.model.capture({...readyMetadata,description:'Changed description'});await f.model.action('preflight');assert.match(f.model.render(),/data-workspace-action="submit" disabled/);await f.model.action('submit');assert.equal(f.calls.length,0);
 const g=r2Fixture();const shot={kind:'url',url:'https://example.com/shot2'};
 g.api.revision=async()=>({data:{...revision,metadata:{...readyMetadata,screenshots:[readyMetadata.screenshots[0],shot]},r2Artifact:r2},etag:'"revision:1"'});
 g.api.metadataOptions=async()=>({data:{...readyOptions,assets:[...readyOptions.assets.map(a=>a.kind==='screenshot'?{...a,id:'first'}:a),{id:'second',kind:'screenshot',url:shot.url}]}});
 await g.model.open('game');g.model.action('artwork');g.model.action('asset:first');g.model.action('asset:first');
 await g.model.action('preflight');assert.match(g.model.render(),/data-workspace-action="submit" disabled/);await g.model.action('submit');assert.equal(g.calls.length,0);
});

test("storage failure is reported and a rejected save cannot submit or change the edit target", async () => {
  const {api} = fixture();
  const model = createDraftWorkspace({api,changed:()=>{},key:()=>"k",storage:{
    getItem:()=>null,setItem:()=>{ throw Error("quota"); }
  }});
  await model.open("game");
  assert.equal(model.savePricing({tier:"standard"}),false);
  assert.equal(model.snapshot().pricing.savedLocally,false);
  await model.action("listing");
  const writes=[];
  api.mutate = async kind => { writes.push(kind); throw {status:422}; };
  await model.save({...metadata,name:"Keep my input"});
  await model.action("submit");
  assert.deepEqual(writes,["patch"]);
  assert.equal(model.snapshot().revision.metadata.name,"Keep my input");
  assert.equal(model.destination(),"/game/game/revision/listing");
});

test("selecting Media again keeps the artwork panel open and marks its step", async () => {
  const { model } = fixture();
  await model.open("game");
  model.action("listing");
  model.action("artwork");
  model.action("artwork");
  assert.match(model.render(), /data-workspace-action="artwork" aria-current="step"/);
  assert.match(model.render(), /Draft store preview/);
  model.action("listing");
  assert.match(model.render(), /data-workspace-action="listing" aria-current="step"/);
});
