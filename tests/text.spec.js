import { test, expect } from './quiet.mjs';

test('place a sign, edit its words and see each lettering design on the board', async ({page}) => {
  await page.goto('/');
  await page.locator('#editor-open').click();
  await page.getByRole('tab', {name:'DECOR'}).click();
  await page.getByRole('button', {name:'Aa TEXT'}).click();
  const {unit, floor} = await page.evaluate(() => {
    const top = document.querySelector('.editor-head').getBoundingClientRect().bottom;
    const floor = document.querySelector('.editor-controls').getBoundingClientRect().top - 18;
    return {floor,unit:Math.max(12, Math.min((floor-top-14)/7, innerWidth/13.5, 82))};
  });
  await page.mouse.click(unit*5.1, floor-2.4*unit);
  await expect(page.locator('#selection')).toContainText('TEXT');
  const ink = () => page.evaluate(({floor,unit}) => {
    const canvas = document.querySelector('canvas');
    const ratio = canvas.width/canvas.clientWidth;
    const box = [5*unit+.2*unit, floor-2.8*unit, 2.6*unit, .6*unit].map(n => Math.floor(n*ratio));
    const {data} = canvas.getContext('2d').getImageData(...box);
    let count = 0;
    for (let i=0;i<data.length;i+=4) if (data[i]>210 && data[i+1]>210 && data[i+2]>210) count++;
    return count;
  }, {floor,unit});
  const paints = {};
  for (const style of ['plain','dots','cursive']) {
    await page.locator('#edit-object').click();
    await page.getByLabel('Text', {exact:true}).fill('WWWWWW');
    await page.getByLabel('Lettering').selectOption(style);
    await page.getByRole('button', {name:'DONE', exact:true}).click();
    await expect.poll(ink).toBeGreaterThan(0);
    if (style === 'dots') await expect.poll(ink).toBeLessThan(paints.plain*0.8);
    if (style === 'cursive') {
      await expect.poll(ink).not.toBe(paints.dots);
      await expect.poll(ink).not.toBe(paints.plain);
    }
    paints[style] = await ink();
  }
  await page.reload();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('clonedash.v1')).draft.objects[0])).toMatchObject({type:'text',text:'WWWWWW',lettering:'cursive',noTouch:true});
});
