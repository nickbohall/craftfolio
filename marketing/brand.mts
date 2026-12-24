// The shared look for printables and pins: the app's fonts, colors, scallop edge and gift tag.
import { existsSync, readFileSync } from 'node:fs';
import { Colors as C } from '../src/constants/colors';

const browsers = 'G:\\programming\\tools\\ms-playwright';
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(browsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;

const data = (path: string, type: string) => `data:${type};base64,${readFileSync(path).toString('base64')}`;
const font = (family: string, weight: number, file: string) =>
  `@font-face{font-family:${family};font-weight:${weight};src:url(${data(`node_modules/@expo-google-fonts/${file}`, 'font/ttf')})}`;

export const image = (file: string) => data(file, 'image/png');
export const mascot = (mood: 'happy' | 'neutral' = 'happy') => image(`assets/images/mascot-${mood}.png`);
export const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export const css = `
${font('Fredoka', 600, 'fredoka/600SemiBold/Fredoka_600SemiBold.ttf')}
${font('Figtree', 400, 'figtree/400Regular/Figtree_400Regular.ttf')}
${font('Figtree', 600, 'figtree/600SemiBold/Figtree_600SemiBold.ttf')}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Figtree;color:${C.text};background:${C.background};-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,b.t{font-family:Fredoka;font-weight:600}
.lav{background:${C.primaryLight};color:${C.onLavender};position:relative}
.lav::after{content:'';position:absolute;left:0;right:0;top:100%;height:var(--s);background:radial-gradient(circle at var(--s) 0,${C.primaryLight} calc(var(--s) - .5px),transparent var(--s)) 0 0/calc(var(--s)*2) var(--s) repeat-x}
.tag{display:inline-flex;align-items:center;background:${C.primaryLight};color:${C.onLavender};font-family:Fredoka;font-weight:600;transform:rotate(-2deg)}
.tag i{border-radius:50%;background:${C.background};border:solid ${C.primary};flex:none}
`;

export async function browser() {
  const { chromium } = await import('@playwright/test');
  return chromium.launch();
}
export { C };
