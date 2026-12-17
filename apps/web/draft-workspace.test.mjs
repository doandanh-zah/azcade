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
  assert.equal(model.destination(),`#/game/game/revision/${sec}`);
 }
 model.action('builds-upload');assert.equal(model.destination(),'#/game/game/revision/builds');
 model.action('builds-security');assert.equal(model.destination(),'#/game/game/revision/builds');
 model.action('preflight');assert.equal(model.destination(),'#/game/game/revision/review');
 model.action('back');assert.equal(model.destination(),'#/dashboard');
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
