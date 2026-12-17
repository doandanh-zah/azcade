import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {publicRoute,renderPublic,publicGames} from './public-pages.mjs';
test('public routes do not intercept owned game, dashboard or admin paths',()=>{
  for(const path of ['#/dashboard','#/game/id/rev/listing','#/admin']) assert.equal(publicRoute(path),null);
  assert.equal(publicRoute('#/quickstart?section=published').page,'guide');
  assert.equal(publicRoute('#/catalog?section=Puzzle').section,'Puzzle');
  assert.equal(publicRoute('#/catalog/unknown'),null);
});
test('catalog filters actual labeled MOCK records without inventing downloads',()=>{
  const puzzle=renderPublic('catalog','Puzzle');
  assert.match(puzzle,/Block Bloom/);assert.doesNotMatch(puzzle,/Comet Courier/);
  assert.match(renderPublic('catalog','GameFi'),/No MOCK games/);
  for(const page of ['home','catalog','tools','guide','reference']){
    const html=renderPublic(page);
    assert.match(html,/<main id="main" tabindex="-1"/);
    assert.doesNotMatch(html,/data-action="(?:submit|signin|copy)"|https:\/\/www\.figma\.com\/api\/mcp\/asset|[\u2013\u2014]/);
  }
});
test('readiness and non-executable SDK examples stay honest',()=>{
  assert.match(renderPublic('home'),/Live today/);assert.match(renderPublic('home'),/Not enabled/);
  assert.match(renderPublic('guide'),/one hour/);assert.match(renderPublic('guide'),/Keep your signing key private/);
  assert.match(renderPublic('reference'),/Illustrative pseudocode/);assert.match(renderPublic('reference'),/<button disabled/);
  assert.doesNotMatch(renderPublic('reference'),/AzcadeClient\.|MOCK.*confirmed/);
  assert.doesNotMatch(renderPublic('reference','<script>'),/<script>/);
});
test('all referenced approved static assets exist locally and are nonempty',async()=>{
  const markup=['home','catalog','tools'].map(p=>renderPublic(p)).join('');
  for(const m of markup.matchAll(/src="([^"]+)"/g))assert.ok((await stat(new URL(m[1],import.meta.url))).size>0);
  assert.equal(publicGames.length,6);
  const css=await readFile(new URL('./public.css',import.meta.url),'utf8');
  assert.match(css,/align-items:stretch/);assert.match(css,/@media\(max-width:760px\)/);
});

 test("public current page has semantic state and mobile home includes approved compact copy",()=>{
  assert.match(renderPublic("catalog"),/href="#\/catalog" aria-current="page"/);
  assert.match(renderPublic("home"),/Publish your mobile game on AZCADE for Seeker/);
  assert.match(renderPublic("reference","setup"),/shared round-result example/);
 });
