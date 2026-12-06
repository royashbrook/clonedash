import test from 'node:test';
import assert from 'node:assert/strict';
import { object, validateLevel, createState, step, tintOf, destination } from '../src/engine.ts';
import { encodeLevel, decodeLevel, portableLevel } from '../src/transfer.ts';
import { readSave, storeDraft } from '../src/library.ts';
import { encodeBackup, decodeBackup } from '../src/backup.ts';
import { emptyStore } from '../src/skin.ts';

const trail = (...objects) => ({name:'Groups', length:40, objects});
const block = (fields,x=12) => ({...object('block',x,2),noTouch:true,...fields});
const trigger = (type,fields) => ({...object(type,3,0),...fields});
const rawCode = (version,l) => version + '.0' + Buffer.from(JSON.stringify(l)).toString('base64url');

test('each membership targets the same object once in play and in the teleport preview', () => {
  const l = trail(block({groups:[3,7]}), block({group:7},16), block({group:8},18),
    trigger('move-trigger',{target:7,moveY:1}), trigger('color-trigger',{target:3,color:'#ff0000'}));
  const s = createState(l);
  for (let i=0;i<100;i++) step(s,false);
  assert.deepEqual(s.level.objects.slice(0,3).map(o=>o.y), [3,3,2]);
  assert.deepEqual([...tintOf(s.fx,0,s.time)], [255,0,0,1]);
  assert.equal(tintOf(s.fx,1,s.time),null);
  for (const id of [3,7]) {
    assert.deepEqual(destination(l,id),[12,2]);
    assert.deepEqual(destination(s.level,id,s.fx.groups),[12,3]);
  }
});

test('follow uses all memberships of its anchor for ordering and cycle rejection', () => {
  const follow=(target,leader)=>trigger('follow-trigger',{target,...(leader && {leader})});
  const s=createState(trail(block({groups:[1,9]}),block({group:2},20),
    follow(2,9),follow(1),follow(1,2),follow(1,9)));
  for (let i=0;i<100;i++) step(s,false);
  const [a,b]=s.level.objects;
  assert.ok(a.x>13);
  assert.ok(Math.abs(b.x-a.x-8)<1e-7);
  assert.deepEqual([...s.fx.follows.keys()],[1,2]);
});

test('multiple IDs survive share and backup; absent or single IDs keep the old encoding',async()=>{
  const l={...trail(block({groups:[99,1]})),groundColor:'#ffaa00'};
  const code=await encodeLevel(l);
  assert.match(code,/^cdl7\./);
  assert.deepEqual(await decodeLevel(code),portableLevel(l));
  for (let n=1;n<=6;n++) await assert.rejects(()=>decodeLevel(rawCode('cdl'+n,l)),/Invalid level code/);
  const single=trail(block({group:3}));
  await assert.rejects(()=>decodeLevel(rawCode('cdl7',single)),/Invalid level code/);
  assert.match(await encodeLevel(single),/^cdl1\./);
  const game=readSave(null,1);
  storeDraft(game,l);
  const saved=await encodeBackup({game,skins:emptyStore()},1);
  assert.deepEqual((await decodeBackup(saved,1)).game.draft.objects[0].groups,[99,1]);
});

test('group lists are bounded, unique, and never coexist with the legacy field',()=>{
  for(const groups of [[],[1],[1,1],[0,2],[1,100],[1,1.5],['2',3],null,{},'1,2',Array(100).fill(1)])
    assert.throws(()=>validateLevel(trail(block({groups}))),/group/);
  assert.throws(()=>validateLevel(trail(block({group:3,groups:[3,4]}))),/group/);
  assert.throws(()=>validateLevel(trail(trigger('move-trigger',{groups:[3,4]}))),/group/);
});

test('a dotted sign keeps its lettering and both group ids when shared or backed up',async()=>{
  const sign={...object('text',8,2),text:'Go!',lettering:'dots',groups:[2,5]};
  const l=trail(sign);
  const code=await encodeLevel(l);
  assert.match(code,/^cdl7\./);
  assert.deepEqual((await decodeLevel(code)).objects[0],sign);
  const game=readSave(null,1);
  storeDraft(game,l);
  const copy=await decodeBackup(await encodeBackup({game,skins:emptyStore()},1),1);
  assert.deepEqual(copy.game.draft.objects[0],sign);
});
