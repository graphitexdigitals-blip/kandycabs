#!/usr/bin/env node
/**
 * Convert PNG/JPG images to WebP and (optionally) delete the originals.
 *
 *   node scripts/images/convert-to-webp.js <file-or-dir> [...more] [--replace] [--min-kb=10]
 *
 * --replace  delete the source file after a successful conversion
 * --min-kb   skip files smaller than this (default 10 KB; tiny icons gain little)
 *
 * Always skipped (must stay PNG/JPG):
 *   - Expo app icons / splash / favicon (assets/icon.png, adaptive-icon.png, splash.png, favicon.png)
 *   - Android mipmap / native resources
 *   - logos (the invoice PDF embeds PNG via pdf-lib, which cannot read WebP)
 *   - banner-* images (admins reference them by path, so renaming would break stored banners)
 *
 * After converting, update the code references (require(...) paths, '/images/...' strings)
 * from .png/.jpg to .webp. See docs/assets/images.md.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const minKb = Number((args.find((a) => a.startsWith('--min-kb=')) || '--min-kb=10').split('=')[1]);
const targets = args.filter((a) => !a.startsWith('--'));
if (targets.length === 0) {
  console.error('usage: node scripts/images/convert-to-webp.js <file-or-dir> [...] [--replace] [--min-kb=10]');
  process.exit(1);
}

const SKIP = [
  /\/assets\/(icon|adaptive-icon|splash|favicon)\.png$/,
  /\/(android|ios)\//,
  /\/mipmap-[^/]+\//,
  /(^|\/)(logo[^/]*|kandy[^/]*logo[^/]*|kc_[^/]*)\.(png|jpe?g)$/i,
  /\/banner-[^/]+$/,
];

const walk = (p) =>
  fs.statSync(p).isDirectory()
    ? fs.readdirSync(p).flatMap((f) => walk(path.join(p, f)))
    : [p];

(async () => {
  let before = 0;
  let after = 0;
  for (const file of targets.flatMap(walk)) {
    const rel = path.relative(process.cwd(), file);
    if (!/\.(png|jpe?g)$/i.test(file)) continue;
    if (SKIP.some((re) => re.test('/' + rel))) { console.log(`skip (protected)  ${rel}`); continue; }
    const size = fs.statSync(file).size;
    if (size < minKb * 1024) { console.log(`skip (<${minKb}KB)     ${rel}`); continue; }
    const out = file.replace(/\.(png|jpe?g)$/i, '.webp');
    const isPng = /\.png$/i.test(file);
    await sharp(file)
      .webp(isPng ? { quality: 85, alphaQuality: 90, effort: 6 } : { quality: 80, effort: 6 })
      .toFile(out);
    const outSize = fs.statSync(out).size;
    before += size;
    after += outSize;
    console.log(`${(size / 1024).toFixed(0).padStart(6)}K -> ${(outSize / 1024).toFixed(0).padStart(5)}K  ${rel}`);
    if (replace) fs.unlinkSync(file);
  }
  if (before) console.log(`\ntotal ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB`);
})();
