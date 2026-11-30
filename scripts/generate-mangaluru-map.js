const fs = require('fs');

function generateMangaluruMapSvg() {
  const width = 1400;
  const height = 120;
  
  // Coastline & Arabian Sea on left (x: 0 to 140)
  // River Netravati running horizontally across from x: 1400 down to x: 120 (estuary into Arabian sea)
  const netravatiRiver = [
    'M 1420 75 Q 1150 65 950 82 T 650 78 T 380 92 Q 240 100 130 96 L 120 115 Q 240 120 390 108 T 660 92 T 960 96 T 1420 88 Z'
  ];
  
  // Gurupura River on the north-west
  const gurupuraRiver = [
    'M 130 92 Q 135 60 145 35 T 210 -10 L 225 -10 Q 160 35 150 62 T 140 94 Z'
  ];

  // Coastline (West shore, Arabian sea)
  const coastline = [
    'M 0 0 L 130 0 Q 140 30 130 65 Q 120 90 125 120 L 0 120 Z'
  ];

  // Roads & Highways in Mangaluru:
  // 1. NH-66 (Coastal Highway, North-South, crossing Netravati Bridge & Gurupura)
  const nh66 = [
    'M 160 -10 Q 170 30 180 65 Q 185 90 190 130',
    'M 163 -10 Q 173 30 183 65 Q 188 90 193 130' // dual line
  ];

  // 2. NH-73 (Mangaluru to Bantwal / Bengaluru Highway, running along Netravati River)
  const nh73 = [
    'M 180 65 Q 380 70 650 62 T 1050 68 T 1420 55',
    'M 180 68 Q 380 73 650 65 T 1050 71 T 1420 58'
  ];

  // 3. NH-169 (Airport Road towards Bajpe / Karkala)
  const nh169 = [
    'M 180 65 Q 260 30 350 -10',
    'M 182 66 Q 262 31 352 -10'
  ];

  // 4. Secondary coastal & city roads (Kadavu, Ullal, Kankanady, Pumpwell, Kadri, Bejai)
  const secondaryRoads = [
    // Pumpwell / Kankanady arterial loops
    'M 150 45 Q 220 55 260 70',
    'M 140 85 Q 210 80 250 100',
    'M 180 65 Q 240 50 310 40 T 480 35',
    'M 250 100 Q 320 110 450 115 T 720 105',
    'M 310 40 Q 420 25 580 40 T 820 30 T 1100 40',
    'M 480 35 Q 560 60 650 62',
    'M 680 -10 Q 720 35 750 65 T 780 130',
    'M 920 -10 Q 950 40 980 75 T 1020 130',
    'M 1180 -10 Q 1210 45 1240 80 T 1280 130'
  ];

  // 5. Minor urban streets network (delicate, low opacity)
  const minorStreets = [];
  // Mangaluru city center streets
  for (let x = 140; x < 360; x += 16) {
    minorStreets.push(`M ${x} 10 L ${x + 12} 85`);
  }
  for (let y = 15; y < 85; y += 14) {
    minorStreets.push(`M 140 ${y} L 360 ${y + 8}`);
  }

  // Outstation / suburban routes
  for (let x = 360; x < 1400; x += 32) {
    minorStreets.push(`M ${x} 5 L ${x + 15} 115`);
  }
  for (let y = 10; y < 115; y += 22) {
    minorStreets.push(`M 360 ${y} L 1400 ${y + 5}`);
  }

  const svg = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" fill="none" xmlns="http://www.w3.org/2000/svg">
    <!-- Arabian Sea subtle coastal fill -->
    <path d="${coastline.join(' ')}" fill="#ffffff" fill-opacity="0.04" />

    <!-- Netravati & Gurupura Rivers -->
    <path d="${netravatiRiver.join(' ')}" fill="#ffffff" fill-opacity="0.07" stroke="#ffffff" stroke-width="0.75" stroke-opacity="0.12" />
    <path d="${gurupuraRiver.join(' ')}" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-width="0.75" stroke-opacity="0.12" />

    <!-- Minor City Streets (barely visible, faint texture) -->
    <path d="${minorStreets.join(' ')}" stroke="#ffffff" stroke-width="0.45" stroke-opacity="0.08" />

    <!-- Secondary Roads -->
    <path d="${secondaryRoads.join(' ')}" stroke="#ffffff" stroke-width="0.7" stroke-opacity="0.15" stroke-linecap="round" />

    <!-- Major Highways (NH-66, NH-73, Airport Road) -->
    <path d="${[...nh66, ...nh73, ...nh169].join(' ')}" stroke="#ffffff" stroke-width="0.9" stroke-opacity="0.22" stroke-linecap="round" />
  </svg>`;

  fs.writeFileSync('apps/web/public/images/mangaluru-map-subtle.svg', svg);
  console.log('Generated mangaluru-map-subtle.svg');
}

generateMangaluruMapSvg();
