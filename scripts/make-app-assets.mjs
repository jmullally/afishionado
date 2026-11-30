// Renders the source images for the store apps' icons and splash screens into assets/,
// then: npx @capacitor/assets@4.0.0 generate
// Run: node scripts/make-app-assets.mjs
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const CREAM = "#f6f1e7";
const INK = "#13263a";
const tin = `
  <rect x="4" y="12" width="56" height="40" rx="14" fill="#1c6e72"/>
  <rect x="9" y="17" width="46" height="30" rx="10" fill="#e3a52a"/>
  <path d="M17 32c6-7 17-8 25-3l6-4v14l-6-4c-8 5-19 4-25-3z" fill="#13263a"/>
  <circle cx="22.5" cy="31" r="1.6" fill="#e3a52a"/>
  <circle cx="49" cy="22" r="3" fill="none" stroke="#13263a" stroke-width="2"/>`;

// The tin centred on a square canvas, drawn `fraction` of its width.
const square = (size, fraction, background) => {
  const scale = (size * fraction) / 64;
  const bg = background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : "";
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${bg}
    <g transform="translate(${size / 2} ${size / 2}) scale(${scale}) translate(-32 -32)">${tin}</g></svg>`);
};

await mkdir("assets", { recursive: true });
const out = [
  ["icon-only.png", square(1024, 0.8, CREAM)], // iOS draws its own rounded corners
  ["icon-foreground.png", square(1024, 0.55)], // Android adaptive icon: keep inside the safe zone
  ["icon-background.png", square(1024, 0, CREAM)],
  ["splash.png", square(2732, 0.16, CREAM)],
  ["splash-dark.png", square(2732, 0.16, INK)],
];
for (const [name, svg] of out) {
  await sharp(svg).png().toFile(`assets/${name}`);
  console.log("wrote assets/" + name);
}
