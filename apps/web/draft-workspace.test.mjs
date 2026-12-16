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
 const {model,api}=fixture();const calls=[];api.mutate=async(action,op)=>{calls.push(structuredClone(op));if(calls.length===1)throw Error('network');return {data:revision};};await model.open('game');await model.save({...metadata,name:'First'});await model.save({...metadata,name:'Second'});assert.deepEqual(calls[0],calls[1]);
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
