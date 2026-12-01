import { test, expect } from './quiet.mjs';

// #172, docs/level-colours.md: a level's own background and ground colours, set in LEVEL SETTINGS
const BACK = [0xf4, 0xe1, 0xc1], GROUND = [0x2a, 0x0f, 0x3d], ORIGINAL_GROUND = [0x0a, 0x11, 0x1c];
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);

// the colour most of a band of the canvas shows (lines, pieces and the player are the few)
// sky and ground are in a run, under the HUD and under the floor line; editor is the editor's
// ground, between its floor line and the controls
const most = (page, where) =>
  page.locator('#world').evaluate((canvas, where) => {
    const floor = where === 'editor'
      ? document.querySelector('.editor-controls').getBoundingClientRect().top - 18
      : innerHeight - Math.max(42, innerHeight * 0.16);
    const [top, bottom] = where === 'sky' ? [innerHeight * 0.45, innerHeight * 0.5]
      : where === 'ground' ? [floor + 4, innerHeight - 2] : [floor + 3, floor + 10];
    const ratio = canvas.width / innerWidth,
      y = Math.round(top * ratio),
      h = Math.max(1, Math.round((bottom - top) * ratio));
    const data = canvas.getContext('2d').getImageData(0, y, canvas.width, h).data,
      counts = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  }, where);

test('pick a background and a ground, keep them through a reload and a run, then reset to the original look', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');
  await page.locator('#editor-open').click();
  await page.getByRole('button', { name: 'LEVEL SETTINGS', exact: true }).click();
  const background = page.getByLabel('BACKGROUND', { exact: true }),
    groundPick = page.getByLabel('GROUND', { exact: true }),
    resetBack = page.getByRole('button', { name: 'RESET BACKGROUND', exact: true }),
    resetGround = page.getByRole('button', { name: 'RESET GROUND', exact: true });
  await expect(background).toHaveValue('#101825');
  await expect(groundPick).toHaveValue('#0a111c');
  await expect(resetBack).toBeDisabled();
  await expect(resetGround).toBeDisabled();
  const saved = () => page.evaluate(() => {
    const save = JSON.parse(localStorage.getItem('clonedash.v1'));
    return [save.draft, save.customLevels.find((e) => e.id === save.activeLevel).level];
  });
  await background.fill('#f4e1c1');
  await groundPick.fill('#2a0f3d');
  await expect.poll(async () => (await saved()).map((l) => [l.backgroundColor, l.groundColor]))
    .toEqual([['#f4e1c1', '#2a0f3d'], ['#f4e1c1', '#2a0f3d']]);
  // the level as it was before any colour: the same fields, in the same order
  const before = (await saved()).map(({ backgroundColor, groundColor, ...rest }) => rest);
  await expect(resetBack).toBeEnabled();

  await page.reload();
  await page.locator('#editor-open').click();
  await page.locator('#level-settings').click();
  await expect(background).toHaveValue('#f4e1c1');
  await expect(groundPick).toHaveValue('#2a0f3d');
  await page.locator('#sheet-close').click();
  // the editor draws them
  await expect.poll(async () => near(await most(page, 'editor'), GROUND)).toBe(true);
  // and so does a run
  await page.locator('#test-level').click();
  await expect.poll(async () => near(await most(page, 'sky'), BACK)).toBe(true);
  await expect.poll(async () => near(await most(page, 'ground'), GROUND)).toBe(true);

  await page.reload();
  await page.locator('#editor-open').click();
  await page.locator('#level-settings').click();
  await resetBack.click();
  await resetGround.click();
  await expect(background).toHaveValue('#101825');
  await expect(groundPick).toHaveValue('#0a111c');
  await expect(resetBack).toBeDisabled();
  // reset removes the fields, so the level is the bytes it was before any colour
  const after = await saved();
  for (const level of after) expect('backgroundColor' in level || 'groundColor' in level).toBe(false);
  expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  await page.locator('#sheet-close').click();
  await page.locator('#test-level').click();
  await expect.poll(async () => near(await most(page, 'ground'), ORIGINAL_GROUND)).toBe(true);
  // the original sky is the dark gradient again, nowhere near the light colour
  await expect.poll(async () => (await most(page, 'sky')).every((v) => v < 0x40)).toBe(true);
});
