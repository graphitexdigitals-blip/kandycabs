import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CustomerHeader } from '@/components/CustomerHeader';
import { AppRatingsBanner } from '@/components/AppRatingsBanner';

export const dynamic = 'force-dynamic';

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  coverImage: string | null;
  author: string;
  category: string;
  tags: string[];
  metaTitle: string | null;
  metaDescription: string | null;
  keywords: string | null;
  targetRoute: string | null;
  published: boolean;
  publishedAt: string | null;
  readTimeMinutes: number;
  views: number;
  createdAt: string;
  updatedAt: string;
}

interface RelatedPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImage: string | null;
  category: string;
  readTimeMinutes: number;
  publishedAt: string | null;
}

async function getBlogPost(slug: string): Promise<{ post: BlogPost | null; relatedPosts: RelatedPost[] }> {
  try {
    const apiBase = (
      process.env.API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      (process.env.NODE_ENV === 'production' ? 'https://api.kandycabs.com' : 'http://localhost:3001')
    ).replace(/\/+$/, '');
    const res = await fetch(`${apiBase}/api/blog/${slug}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = await res.json();
      return {
        post: data.post || null,
        relatedPosts: data.relatedPosts || [],
      };
    }
  } catch (err) {
    console.error('Error fetching blog post by slug:', err);
  }
  return { post: null, relatedPosts: [] };
}

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const { post } = await getBlogPost(params.slug);
  if (!post) {
    return {
      title: 'Article Not Found | Kandy Cabs',
    };
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kandycabs.com';
  const pageUrl = `${siteUrl}/blog/${post.slug}`;
  const title = post.metaTitle || post.title;
  const description = post.metaDescription || post.excerpt || post.title;
  const image = post.coverImage || '/images/banner-airport.jpg';

  return {
    title: `${title} | Kandy Cabs`,
    description,
    keywords: post.keywords ? post.keywords.split(',').map((k) => k.trim()) : undefined,
    alternates: {
      canonical: pageUrl,
    },
    openGraph: {
      type: 'article',
      url: pageUrl,
      title: `${title} | Kandy Cabs`,
      description,
      publishedTime: post.publishedAt || post.createdAt,
      authors: [post.author || 'Kandy Cabs Travel Desk'],
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Kandy Cabs`,
      description,
      images: [image],
    },
  };
}

