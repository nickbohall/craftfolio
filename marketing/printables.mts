// Makes the free printable sheets: a PDF to download and a picture of each.
//   npx tsx marketing/printables.mts [folder]    default: ../craftfolio-web/public/printables
import { mkdirSync } from 'node:fs';
import { C, browser, css, mascot } from './brand.mjs';

const out = process.argv[2] ?? '../craftfolio-web/public/printables';
const line = (label: string, grow = 1) => `<div class="f" style="flex:${grow}"><span>${label}</span></div>`;
const row = (...f: string[]) => `<div class="r">${f.join('')}</div>`;
const times = (n: number, html: string) => html.repeat(n);

const SHEETS: Record<string, { title: string; text: string; body: string }> = {
  'handmade-gift-list': {
    title: 'Handmade gift list', text: 'Who it’s for, what you’re making, and when they need it.',
    body: `<table><colgroup><col style="width:21%"><col style="width:29%"><col style="width:27%"><col style="width:14%"><col></colgroup>
      <tr><th>Made for</th><th>What I’m making</th><th>Size and colors they like</th><th>Need it by</th><th>Given</th></tr>
      ${times(15, '<tr><td></td><td></td><td></td><td></td><td><i class="box"></i></td></tr>')}</table>`,
  },
  'project-page': {
    title: 'Project page', text: 'One page for each thing you make, so you can make it again.',
    body: `<div class="top"><div class="photo">Photo or sketch</div><div class="side">${row(line('What I made'))}${row(line('Made for'))}${row(line('Started'), line('Finished'))}${row(line('Hours'), line('Size'))}${row(line('Pattern and designer'))}</div></div>
      <h2>What I used</h2>${times(3, row(line('Yarn, thread or fabric', 2.2), line('Color and lot', 1.4), line('Amount', 0.8)))}
      ${row(line('Needles or hook'), line('Gauge'))}
      <h2>What I’d do differently</h2>${times(6, '<div class="rule"></div>')}`,
  },
  'yarn-and-floss-samples': {
    title: 'Yarn and floss samples', text: 'Tape a strand to each card before the label goes missing.',
    body: `<div class="cards">${times(9, `<div class="card"><div class="strand">Tape a strand here</div>${line('Brand and name')}${line('Color')}${row(line('Number'), line('Lot'))}${row(line('Weight'), line('Left'))}</div>`)}</div>`,
  },
};

const page = (s: (typeof SHEETS)[string]) => `<!doctype html><html lang="en"><title>${s.title}</title><style>${css}
@page{size:8.5in 11in;margin:0}
body{--s:.11in;width:8.5in;height:11in;display:flex;flex-direction:column;background:#fff}
header{display:flex;align-items:center;gap:.18in;padding:.28in .55in .2in}
header img{width:.8in}h1{font-size:28pt;line-height:1.1}header p{font-size:11.5pt;margin-top:.03in}
main{flex:1;padding:.36in .55in 0;display:flex;flex-direction:column}
table{width:100%;height:100%;border-collapse:collapse;table-layout:fixed}
th{font:600 10.5pt Figtree;text-align:left;padding:0 .08in .07in;height:.3in;vertical-align:bottom}
td{border-top:1px solid ${C.borderStrong};border-left:1px solid ${C.border};text-align:center}td:first-child{border-left:0}
tr:last-child td{border-bottom:1px solid ${C.borderStrong}}
.box{display:inline-block;width:.2in;height:.2in;border:1.3px solid ${C.primary};border-radius:.05in}
.r{display:flex;gap:.22in}.f{border-bottom:1px solid ${C.borderStrong};height:.5in;min-width:0}.f span{font-size:9pt;color:${C.textSecondary}}
.r+.r{margin-top:.1in}
.top{display:flex;gap:.35in}.photo{width:3.1in;border:1.3px dashed ${C.borderStrong};border-radius:.18in;display:flex;align-items:center;justify-content:center;color:${C.textSecondary};font-size:10.5pt}.side{flex:1}
h2{font-size:15pt;color:${C.primary};margin:.24in 0 .06in}.rule{border-bottom:1px solid ${C.borderStrong};height:.34in}
.cards{flex:1;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:.24in}
.card{border:1.3px solid ${C.borderStrong};border-radius:.18in;padding:.14in;display:flex;flex-direction:column;justify-content:space-between}
.card .f{height:.38in;flex:none}.card .r{gap:.12in}.card .r .f{flex:1!important}.card .r+.r{margin:0}
.strand{height:.62in;border:1.3px dashed ${C.primaryLight};border-radius:.1in;display:flex;align-items:center;justify-content:center;font-size:9pt;color:${C.textSecondary}}
footer{padding:.22in .55in .3in;font-size:9.5pt;color:${C.textSecondary}}
</style><body><header class="lav"><img src="${mascot()}" alt=""><div><h1>${s.title}</h1><p>${s.text}</p></div></header>
<main>${s.body}</main><footer>Free from Craftfolio, the journal for things you make by hand. getcraftfolio.com</footer></body></html>`;

mkdirSync(out, { recursive: true });
const b = await browser();
const p = await b.newPage({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 1.5 });
for (const [name, sheet] of Object.entries(SHEETS)) {
  await p.setContent(page(sheet));
  await p.evaluate(() => document.fonts.ready);
  if (await p.evaluate(() => document.documentElement.scrollHeight > 1057)) throw new Error(`${name} does not fit on one page`);
  await p.pdf({ path: `${out}/${name}.pdf`, preferCSSPageSize: true, printBackground: true });
  await p.screenshot({ path: `${out}/${name}.png` });
}
await b.close();
console.log(`${Object.keys(SHEETS).length} sheets in ${out}`);
