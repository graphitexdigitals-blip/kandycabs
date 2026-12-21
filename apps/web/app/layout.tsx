import type { Metadata } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { Providers } from '@/components/Providers';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-sans',
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kandycabs.com';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'Kandy Cabs | Premium Cab & Taxi Booking Service in Mangaluru',
    template: '%s | Kandy Cabs',
  },
  description:
    'Book sanitized AC cabs in Mangaluru, Udupi & Coastal Karnataka with zero surge pricing. Guaranteed on-time airport transfers, local hourly rentals, and outstation trips.',
  keywords: [
    'Kandy Cabs',
    'Mangalore cab booking',
    'Mangaluru airport taxi',
    'Mangalore to Bangalore cab',
    'outstation cab Mangalore',
    'car rental Mangalore with driver',
    'taxi service in Mangaluru',
    'Dharmasthala cab package',
    'Udupi taxi booking',
  ],
  authors: [{ name: 'Kandy Cabs', url: siteUrl }],
  creator: 'Kandy Cabs',
  publisher: 'Kandy Cabs',
  formatDetection: {
    telephone: true,
    email: true,
    address: true,
  },
  alternates: {
    canonical: siteUrl,
  },
  icons: {
    icon: '/favicon.png',
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    url: siteUrl,
    siteName: 'Kandy Cabs',
    title: 'Kandy Cabs | Reliable Cab & Taxi Booking Service in Mangaluru',
    description:
      'Sanitized AC cabs, professional chauffeurs, zero surge pricing & 24/7 doorstep pickup across Mangaluru, Udupi & Karnataka.',
    images: [
      {
        url: '/images/banner-airport.jpg',
        width: 1200,
        height: 630,
        alt: 'Kandy Cabs - Airport, Outstation & Local Rental Taxi Service',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kandy Cabs | Premium Cabs in Mangaluru & Coastal Karnataka',
    description:
      'Sanitized AC cabs with zero surge pricing, guaranteed on-time pickup, and 24/7 doorstep service.',
    images: ['/images/banner-airport.jpg'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  other: {
    'geo.region': 'IN-KA',
    'geo.placename': 'Mangaluru',
    'geo.position': '12.9141;74.8560',
    'ICBM': '12.9141, 74.8560',
  },
};

const structuredSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': ['TaxiService', 'LocalBusiness'],
      '@id': `${siteUrl}/#service`,
      name: 'Kandy Cabs',
      url: siteUrl,
      logo: `${siteUrl}/images/logo.png`,
      image: `${siteUrl}/images/banner-airport.jpg`,
      telephone: '+919900447660',
      priceRange: '₹₹',
      currenciesAccepted: 'INR',
      paymentAccepted: 'Cash, UPI, Credit Card, Debit Card, Net Banking',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Mangaluru',
        addressRegion: 'Karnataka',
        postalCode: '575001',
        addressCountry: 'IN',
      },
      geo: {
        '@type': 'GeoCoordinates',
        latitude: 12.9141,
        longitude: 74.856,
      },
      areaServed: [
        { '@type': 'City', name: 'Mangaluru' },
        { '@type': 'City', name: 'Udupi' },
        { '@type': 'City', name: 'Manipal' },
        { '@type': 'City', name: 'Bengaluru' },
        { '@type': 'City', name: 'Coorg' },
        { '@type': 'City', name: 'Kasaragod' },
      ],
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: [
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
            'Sunday',
          ],
          opens: '00:00',
          closes: '23:59',
        },
      ],
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: '4.9',
        reviewCount: '2840',
        bestRating: '5',
        worstRating: '1',
      },
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={plusJakartaSans.variable} suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredSchema) }}
        />
      </head>
      <body className={plusJakartaSans.className} suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