export default async function BlogPostDetailPage({
  params,
}: {
  params: { slug: string };
}) {
  const { post, relatedPosts } = await getBlogPost(params.slug);

  if (!post) {
    notFound();
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kandycabs.com';
  const pageUrl = `${siteUrl}/blog/${post.slug}`;

  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': pageUrl,
    },
    headline: post.title,
    description: post.excerpt || post.title,
    image: post.coverImage ? [post.coverImage] : [`${siteUrl}/images/banner-airport.jpg`],
    datePublished: post.publishedAt || post.createdAt,
    dateModified: post.updatedAt || post.publishedAt || post.createdAt,
    author: {
      '@type': 'Person',
      name: post.author || 'Kandy Cabs Travel Desk',
    },
    publisher: {
      '@type': 'Organization',
      name: 'Kandy Cabs',
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/images/logo.png`,
      },
    },
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: siteUrl,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Blog',
        item: `${siteUrl}/blog`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: post.title,
        item: pageUrl,
      },
    ],
  };

  const formattedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <CustomerHeader activeNav="blog" />

      {/* Breadcrumb Trail */}
      <div className="bg-white border-b border-slate-200/80">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3">
          <nav className="flex items-center gap-2 text-xs text-slate-500 overflow-x-auto whitespace-nowrap">
            <Link href="/" className="hover:text-slate-900 transition font-medium">
              Home
            </Link>
            <span className="text-slate-300">/</span>
            <Link href="/blog" className="hover:text-slate-900 transition font-medium">
              Blog
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-slate-400 font-medium">{post.category}</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-900 font-semibold truncate max-w-xs">{post.title}</span>
          </nav>
        </div>
      </div>

      {/* Article Content Container */}
      <article className="max-w-4xl mx-auto w-full px-4 sm:px-6 py-8 sm:py-12">
        {/* Article Header */}
        <header className="mb-8">
          <div className="flex items-center gap-2.5 mb-3.5 flex-wrap">
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-800 border border-orange-200">
              {post.category}
            </span>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {post.readTimeMinutes} min read
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-xs text-slate-500">{post.views} views</span>
          </div>

          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight">
            {post.title}
          </h1>

          {/* Author & Date Bar */}
          <div className="flex items-center gap-3.5 mt-5 pt-5 border-t border-slate-200">
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-orange-500 to-amber-500 flex items-center justify-center text-white font-bold text-sm shadow-xs flex-shrink-0">
              KC
            </div>
            <div>
              <span className="text-sm font-bold text-slate-900 block leading-tight">
                {post.author}
              </span>
              <span className="text-xs text-slate-500 block mt-0.5">
                Published on {formattedDate} • Verified Route Guide
              </span>
            </div>
          </div>
        </header>

        {/* Featured Cover Image (16:9 full responsive on all devices) */}
        {post.coverImage && (
          <div className="relative w-full aspect-[16/9] rounded-2xl overflow-hidden mb-8 shadow-sm border border-slate-200 bg-slate-900">
            <img
              src={post.coverImage}
              alt={post.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Target Route Pre-Booking Callout Box (Conversion Booster) */}
        {post.targetRoute && (
          <div className="bg-gradient-to-r from-sky-50 via-blue-50 to-orange-50/40 border border-sky-200/80 rounded-2xl p-5 mb-8 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-sky-800 tracking-wider">
                  Featured Route
                </span>
                <h4 className="text-sm font-bold text-slate-900">
                  Planning a trip to {post.targetRoute}?
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  Book a sanitized sedan or SUV with zero surge pricing and 24/7 doorstep pickup.
                </p>
              </div>
            </div>
            <Link
              href="/"
              className="px-4 py-2.5 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-xs transition active:scale-95 whitespace-nowrap"
            >
              Check Fares & Book Now →
            </Link>
          </div>
        )}

        {/* Article Body Content */}
        <div
          className="blog-prose prose prose-slate max-w-none text-slate-700 leading-relaxed text-sm sm:text-base space-y-4"
          dangerouslySetInnerHTML={{ __html: post.content }}
        />

        {/* Tags Section */}
        {post.tags && post.tags.length > 0 && (
          <div className="mt-10 pt-6 border-t border-slate-200">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2.5">
              Related Topics
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {post.tags.map((tag) => (
                <span
                  key={tag}
                  className="px-3 py-1 rounded-lg text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200"
                >
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Trust & Guarantee Banner Card (Book a Cab Mode) */}
        <div className="mt-10">
          <AppRatingsBanner ctaMode="book" />
        </div>

        {/* Related Articles Section */}
        {relatedPosts.length > 0 && (
          <div className="mt-14 pt-10 border-t border-slate-200">
            <h3 className="text-xl font-bold text-slate-900 mb-6">
              More Travel Guides You May Like
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {relatedPosts.map((rel) => (
                <Link
                  key={rel.id}
                  href={`/blog/${rel.slug}`}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs hover:shadow-md transition group flex flex-col"
                >
                  <div className="w-full aspect-[16/9] overflow-hidden relative bg-slate-100">
                    <img
                      src={rel.coverImage || '/images/banner-airport.jpg'}
                      alt={rel.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between">
                    <h4 className="text-xs font-bold text-slate-900 group-hover:text-orange-600 transition line-clamp-2 leading-snug">
                      {rel.title}
                    </h4>
                    <span className="text-[10px] text-slate-400 mt-2 block">
                      {rel.readTimeMinutes} min read
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </article>

      {/* Global CSS for Blog Prose styling */}
      <style>{`
        .blog-prose h2 {
          font-size: 1.45rem;
          font-weight: 700;
          color: #0f172a;
          margin-top: 2rem;
          margin-bottom: 0.75rem;
          line-height: 1.35;
        }
        .blog-prose h3 {
          font-size: 1.2rem;
          font-weight: 700;
          color: #1e293b;
          margin-top: 1.5rem;
          margin-bottom: 0.5rem;
          line-height: 1.4;
        }
        .blog-prose h4 {
          font-size: 1.05rem;
          font-weight: 600;
          color: #334155;
          margin-top: 1.25rem;
          margin-bottom: 0.5rem;
        }
        .blog-prose p {
          margin-bottom: 1rem;
          line-height: 1.7;
          color: #334155;
        }
        .blog-prose ul {
          list-style-type: disc;
          padding-left: 1.5rem;
          margin-bottom: 1.25rem;
          color: #334155;
        }
        .blog-prose ol {
          list-style-type: decimal;
          padding-left: 1.5rem;
          margin-bottom: 1.25rem;
          color: #334155;
        }
        .blog-prose li {
          margin-bottom: 0.35rem;
          line-height: 1.6;
        }
        .blog-prose blockquote {
          border-left: 4px solid #f97316;
          background-color: #fff7ed;
          padding: 0.85rem 1.25rem;
          border-radius: 0 0.75rem 0.75rem 0;
          margin: 1.5rem 0;
          color: #9a3412;
          font-style: italic;
        }
      `}</style>
    </div>
  );
}
