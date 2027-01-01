// Run npm run generate:icons after changing the header logo or its colors.
import { writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { Logo } from '../apps/web/src/components/logo.tsx';

const save = (name, data) => writeFile(new URL('../apps/web/public/' + name, import.meta.url), data);
const logo = renderToStaticMarkup(createElement(Logo));
function icon(radius, scale = 1) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="512" height="512">
  <rect width="24" height="24" rx="${radius}" fill="#173e54"/>
  <g transform="translate(12 12) scale(${scale}) translate(-12 -12)">${logo}</g>
</svg>
`;
}
const png = (svg, size) => sharp(Buffer.from(svg)).resize(size).png().toBuffer();

const favicon = icon(5);
await save('icon.svg', favicon);
const bitmap = await png(favicon, 32);
await save('favicon-32.png', bitmap);
// Single PNG entry for clients requesting /favicon.ico directly.
const header = Buffer.from([0, 0, 1, 0, 1, 0, 32, 32, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
header.writeUInt32LE(bitmap.length, 14);
await save('favicon.ico', Buffer.concat([header, bitmap]));
await save('apple-touch-icon.png', await png(icon(0), 180));
for (const size of [192, 512]) await save(`icon-${size}.png`, await png(favicon, size));
// Leave the entire mark inside the central 80% diameter safe area for Android launchers.
await save('maskable-512.png', await png(icon(0, 0.9), 512));
