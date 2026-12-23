// Drawn stand-ins for craft photos, so tests need no image files or network.
const PALETTES = [
  ['#e9d8c4', '#b8584a', '#e0a458', '#5b7b6f'], ['#dfe3ea', '#6c7a9c', '#f2efe9', '#8f9bb8'],
  ['#f3ece2', '#c8553d', '#588157', '#e9b44c'], ['#1f4e79', '#e9b44c', '#7fb069', '#c8553d'],
  ['#e8e2d8', '#a7937b', '#6b5b4b', '#cbbba5'], ['#f0e6ef', '#8c5e8a', '#3d5a6c', '#d9a5b3'],
  ['#e6f0ee', '#e07a5f', '#81b29a', '#f2cc8f'], ['#d8cbb8', '#7a6a53', '#efe7da', '#a44a3f'],
];
export const PHOTO_COUNT = PALETTES.length;

export function photoSvg(n: number): string {
  const i = ((n % PHOTO_COUNT) + PHOTO_COUNT) % PHOTO_COUNT;
  const [bg, a, b, c] = PALETTES[i];
  const col = (k: number) => [a, b, c][((k % 3) + 3) % 3];
  let art = '';
  if (i % 4 === 0) { // granny squares
    for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) for (let r = 0; r < 4; r++)
      art += `<rect x="${x * 200 + 10 + r * 24}" y="${y * 200 + 10 + r * 24}" width="${180 - r * 48}" height="${180 - r * 48}" rx="14" fill="${r % 2 ? bg : col(x + y + r)}" stroke="#0002" stroke-dasharray="7 5" stroke-width="3"/>`;
  } else if (i % 4 === 1) { // knit stitches
    for (let y = -1; y < 27; y++) for (let x = 0; x < 15; x++)
      art += `<path d="M${x * 40} ${y * 30}l20 26l20-26v16l-20 26l-20-26z" fill="${y % 9 < 5 ? a : col(y)}" opacity="${0.82 + ((x * 7 + y * 3) % 5) * 0.04}"/>`;
  } else if (i % 4 === 2) { // embroidery hoop
    art = `<circle cx="300" cy="400" r="255" fill="#fffaf2" stroke="#b98b5e" stroke-width="26"/>`;
    for (let f = 0; f < 3; f++) for (let k = 0; k < 10; k++)
      art += `<ellipse cx="${200 + f * 100}" cy="${330 + (f % 2) * 110}" rx="15" ry="58" fill="${col(f)}" opacity=".9" transform="rotate(${k * 36} ${200 + f * 100} ${330 + (f % 2) * 110}) translate(0 -36)"/>`;
  } else { // cross stitch
    for (let y = 0; y < 27; y++) for (let x = 0; x < 20; x++) {
      const d = Math.hypot(x - 9.5, y - 13);
      if (d < 9 && (x + y) % 7) art += `<path d="M${x * 30 + 3} ${y * 30 + 3}l24 24m0-24l-24 24" stroke="${col(Math.floor(d / 2.5))}" stroke-width="7" stroke-linecap="round"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800" preserveAspectRatio="xMidYMid slice"><rect width="600" height="800" fill="${bg}"/>${art}</svg>`;
}
