import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGameWorkspace,renderCreateGame,draftMetadata} from './game-workspace.mjs';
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
