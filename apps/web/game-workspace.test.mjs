import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGameWorkspace,renderCreateGame,draftMetadata,renderStorePreview,updateMetadataCounters} from './game-workspace.mjs';
const metadata={name:'Synthetic game',description:'Synthetic description',maker:null,category:null,themeKey:null,icon:null,keyArt:null,screenshots:[]};
const revision={id:'revision',version:1,metadata,artifact:null,submittedAt:null,review:{state:'draft',feedback:[]}};
const render=(changes={},extra={})=>renderGameWorkspace({game:{slug:'synthetic'},revision:{...revision,...changes},...extra});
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
test('early failed null size remains unavailable and failure uses generic copy',()=>{
  const html=render({artifact:{byteLength:null,validationStatus:'failed',failure:{code:'security',message:'unsafe internal log'}}},{section:'builds'});
  assert.match(html,/>Bytes<\/dt><dd>\[TBD\]/); assert.match(html,/APK validation failed\./); assert.doesNotMatch(html,/unsafe internal log/);
});
test('create name bounds use normalized codepoints and field remains name-only',()=>{
  assert.match(renderCreateGame(),/type="submit" disabled/);
  assert.doesNotMatch(renderCreateGame({name:'Café'}),/type="submit" disabled/);
  assert.match(renderCreateGame({name:'a'.repeat(81)}),/type="submit" disabled/);
  assert.deepEqual([...renderCreateGame().matchAll(/name="([^"]+)"/g)].map(x=>x[1]),['name']);
});

test('revision concurrency version is not displayed as a release ordinal',()=>{
 const html=render({version:47},{publishedRevision:{...revision,id:'published-id',version:91}});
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

test('pricing view shows Free pilot active, Paid disabled 90/10 TBD, and never adds a 9th metadata field',()=>{
 const html=render({},{section:'pricing'});
 assert.match(html,/Active in Stage 1 pilot/);
 assert.match(html,/90% Developer \/ 10% Platform/);
 assert.match(html,/\[TBD: USDC or SOL\]/);
 assert.match(html,/data-workspace-action="save-pricing" disabled/);
 const patched=draftMetadata({...metadata,price:'4.99',currency:'USDC'},metadata);
 assert.equal(Object.keys(patched).length,8);
 assert.equal('price' in patched,false);
});

test('artifact status follows API contract: pending 202 and terminal 200 passed or failed',()=>{
 const pending=render({artifact:{byteLength:1024,validationStatus:'pending',packageName:null,versionName:null,sha256:null,signingCertificateSha256:null}},{section:'builds'});
 assert.match(pending,/HTTP 202/);
 const passed=render({artifact:{byteLength:2048,validationStatus:'passed',packageName:'com.azcade.test',versionName:'1.0.0',versionCode:1,sha256:'abc',signingCertificateSha256:'def'}},{section:'builds'});
 assert.match(passed,/HTTP 200/);
 assert.match(passed,/com\.azcade\.test/);
 const failed=render({artifact:{byteLength:2048,validationStatus:'failed',failure:{code:'bad',message:'internal stack'}}},{section:'builds'});
 assert.match(failed,/HTTP 200/);
 assert.doesNotMatch(failed,/422|Quarantined|internal stack/i);
});

test('in-review snapshot renders locked timeline and publication keeps live pointer separate',()=>{
 const locked=render({submittedAt:'2026-12-15T19:04:00Z',review:{state:'inReview',feedback:[]}},{section:'review'});
 assert.match(locked,/is in AZCADE review/);
 assert.match(locked,/Locked immutable snapshot/);
 const pub=render({review:{state:'draft',feedback:[]},publication:null},{section:'publication',publishedRevision:{...revision,id:'live-rev-2',publication:{state:'live'}}});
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
