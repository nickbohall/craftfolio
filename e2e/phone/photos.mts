// Turns the drawn sample photos into JPEGs, which Android can show and the photo picker can offer.
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { photoSvg, PHOTO_COUNT } from '../photos';

const browsers = 'G:\\programming\\tools\\ms-playwright';
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(browsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;

const dir = join('e2e', '.tmp', 'photos');
mkdirSync(dir, { recursive: true });
const { chromium } = await import('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 800 }, deviceScaleFactor: 2 });
for (let n = 0; n < PHOTO_COUNT; n++) {
  await page.setContent(`<style>body{margin:0}</style>${photoSvg(n)}`);
  await page.screenshot({ path: join(dir, `${n}.jpg`), type: 'jpeg', quality: 88 });
}
await browser.close();
console.log(`${PHOTO_COUNT} sample photos in ${dir}`);
