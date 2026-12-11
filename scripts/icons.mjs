// Gera ícone e tela de abertura do app em resources/ (usado no build do GitHub)
import sharp from 'sharp';
import { mkdirSync } from 'fs';
mkdirSync('resources', { recursive: true });
const logo = '<circle cx="13" cy="4" r="3"/><circle cx="5" cy="21" r="3"/><circle cx="21" cy="21" r="3"/><circle cx="13" cy="14" r="2.4" fill="#3fd8cb"/><path d="M13 7v4.6M11.3 15.8 7 18.6M14.7 15.8 19 18.6"/>';
const svg = (W, k, bg = true) => {
  const o = (W - 26 * k) / 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${W}">${bg ? '<rect width="100%" height="100%" fill="#0c1015"/>' : ''}<g transform="translate(${o},${o}) scale(${k})" fill="none" stroke="#3fd8cb" stroke-width="1.8" stroke-linecap="round">${logo}</g></svg>`);
};
const out = [
  ['icon.png', svg(1024, 26)],
  ['icon-foreground.png', svg(1024, 22, false)],
  ['icon-background.png', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="100%" height="100%" fill="#0c1015"/></svg>')],
  ['splash.png', svg(2732, 30)],
  ['splash-dark.png', svg(2732, 30)]
];
for (const [n, b] of out) await sharp(b).png().toFile('resources/' + n);
console.log('ícones gerados');
