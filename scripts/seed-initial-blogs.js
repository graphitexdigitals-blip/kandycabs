const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const initialPosts = [
  {
    title: 'Mangaluru International Airport (IXE) Taxi Guide: Rates, Pickup & 24/7 Cab Booking',
    slug: 'mangaluru-airport-taxi-guide',
    excerpt: 'Complete guide for hassle-free airport pickups and drops at Mangaluru International Airport (IXE). Transparent pricing, zero surge charges, and 24/7 doorstep service.',
    category: 'Airport Guide',
    tags: ['Airport Taxi', 'Mangalore Airport', 'IXE Taxi', 'Airport Transfers'],
    metaTitle: 'Mangaluru Airport Taxi Booking | 24/7 Cabs at IXE | Kandy Cabs',
    metaDescription: 'Book reliable airport taxis in Mangalore. Guaranteed on-time pickup, sanitized AC cabs, zero surge pricing. Pre-book your airport transfer now.',
    keywords: 'Mangalore airport taxi, IXE cab booking, airport cab Mangalore, prepaid taxi Mangaluru airport',
    targetRoute: 'Mangalore Airport',
    published: true,
    publishedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    readTimeMinutes: 4,
    coverImage: '/images/banner-airport.jpg',
    author: 'Kandy Cabs Travel Desk',
    content: `
<h2>Arriving at Mangaluru International Airport (IXE)? Here’s What You Need to Know</h2>
<p>Mangaluru International Airport (IXE), perched on the scenic Bajpe hilltop, is located approximately 13 kilometers northeast of central Mangalore. Whether you are landing for a business meeting in Hampankatta, a vacation in Udupi, or heading home to Kasaragod or Bantwal, reliable airport transportation is paramount.</p>

<h3>Why Pre-Booking Your Airport Cab is Better than App Hail or Local Queues</h3>
<ul>
  <li><strong>Zero Waiting Time:</strong> Your designated driver monitors your flight status in real time and waits at the pickup terminal when you land.</li>
  <li><strong>Fixed, Transparent Rates:</strong> No sudden surge pricing, late-night multiplier shocks, or hidden luggage surcharges.</li>
  <li><strong>Luggage-Ready Clean Fleet:</strong> From compact sedans with generous boot space to spacious 7-seater Innova Crystas, our cabs accommodate all group sizes and baggage requirements.</li>
</ul>

<h3>Popular Airport Drop & Pickup Routes</h3>
<ol>
  <li><strong>Mangaluru Airport to City Center (15 km):</strong> Approx. 25–35 minutes travel time via Kenjar and Kavoor.</li>
  <li><strong>Mangaluru Airport to Manipal / Udupi (65 km):</strong> Smooth coastal highway travel in approx. 1 hour 20 minutes.</li>
  <li><strong>Mangaluru Airport to Surathkal / NITK (22 km):</strong> Direct transfer in approx. 30 minutes.</li>
</ol>

<blockquote>
  <p><strong>Travel Tip:</strong> Flight schedules at IXE can fluctuate due to coastal weather conditions. When you book with Kandy Cabs, our dispatch team tracks your flight radar so your cab is guaranteed on time, even if your flight is delayed.</p>
</blockquote>

<h3>How to Book</h3>
<p>You can book your airport cab directly from our website booking widget in less than 60 seconds. Choose "AIRPORT", select Pickup or Drop, enter your flight time, and select your preferred vehicle category.</p>
    `.trim(),
  },
  {
    title: 'Mangalore to Bangalore Outstation Cab: Best Routes, Toll Charges & Sightseeing Stops',
    slug: 'mangalore-to-bangalore-cab-guide',
    excerpt: 'Planning a road trip between Mangalore and Bangalore? Discover the scenic Shiradi Ghat vs Charmadi Ghat routes, expected travel time, toll rates, and outstation cab booking tips.',
    category: 'Outstation Trips',
    tags: ['Bangalore to Mangalore', 'Outstation Cabs', 'Shiradi Ghat', 'Road Trip Guide'],
    metaTitle: 'Mangalore to Bangalore Cab Service | One-Way & Round Trip | Kandy Cabs',
    metaDescription: 'Book one-way and round-trip cabs from Mangalore to Bangalore. Experienced ghat drivers, sanitized AC sedans and SUVs. Safe, transparent outstation pricing.',
    keywords: 'Mangalore to Bangalore cab, Bangalore to Mangaluru taxi, one way cab Bangalore, Shiradi ghat cab',
    targetRoute: 'Mangalore to Bangalore',
    published: true,
    publishedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
    readTimeMinutes: 6,
    coverImage: '/images/banner-coastal-highway.jpg',
    author: 'Kandy Cabs Travel Desk',
    content: `
<h2>The Classic Coastal-to-Capital Highway Journey</h2>
<p>The journey connecting the coastal gem of Mangalore to Karnataka's silicon capital Bangalore spans approximately 350 kilometers. Traveling by private chauffeur-driven cab offers unmatched comfort, flexible roadside stops, and breathtaking Western Ghats vistas.</p>

<h3>Route Comparison: Shiradi Ghat vs Charmadi Ghat</h3>
<h4>1. Via Shiradi Ghat (NH-75) - Fastest Route (~350 km, 7–8 hours)</h4>
<p>The standard primary route travels through BC Road, Uppinangady, Sakleshpur, Hassan, and Kunigal before joining the Nelamangala elevated expressway into Bangalore. The newly paved four-lane stretches and concreted ghat road have significantly reduced travel fatigue.</p>

<h4>2. Via Charmadi Ghat (NH-73 / Belur) - Most Scenic Route (~370 km, 8–9 hours)</h4>
<p>Winding through Belthangady, Ujire, Charmadi, and Mudigere, this route passes lush coffee estates, mist-covered valleys, and seasonal waterfalls. Highly recommended for nature enthusiasts and photographers.</p>

<h3>Must-Visit Food Stops Along the Way</h3>
<ul>
  <li><strong>Surabhi Nx or Hotel Mayura (Sakleshpur):</strong> Ideal spot for hot filter coffee, fresh neer dosas, and breakfast.</li>
  <li><strong>Hotel Hassan Ashok / Swathi Delicacy (Kunigal):</strong> Famous for piping hot masala dosas and quick restrooms.</li>
</ul>

<h3>Why Hire Kandy Cabs for Mangalore-Bangalore Travel?</h3>
<p>Ghat driving demands experienced chauffeurs who know steep hairpin bends and weather nuances. All Kandy Cabs outstation drivers have over 5+ years of highway experience, and every vehicle undergoes a 25-point safety inspection before departure.</p>
    `.trim(),
  },
  {
    title: 'Top 7 Pilgrimage Temples Around Mangalore to Visit by Cab',
    slug: 'top-pilgrimage-temples-near-mangalore',
    excerpt: 'Explore the spiritual heritage of Dakshina Kannada and Udupi with a dedicated temple tour package. Visit Kudroli, Kateel, Dharmasthala, Kukke Subrahmanya, and Murudeshwar.',
    category: 'Travel Guide',
    tags: ['Temple Tour', 'Pilgrimage', 'Dharmasthala Cab', 'Kukke Subrahmanya', 'Mangalore Tourism'],
    metaTitle: 'Temple Tour Packages in Mangalore | Custom Pilgrimage Cabs | Kandy Cabs',
    metaDescription: 'Book spiritual and temple pilgrimage taxi packages around Mangalore. Visit Kudroli Gokarnanatheshwara, Kateel, Dharmasthala, and Kukke Subrahmanya in comfort.',
    keywords: 'Mangalore temple tour package, Dharmasthala cab package, Kukke Subrahmanya taxi, pilgrimage cabs Mangalore',
    targetRoute: 'Temple Tour',
    published: true,
    publishedAt: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000),
    readTimeMinutes: 5,
    coverImage: '/images/banner-pilgrimage.jpg',
    author: 'Kandy Cabs Travel Desk',
    content: `
<h2>Discover the Sacred Temples of Coastal Karnataka</h2>
<p>Coastal Karnataka is revered as 'Parashurama Kshetra', blessed with ancient temples nestled amidst lush green hills, sacred rivers, and the Arabian Sea. Planning a temple circuit by private cab allows families and elders to travel comfortably at their own pace without bus schedule stress.</p>

<h3>1. Kudroli Gokarnanatheshwara Temple (Mangalore)</h3>
<p>Built in 1912 by social reformer Sri Narayana Guru, this magnificent golden temple shines spectacularly during Mangalore Dasara with its grand illumination and Navadurga idols.</p>

<h3>2. Kateel Sri Durgaparameshwari Temple</h3>
<p>Located on an islet amidst the sacred Nandini River, Kateel temple is approximately 26 km from Mangalore. Chanting priests and the sound of flowing river water create a deeply divine aura.</p>

<h3>3. Dharmasthala Sri Manjunatha Swamy Temple</h3>
<p>Located 75 km east of Mangalore, Dharmasthala represents an extraordinary confluence of faiths where Lord Shiva is worshipped, administered by the Heggade family, and priests are Vaishnavite Brahmins. Do not miss the Anna Daana (sacred mass dining).</p>

<h3>4. Kukke Sri Subrahmanya Temple</h3>
<p>Situated in the dense foothills of Kumara Parvatha (105 km from Mangalore), Kukke is famous for Sarpa Samskara and Ashlesha Bali poojas.</p>

<h3>Convenient Custom Temple Day Packages</h3>
<p>With Kandy Cabs' "Tour & Pilgrimage" category, you can hire a dedicated cab for 1-day, 2-day, or 3-day customized itineraries with transparent per-km billing, zero hidden driver charges, and door-to-door pickup.</p>
    `.trim(),
  },
];

async function seed() {
  console.log('Seeding initial blog posts...');
  for (const post of initialPosts) {
    const existing = await prisma.blogPost.findUnique({ where: { slug: post.slug } });
    if (!existing) {
      await prisma.blogPost.create({ data: post });
      console.log('Created post:', post.title);
    } else {
      console.log('Post already exists:', post.slug);
    }
  }
  await prisma.$disconnect();
  console.log('Seeding completed!');
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});
