import test from 'node:test';
import assert from 'node:assert/strict';
import { object, validateLevel, createState, step, TEXT_LIMIT } from '../src/engine.ts';
const level = (o) => ({ name:'Sign', length:40, objects:[o] });

test('a fresh sign never catches a passing player; no touch can be switched off explicitly', () => {
  const sign = object('text', 4, 0);
  assert.equal(sign.noTouch, true);
  for (const [o, result] of [[sign, 'playing'], [{...sign, noTouch:undefined}, 'dead']]) {
    const player = createState(validateLevel(level(o)));
    for (let i = 0; i < 120; i++) step(player, false);
    assert.equal(player.status, result);
    if (result === 'playing') assert.ok(player.x > 6);
  }
});
test('only signs carry a short, printable line and one known design', () => {
  const sign = object('text', 5);
  for (const value of [42, null, '', '   ', 'a\nb', 'a\u0000b', 'a\u0085b', 'a\u2028b', 'a\u2029b', 'a'.repeat(TEXT_LIMIT+1)])
    assert.throws(() => validateLevel(level({...sign,text:value})), /single line/);
  assert.throws(() => validateLevel(level({...sign,lettering:'bogus'})), /style/);
  assert.throws(() => validateLevel(level({...object('block', 5),text:'no'})), /Only text/);
});
