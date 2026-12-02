const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

async function main() {
  const root = path.join(__dirname, '..');
  const kandyLogoTs = fs.readFileSync(path.join(root, 'apps', 'customer-app', 'constants', 'kandyLogo.ts'), 'utf8');
  const match = kandyLogoTs.match(/base64,([A-Za-z0-9+/=]+)/);
  if (!match) throw new Error('Cannot find base64 logo in kandyLogo.ts');
  const logoBuf = Buffer.from(match[1], 'base64');

  const taglinePath = path.join(root, 'apps', 'customer-app', 'assets', 'your_journey_tagline.png');
  const badgePath = path.join(root, 'apps', 'customer-app', 'assets', 'trusted_travel_badge.png');

  // 1. Logo resized to width 430 (compact logo)
  const resizedLogo = await sharp(logoBuf).resize({ width: 430 }).toBuffer();
  const logoMeta = await sharp(resizedLogo).metadata();

  // 2. Tagline resized to width 760 (balanced readable content below logo)
  const resizedTagline = await sharp(taglinePath).resize({ width: 760 }).toBuffer();
  const taglineMeta = await sharp(resizedTagline).metadata();

  // 3. Badge resized to width 660 (balanced badge below tagline)
  const resizedBadge = await sharp(badgePath).resize({ width: 660 }).toBuffer();
  const badgeMeta = await sharp(resizedBadge).metadata();

  console.log('Logo:', logoMeta.width, 'x', logoMeta.height);
  console.log('Tagline:', taglineMeta.width, 'x', taglineMeta.height);
  console.log('Badge:', badgeMeta.width, 'x', badgeMeta.height);

  const pad1 = 22; // balanced padding between logo and tagline
  const pad2 = 24; // balanced padding between tagline and badge

  const totalHeight = logoMeta.height + pad1 + taglineMeta.height + pad2 + badgeMeta.height;
  const canvasWidth = 1284;
  const canvasHeight = 2778;

  const logoTop = Math.round((canvasHeight - totalHeight) / 2);
  const logoLeft = Math.round((canvasWidth - logoMeta.width) / 2);

  const taglineTop = logoTop + logoMeta.height + pad1;
  const taglineLeft = Math.round((canvasWidth - taglineMeta.width) / 2);

  const badgeTop = taglineTop + taglineMeta.height + pad2;
  const badgeLeft = Math.round((canvasWidth - badgeMeta.width) / 2);

  console.log({ totalHeight, logoTop, taglineTop, badgeTop });

  // Generate full 1284x2778 splash.png
  const splashPath = path.join(root, 'apps', 'customer-app', 'assets', 'splash.png');
  await sharp({
    create: {
      width: canvasWidth,
      height: canvasHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite([
      { input: resizedLogo, top: logoTop, left: logoLeft },
      { input: resizedTagline, top: taglineTop, left: taglineLeft },
      { input: resizedBadge, top: badgeTop, left: badgeLeft },
    ])
    .png()
    .toFile(splashPath);

  console.log('Generated apps/customer-app/assets/splash.png');

  // Also create compact lockup (minimal padding so Android gravity=center draws at ~310dp wide)
  const lockupWidth = Math.max(logoMeta.width, taglineMeta.width, badgeMeta.width);
  const lockupHeight = totalHeight;
  const lockupLogoTop = 0;
  const lockupLogoLeft = Math.round((lockupWidth - logoMeta.width) / 2);
  const lockupTaglineTop = lockupLogoTop + logoMeta.height + pad1;
  const lockupTaglineLeft = Math.round((lockupWidth - taglineMeta.width) / 2);
  const lockupBadgeTop = lockupTaglineTop + taglineMeta.height + pad2;
  const lockupBadgeLeft = Math.round((lockupWidth - badgeMeta.width) / 2);

  const lockupBuf = await sharp({
    create: {
      width: lockupWidth,
      height: lockupHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  })
    .composite([
      { input: resizedLogo, top: lockupLogoTop, left: lockupLogoLeft },
      { input: resizedTagline, top: lockupTaglineTop, left: lockupTaglineLeft },
      { input: resizedBadge, top: lockupBadgeTop, left: lockupBadgeLeft },
    ])
    .png()
    .toBuffer();

  // Target ~260dp wide on screen across all Android screen densities
  const densities = [
    { name: 'drawable-mdpi', width: 260 },
    { name: 'drawable-hdpi', width: 390 },
    { name: 'drawable-xhdpi', width: 520 },
    { name: 'drawable-xxhdpi', width: 780 },
    { name: 'drawable-xxxhdpi', width: 1040 },
  ].map((d) => ({
    ...d,
    height: Math.round((d.width * lockupHeight) / lockupWidth),
  }));

  const resBase = path.join(root, 'apps', 'customer-app', 'android', 'app', 'src', 'main', 'res');
  for (const d of densities) {
    const outFolder = path.join(resBase, d.name);
    if (!fs.existsSync(outFolder)) fs.mkdirSync(outFolder, { recursive: true });
    const targetFile = path.join(outFolder, 'splashscreen_image.png');
    await sharp(lockupBuf)
      .resize(d.width, d.height, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .png()
      .toFile(targetFile);
    console.log(`Generated ${d.name}/splashscreen_image.png (${d.width}x${d.height})`);
  }
}

main().catch(console.error);
