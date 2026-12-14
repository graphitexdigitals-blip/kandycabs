import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomerHeader } from '@/components/CustomerHeader';
import { BlogListClient } from '@/components/BlogListClient';
import { fetchBlogJson } from '@/lib/blogApi';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Travel Guides, Route Advice & Outstation Road Trips',
  description:
    'Explore curated road trip guides, Mangalore airport taxi tips, pilgrimage temple tours, and outstation cab advice across Coastal Karnataka & Bangalore by Kandy Cabs.',
  keywords: [
    'Mangalore travel blog',
    'Mangalore airport taxi guide',
    'Mangalore to Bangalore cab road trip',
    'Dharmasthala temple cab',
    'Karnataka coastal highway road trip',
    'Kandy Cabs travel advice',
  ],
  alternates: {
    canonical: 'https://www.kandycabs.com/blog',
  },
  openGraph: {
    title: 'Travel Guides & Coastal Karnataka Road Trips | Kandy Cabs Blog',
    description:
      'Expert advice on airport transfers, ghat routes, temple circuits, and cab booking tips across Mangaluru, Udupi, and Karnataka.',
    url: 'https://www.kandycabs.com/blog',
    type: 'website',
    images: [{ url: '/images/banner-airport.jpg', width: 1200, height: 630 }],
  },
};

interface BlogPostItem {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImage: string | null;
  author: string;
  category: string;
  tags: string[];
  readTimeMinutes: number;
  views: number;
  publishedAt: string | null;
  createdAt: string;
}

async function getBlogPosts(): Promise<{ posts: BlogPostItem[]; categories: { name: string; count: number }[] }> {
  const data = await fetchBlogJson<{ posts?: BlogPostItem[]; categories?: { name: string; count: number }[] }>(
    '/api/blog?limit=50',
    { cache: 'no-store' }
  );
  if (data) {
    return {
      posts: data.posts || [],
      categories: data.categories || [],
    };
  }
  return { posts: [], categories: [] };
}

export default async function BlogIndexPage() {
  const { posts, categories } = await getBlogPosts();

  const blogJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: 'Kandy Cabs Travel & Route Blog',
    description: 'Expert travel guides, airport pickup tips, and outstation road trip advice in Karnataka.',
    url: 'https://www.kandycabs.com/blog',
    publisher: {
      '@type': 'Organization',
      name: 'Kandy Cabs',
      logo: 'https://www.kandycabs.com/images/logo.png',
    },
    blogPost: posts.slice(0, 10).map((p) => ({
      '@type': 'BlogPosting',
      headline: p.title,
      description: p.excerpt || '',
      url: `https://www.kandycabs.com/blog/${p.slug}`,
      datePublished: p.publishedAt || p.createdAt,
      author: {
        '@type': 'Person',
        name: p.author || 'Kandy Cabs Team',
      },
    })),
  };

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(blogJsonLd) }}
      />

      <CustomerHeader activeNav="blog" />

      {/* Hero Header */}
      {/* Main Blog List Content (Interactive Client Component) */}
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8">
        <h1 className="sr-only">Travel Guides, Highway Routes & Cab Tips - Kandy Cabs</h1>
        <BlogListClient initialPosts={posts} categories={categories} />
      </main>

      {/* Bottom Booking CTA Banner */}
      <section className="bg-white border-t border-slate-200 py-6 sm:py-8 px-4">
        <div className="max-w-4xl mx-auto bg-gradient-to-r from-orange-500 via-orange-600 to-amber-600 rounded-2xl py-3 px-3.5 sm:py-4 sm:px-6 md:px-7 text-white shadow-md flex flex-row items-center justify-between gap-2.5 sm:gap-5">
          <div className="flex-1 text-left min-w-0">
            <h3 className="text-sm sm:text-xl md:text-2xl font-bold tracking-tight leading-snug">
              Ready to Book Your Ride with Kandy Cabs?
            </h3>
          </div>
          <Link
            href="/"
            className="px-2.5 py-1.5 sm:px-4 sm:py-2 bg-white text-slate-900 font-bold text-[11px] sm:text-sm rounded-lg sm:rounded-xl shadow-xs hover:bg-slate-50 transition active:scale-95 flex-shrink-0 whitespace-nowrap"
          >
            Book a Ride Now →
          </Link>
        </div>
      </section>
    </div>
  );
}
