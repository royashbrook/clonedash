import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { object, validateLevel, STEP } from '../src/engine.ts';
import { LEVELS } from '../src/levels.ts';
import { Run } from '../src/run.ts';
import { readSave, storeDraft, newLevel, selectLevel } from '../src/library.ts';
import { blankLoop } from '../src/loop.ts';
import { decodeLevel, encodeLevel, levelLink, portableLevel } from '../src/transfer.ts';
import { decodeBackup, encodeBackup } from '../src/backup.ts';
import { emptyStore } from '../src/skin.ts';
import { canvasLog } from './canvas-log.mjs';
import { readCatalog } from '../scripts/content.mjs';

// #172: a level's own background and ground colours, docs/level-colours.md. Drawing only; a level
// without them keeps every byte it had, and a level with them is cdl6, which older copies refuse.
const N = LEVELS.length;
// the copy of the game these colours were built on, as it really was
const BEFORE = '1dc6745054e94797a7fd9ac461419371adfbc1d2';
async function sourceAt(sha) {
  const dir = await mkdtemp(join(tmpdir(), `cube-${sha.slice(0, 7)}-`));
  await writeFile(join(dir, 'src.tar'), execFileSync('git', ['archive', '--format=tar', sha, 'src']));
  execFileSync('tar', ['-xf', join(dir, 'src.tar'), '-C', dir]);
  return join(dir, 'src');
}
const old = await sourceAt(BEFORE);
const before = {
  transfer: await import(join(old, 'transfer.ts')),
  backup: await import(join(old, 'backup.ts')),
  library: await import(join(old, 'library.ts')),
  render: await import(join(old, 'render.ts')),
};
const code = (prefix, data, compressed = false) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return prefix + (compressed ? '1' + deflateRawSync(bytes).toString('base64url') : '0' + bytes.toString('base64url'));
};

const tune = { ...blankLoop(), name: 'Level tune', notes: [[0], [], [12], [], [7], [], [3], []] };
const song = { name: 'Night drive', bpm: 120, sections: [{ loop: { ...blankLoop(), name: 'Intro' }, repeats: 1 }] };
const base = { name: 'Paint', length: 40, objects: [object('block', 6, 0), object('spike', 9, 0)] };
// one level for every prefix there was before colours
const OLD_KINDS = {
  cdl1: { ...base, song: 3, height: 9, note: 'hi', color: '#123456' },
  cdl2: { ...base, objects: [...base.objects, { ...object('grid', 12, 1), scaleX: 2, scaleY: 0.5 }] },
  cdl3: { ...base, loop: tune },
  cdl4: { ...base, startMode: 'door', startSpeed: 1.5, offMap: true },
  cdl5: { ...base, arrangement: song },
};
const PAINT = [{ backgroundColor: '#f4e1c1' }, { groundColor: '#2a0f3d' }, { backgroundColor: '#203040', groundColor: '#00ff88' }];

test('a level without colours keeps the exact code, prefix and save bytes the copy before made', async () => {
  for (const [prefix, level] of Object.entries(OLD_KINDS)) {
    const now = await encodeLevel(level);
    assert.equal(now, await before.transfer.encodeLevel(level), prefix);
    assert.ok(now.startsWith(prefix + '.'), `${prefix}: ${now.slice(0, 5)}`);
    assert.deepEqual(await decodeLevel(now), await before.transfer.decodeLevel(now), prefix);
    assert.equal(levelLink(now, 'https://x.test/'), before.transfer.levelLink(now, 'https://x.test/'));
    // raw and compressed codes made elsewhere read the same as they did
    for (const compressed of [true, false]) {
      const raw = code(prefix + '.', portableLevel(level), compressed);
      assert.deepEqual(await decodeLevel(raw), await before.transfer.decodeLevel(raw), prefix);
    }
    const game = readSave(null, N), was = before.library.readSave(null, N);
    storeDraft(game, level);
    before.library.storeDraft(was, level);
    assert.equal(JSON.stringify(game), JSON.stringify(was), `${prefix}: the save`);
    assert.equal(JSON.stringify(readSave(JSON.stringify(game), N)), JSON.stringify(before.library.readSave(JSON.stringify(was), N)));
    const saved = { game, skins: emptyStore() };
    assert.equal(await encodeBackup(saved, N), await before.backup.encodeBackup(saved, N), `${prefix}: the whole save`);
  }
});

