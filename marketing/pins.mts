// Draws the pins in pins.json as 1000 x 1500 pictures in marketing/out/pins. Run printables.mts first.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { C, browser, css, escape as e, image, mascot } from './brand.mjs';

type Pin = { id: string; title: string; text?: string; sheet?: string; list?: string[]; quote?: string; caption: string; path: string };
const pins: Pin[] = JSON.parse(readFileSync('marketing/pins.json', 'utf8'));
const sheets = '../craftfolio-web/public/printables';
const out = 'marketing/out/pins';

const middle = (p: Pin) => {
  if (p.sheet) {
    const file = `${sheets}/${p.sheet}.png`;
    if (!existsSync(file)) throw new Error(`Run printables.mts first: ${file} is missing`);
    return `<img class="sheet" src="${image(file)}">`;
  }
  if (p.list) return `<ul>${p.list.map((x) => `<li><i></i>${e(x)}</li>`).join('')}</ul>`;
  return `<div class="ask"><div class="bubble">${e(p.quote!)}</div><img src="${mascot('neutral')}"></div>`;
};
const html = (p: Pin) => `<!doctype html><style>${css}
body{--s:26px;width:1000px;height:1500px;overflow:hidden;display:flex;flex-direction:column}
.lav{padding:70px 80px 56px}h1{font-size:82px;line-height:1.08;text-wrap:balance}.lav p{font-size:37px;line-height:1.35;margin-top:22px;text-wrap:balance}
main{flex:1;min-height:0;padding:84px 80px 0;display:flex;flex-direction:column;overflow:hidden}
.sheet{width:760px;margin:0 auto;transform:rotate(-2deg);border:2px solid ${C.border};border-radius:10px}
ul{list-style:none;display:flex;flex-direction:column;flex:1;justify-content:space-evenly}li{display:flex;align-items:center;gap:32px;font-size:46px;line-height:1.25}
li i{flex:none;width:52px;height:52px;border:5px solid ${C.primary};border-radius:15px;background:#fff}
.ask{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:50px}.ask img{width:400px}
.bubble{background:#fff;border:3px solid ${C.border};border-radius:60px;padding:50px 60px;font:600 70px/1.15 Fredoka;text-align:center;text-wrap:balance}
footer{position:relative;background:${C.background};padding:34px 80px 42px;display:flex;justify-content:space-between;align-items:center;font-size:32px;color:${C.textSecondary}}
.tag{font-size:36px;padding:14px 32px 14px 20px;border-radius:40px 14px 14px 40px;gap:18px}.tag i{width:22px;height:22px;border-width:4px}
</style><body><div class="lav"><h1>${e(p.title)}</h1>${p.text ? `<p>${e(p.text)}</p>` : ''}</div><main>${middle(p)}</main>
<footer><span class="tag"><i></i>Craftfolio</span><span>getcraftfolio.com</span></footer></body>`;

mkdirSync(out, { recursive: true });
const b = await browser();
const page = await b.newPage({ viewport: { width: 1000, height: 1500 } });
for (const p of pins) {
  await page.setContent(html(p));
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}/${p.id}.png` });
}
await b.close();
console.log(`${pins.length} pins in ${out}`);
