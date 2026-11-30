const fs = require('fs');

function generateMapSvg() {
  const width = 1400;
  const height = 120;
  
  const minorStreets = [];
  const secondaryRoads = [];
  const primaryRoads = [];
  const roundabouts = [];
  const parcels = [];
  
  // 1. Generate dense neighborhood grids across width
  // Zone A (x: -40 to 460): diagonal grid
  for (let x = -40; x < 480; x += 18) {
    minorStreets.push(`M ${x} -10 L ${x + 28} 130`);
  }
  for (let y = -10; y < 130; y += 15) {
    minorStreets.push(`M -20 ${y} L 480 ${y + 12}`);
  }
  
  // Zone B (x: 440 to 920): second grid angle
  for (let x = 440; x < 940; x += 16) {
    minorStreets.push(`M ${x} -10 L ${x - 22} 130`);
  }
  for (let y = -10; y < 130; y += 14) {
    minorStreets.push(`M 420 ${y} L 940 ${y - 10}`);
  }
  
  // Zone C (x: 900 to 1440): third grid
  for (let x = 900; x < 1440; x += 16) {
    minorStreets.push(`M ${x} -10 L ${x + 20} 130`);
  }
  for (let y = -10; y < 130; y += 14) {
    minorStreets.push(`M 880 ${y} L 1440 ${y + 14}`);
  }
  
  // City parcels / blocks
  for (let x = 20; x < 1380; x += 32) {
    for (let y = 8; y < 112; y += 24) {
      if ((x + y) % 3 === 0) {
        parcels.push(`M ${x} ${y} l 12 3 l -2 10 l -12 -3 z`);
      } else if ((x + y) % 5 === 0) {
        parcels.push(`M ${x} ${y} l 10 -2 l 3 11 l -10 2 z`);
      }
    }
  }

  // 2. Secondary curving avenues
  secondaryRoads.push('M -20 35 Q 220 75 460 28 T 920 65 T 1420 30');
  secondaryRoads.push('M -10 95 Q 280 25 580 88 T 1040 35 T 1430 85');
  secondaryRoads.push('M 160 -10 Q 190 55 230 130');
  secondaryRoads.push('M 380 -10 Q 400 60 430 130');
  secondaryRoads.push('M 620 -10 Q 640 50 670 130');
  secondaryRoads.push('M 840 -10 Q 820 65 800 130');
  secondaryRoads.push('M 1060 -10 Q 1090 55 1120 130');
  secondaryRoads.push('M 1280 -10 Q 1270 60 1260 130');

  // 3. Primary Arterial Highway (Divided expressway with small routes)
  primaryRoads.push('M -30 62 Q 180 18 420 58 T 880 42 T 1430 68');
  primaryRoads.push('M -30 65 Q 180 21 420 61 T 880 45 T 1430 71');

  // Interchanges & ramps
  primaryRoads.push('M 260 -10 C 280 35, 330 48, 370 130');
  primaryRoads.push('M 720 -10 C 740 30, 800 55, 830 130');
  primaryRoads.push('M 1150 -10 C 1170 35, 1220 50, 1250 130');

  // 4. Roundabouts (small traffic circles, r: 5 to 7px)
  roundabouts.push({ cx: 195, cy: 50, r: 6 });
  roundabouts.push({ cx: 425, cy: 60, r: 7 });
  roundabouts.push({ cx: 655, cy: 78, r: 6 });
  roundabouts.push({ cx: 885, cy: 44, r: 7 });
  roundabouts.push({ cx: 1115, cy: 38, r: 6 });
  roundabouts.push({ cx: 1315, cy: 65, r: 6 });

  const roundaboutElements = roundabouts.map(rb => 
    `<circle cx="${rb.cx}" cy="${rb.cy}" r="${rb.r}" stroke="#ffffff" stroke-width="1" stroke-opacity="0.32" fill="#0d4068" fill-opacity="0.3" />`
  ).join('\n    ');

  const svg = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="mapGradient" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0a365c" />
        <stop offset="30%" stop-color="#124a73" />
        <stop offset="65%" stop-color="#1e5f88" />
        <stop offset="100%" stop-color="#4e94b5" />
      </linearGradient>
    </defs>
    
    <!-- Base Map Background Gradient -->
    <rect width="${width}" height="${height}" fill="url(#mapGradient)" />

    <!-- City Parcels & Blocks -->
    <path d="${parcels.join(' ')}" fill="#ffffff" fill-opacity="0.04" />

    <!-- Minor Streets (very fine, dense small routes) -->
    <path d="${minorStreets.join(' ')}" stroke="#ffffff" stroke-width="0.55" stroke-opacity="0.12" />

    <!-- Secondary Connecting Roads -->
    <path d="${secondaryRoads.join(' ')}" stroke="#ffffff" stroke-width="0.95" stroke-opacity="0.22" stroke-linecap="round" />

    <!-- Roundabouts & Junction Nodes -->
    ${roundaboutElements}

    <!-- Primary Arterial Routes & Expressway -->
    <path d="${primaryRoads.join(' ')}" stroke="#ffffff" stroke-width="1.3" stroke-opacity="0.35" stroke-linecap="round" />
  </svg>`;

  fs.writeFileSync('apps/web/public/images/map-small-routes.svg', svg);
  console.log('Successfully generated map-small-routes.svg');
}

generateMapSvg();