test('a level with colours travels as cdl6, whatever else it uses, and comes back equal', async () => {
  for (const paint of PAINT)
    for (const [prefix, level] of Object.entries(OLD_KINDS)) {
      const painted = { ...level, ...paint },
        c = await encodeLevel(painted);
      assert.ok(c.startsWith('cdl6.'), `${prefix} ${c.slice(0, 5)}`);
      assert.deepEqual(await decodeLevel(c), portableLevel(painted));
      assert.deepEqual(await decodeLevel(levelLink(c, 'https://x.test/')), portableLevel(painted));
      for (const key of Object.keys(paint)) assert.equal(portableLevel(painted)[key], paint[key]);
      // and back without them, it is the old prefix again
      assert.ok((await encodeLevel(level)).startsWith(prefix + '.'));
    }
});

test('colours stay through the save, selection and a whole save', async () => {
  const save = readSave(null, N);
  const level = newLevel(save);
  storeDraft(save, { ...level, backgroundColor: '#f4e1c1', groundColor: '#2a0f3d' });
  const read = readSave(JSON.stringify(save), N);
  assert.equal(read.draft.backgroundColor, '#f4e1c1');
  assert.equal(read.draft.groundColor, '#2a0f3d');
  newLevel(read);
  assert.equal(selectLevel(read, 2).groundColor, '#2a0f3d');
  const backup = { game: readSave(JSON.stringify(read), N), skins: emptyStore() };
  assert.deepEqual(await decodeBackup(await encodeBackup(backup, N), N), backup);
});

test('an invalid colour is refused whole, by every reader', async () => {
  const bad = ['#ABCDEF', '#abc', '#abcdefa', 'red', 'url(evil)', ' #abcdef', '#abcdeg', '', null, 123, ['#abcdef'], { r: 1 }];
  for (const key of ['backgroundColor', 'groundColor'])
    for (const value of bad) {
      const level = { ...base, [key]: value }, what = `${key} ${JSON.stringify(value)}`;
      assert.throws(() => validateLevel(level), /settings/, what);
      await assert.rejects(() => encodeLevel(level), undefined, what);
      for (const compressed of [false, true])
        await assert.rejects(() => decodeLevel(code('cdl6.', level, compressed)), undefined, what);
      const stored = readSave(null, N);
      stored.draft = level;
      assert.throws(() => readSave(JSON.stringify(stored), N), undefined, what);
      stored.draft = base;
      stored.customLevels[0].level = level;
      assert.throws(() => readSave(JSON.stringify(stored), N), undefined, what);
      // a whole save that carries one is refused, and nothing in it is kept
      const raw = { v: 1, game: { ...readSave(null, N), draft: level }, skins: emptyStore() };
      await assert.rejects(() => decodeBackup(code('cdb1.', raw), N), /damaged/, what);
    }
});

test('each prefix means one thing: colours only under cdl6, and cdl6 always has one', async () => {
  for (const compressed of [false, true]) {
    for (const [prefix, level] of Object.entries(OLD_KINDS))
      for (const paint of PAINT)
        await assert.rejects(() => decodeLevel(code(prefix + '.', { ...portableLevel(level), ...paint }, compressed)), /Invalid level code/, prefix);
    for (const level of Object.values(OLD_KINDS))
      await assert.rejects(() => decodeLevel(code('cdl6.', portableLevel(level), compressed)), /Invalid level code/);
  }
});

test('the copy before colours refuses a cdl6 code, link and whole save instead of dropping them', async () => {
  for (const paint of PAINT) {
    const c = await encodeLevel({ ...base, ...paint });
    await assert.rejects(() => before.transfer.decodeLevel(c), /level code or link/);
    await assert.rejects(() => before.transfer.decodeLevel(levelLink(c, 'https://x.test/')), /level code or link/);
    for (const compressed of [false, true])
      await assert.rejects(() => before.transfer.decodeLevel(code('cdl6.', portableLevel({ ...base, ...paint }), compressed)), /level code or link/);
    const game = readSave(null, N);
    storeDraft(game, { ...base, ...paint });
    const saved = await encodeBackup({ game, skins: emptyStore() }, N);
    await assert.rejects(() => before.backup.decodeBackup(saved, N), /newer Cube Dash/);
  }
  // why: shown colours inside an older prefix, that copy would quietly drop them
  const smuggled = await before.transfer.decodeLevel(code('cdl1.', { ...portableLevel(base), groundColor: '#2a0f3d' }));
  assert.equal(smuggled.groundColor, undefined);
});

