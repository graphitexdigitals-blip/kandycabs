import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us | Kandy Cabs - 14 Years of Safe & Reliable Cab Service',
  description:
    'Established in 2012, Kandy Cabs has 14 years of trusted experience providing outstation trips, airport transfers, pilgrimage tours, and corporate cab services across Karnataka & South India.',
  keywords: [
    'About Kandy Cabs',
    'Mangalore taxi service company',
    'trusted cab service Karnataka',
    'Kandy Cabs founder',
    'outstation cab company Mangalore',
    'safe airport taxi Karnataka',
  ],
  alternates: {
    canonical: 'https://www.kandycabs.com/about',
  },
  openGraph: {
    title: 'About Kandy Cabs | Safe, Reliable & Hassle-Free Travel',
    description:
      'Serving travelers since 2012 with 14 years of trusted road experience across Mangaluru, Bengaluru, Udupi, and South India.',
    url: 'https://www.kandycabs.com/about',
    type: 'website',
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'AboutPage',
            name: 'About Kandy Cabs',
            description:
              'Trusted travel and transportation service provider established in 2012 with 14 years of experience delivering safe, reliable, and hassle-free travel across South India.',
            url: 'https://www.kandycabs.com/about',
            mainEntity: {
              '@type': 'TaxiService',
              name: 'Kandy Cabs',
              foundingDate: '2012',
              areaServed: ['Mangaluru', 'Bengaluru', 'Udupi', 'Karnataka', 'South India'],
              telephone: '+91 9481086058',
              email: 'kandycabsmlr@gmail.com',
              url: 'https://www.kandycabs.com',
            },
          }),
        }}
      />
      {children}
    </>
  );
}