test('a published level file reads its colours, and one with a bad colour stops the content build', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dash-colours-')), dir = join(root, 'content/levels/challenger');
  await mkdir(dir, { recursive: true });
  const painted = { ...base, backgroundColor: '#f4e1c1', groundColor: '#2a0f3d' };
  await writeFile(join(dir, '0031-paint.cdl'), await encodeLevel(painted));
  assert.deepEqual((await readCatalog(root)).levels, [portableLevel(painted)]);
  await writeFile(join(dir, '0031-paint.cdl'), code('cdl6.', { ...portableLevel(painted), groundColor: '#2A0F3D' }));
  await assert.rejects(readCatalog(root), /0031-paint.cdl/);
  await rm(root, { recursive: true, force: true });
  // the trails published now read and re-encode exactly as before
  const shelf = 'content/levels/challenger', files = await readdir(shelf);
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = (await readFile(join(shelf, file), 'utf8')).trim(), level = await decodeLevel(text);
    assert.deepEqual(level, await before.transfer.decodeLevel(text), file);
    assert.equal(await encodeLevel(level), await before.transfer.encodeLevel(level), file);
  }
});

const frame = (s) => [s.x, s.y, s.vy, s.mode, s.gravity, s.speed, s.wall, s.dash, s.grounded, s.status, s.time, s.touchingPortals.join(), s.usedRings.join()];
test('colours are drawing only: a painted level plays frame for frame like the same level without them', () => {
  let frames = 0;
  for (const level of LEVELS.slice(0, 6)) {
    const runs = [new Run(level), new Run({ ...level, backgroundColor: '#f4e1c1', groundColor: '#2a0f3d' })];
    let s = 713;
    for (let i = 0; i < 4000; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      for (const run of runs) s % 9 < 3 ? run.press() : run.release();
      const [a, b] = runs.map((run) => run.advance(STEP));
      assert.deepEqual(b, a);
      assert.deepEqual(frame(runs[1].state), frame(runs[0].state), `${level.name} frame ${i}`);
      frames++;
      if (runs[0].state.status === 'complete') break;
    }
    const { level: _a, ...one } = runs[0].state, { level: _b, ...two } = runs[1].state;
    assert.deepEqual(two, one);
  }
  assert.ok(frames > 5000, `${frames} frames`);
});

test('unset colours draw exactly what the copy before drew, in play and in the editor', () => {
  for (const level of [LEVELS[0], LEVELS[3], OLD_KINDS.cdl4, { ...base, height: 12 }]) {
    const state = new Run(level).state;
    for (const options of [
      { level, state, camera: 5, cameraY: 1, showCeiling: true, reduced: true },
      { level, state: null, editing: true, camera: 2, areaTop: 60, areaBottom: 800 },
    ])
      assert.deepEqual(canvasLog(options).log, canvasLog(options, before.render.render).log, level.name);
  }
});

test('a set background is a plain fill, a set ground fills the ground and the ceiling band; light ones get dark lines', () => {
  const first = (log, at) => log.findIndex((c, i) => i >= at && c[0] === 'fillRect');
  const draw = (paint, editing = false) =>
    canvasLog({ level: { ...base, ...paint }, state: editing ? null : new Run({ ...base, ...paint }).state, editing, showCeiling: true, reduced: true, areaTop: 60, areaBottom: 400 }).log;
  // the background is what the first fillRect paints (pieces may draw gradients of their own later)
  const backdrop = (log) => log.slice(0, first(log, 0));
  const plain = draw({});
  assert.ok(backdrop(plain).some((c) => c[0] === 'createLinearGradient'));
  assert.ok(plain.some((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === '#ffffff09'));
  for (const editing of [false, true]) {
    const light = draw({ backgroundColor: '#f4e1c1', groundColor: '#2a0f3d' }, editing);
    assert.equal(backdrop(light).some((c) => c[0] === 'createLinearGradient'), false);
    const fill = light.findIndex((c) => c[0] === 'set' && c[1] === 'fillStyle');
    assert.equal(light[fill][2], '#f4e1c1');
    assert.equal(light[first(light, fill)][1], 0, 'the background fills the whole canvas first');
    assert.ok(light.some((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === '#00000012'));
    assert.equal(light.some((c) => c[0] === 'set' && c[2] === '#0a111c'), false, 'no original ground or ceiling band left');
    const grounds = light.flatMap((c, i) => (c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#2a0f3d' ? [light[first(light, i)]] : []));
    assert.equal(grounds.length, 2, 'the ground and the ceiling band');
    assert.equal(grounds[1][4], 12, 'the ceiling band');
    if (editing) assert.ok(light.some((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === '#00000030'));
  }
  const dark = draw({ backgroundColor: '#203040' });
  assert.ok(dark.some((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === '#ffffff09'));
  assert.ok(dark.some((c) => c[0] === 'set' && c[1] === 'fillStyle' && c[2] === '#0a111c'), 'an unset ground is the original');
});
