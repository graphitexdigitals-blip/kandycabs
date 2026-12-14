'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';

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

interface BlogListClientProps {
  initialPosts: BlogPostItem[];
  categories: { name: string; count: number }[];
}

export function BlogListClient({ initialPosts, categories: initialCategories }: BlogListClientProps) {
  const [posts, setPosts] = useState<BlogPostItem[]>(initialPosts);
  const [categories, setCategories] = useState<{ name: string; count: number }[]>(initialCategories);
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  // Client-side fallback if SSR received empty posts
  useEffect(() => {
    if (initialPosts.length > 0) return;
    let active = true;
    fetch('/api/blog?limit=50', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.posts) && data.posts.length > 0) {
          setPosts(data.posts);
          setCategories(data.categories || []);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialPosts.length]);

  const filteredPosts = useMemo(() => {
    return posts.filter((post) => {
      const matchesCategory =
        activeCategory === 'ALL' || post.category.toLowerCase() === activeCategory.toLowerCase();

      const query = search.trim().toLowerCase();
      const matchesSearch =
        !query ||
        post.title.toLowerCase().includes(query) ||
        (post.excerpt && post.excerpt.toLowerCase().includes(query)) ||
        (post.tags && post.tags.some((t) => t.toLowerCase().includes(query)));

      return matchesCategory && matchesSearch;
    });
  }, [posts, activeCategory, search]);

  const featuredPost = useMemo(() => {
    if (activeCategory === 'ALL' && !search && posts.length > 0) {
      return posts[0];
    }
    return null;
  }, [activeCategory, search, posts]);

  const gridPosts = useMemo(() => {
    if (featuredPost) {
      return filteredPosts.filter((p) => p.id !== featuredPost.id);
    }
    return filteredPosts;
  }, [featuredPost, filteredPosts]);

  const allCategories = useMemo(() => {
    const list = [{ name: 'ALL', count: posts.length }];
    categories.forEach((cat) => {
      list.push({ name: cat.name, count: cat.count });
    });
    return list;
  }, [categories, posts.length]);

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const getCategoryColor = (cat: string) => {
    switch (cat.toLowerCase()) {
      case 'airport guide':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'outstation trips':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'pilgrimage & temples':
        return 'bg-orange-100 text-orange-800 border-orange-200';
      case 'local rental tips':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  return (
    <div className="space-y-8">
      {/* Category Tabs & Search Bar */}
      <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-b border-slate-200 pb-5">
        {/* Horizontal Category Scroll */}
        <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto pb-1 scrollbar-none">
          {allCategories.map((cat) => (
            <button
              key={cat.name}
              onClick={() => setActiveCategory(cat.name)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
                activeCategory.toLowerCase() === cat.name.toLowerCase()
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>{cat.name === 'ALL' ? 'All Guides' : cat.name}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                  activeCategory.toLowerCase() === cat.name.toLowerCase()
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {cat.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-72">
          <input
            type="text"
            placeholder="Search guides by route or keyword..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500 shadow-2xs transition"
          />
          <svg
            className="w-4 h-4 text-slate-400 absolute left-3 top-2.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
      </div>

      {/* Featured Hero Card (When on All & no search) */}
      {featuredPost && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all group">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">
            <div className="lg:col-span-7 relative w-full aspect-[16/9] lg:aspect-auto lg:h-full overflow-hidden bg-slate-900">
              <img
                src={featuredPost.coverImage || '/images/banner-airport.jpg'}
                alt={featuredPost.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
            </div>

            <div className="lg:col-span-5 p-3.5 sm:p-5 md:p-6 lg:p-7 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-bold border whitespace-nowrap ${getCategoryColor(
                        featuredPost.category
                      )}`}
                    >
                      {featuredPost.category}
                    </span>
                    <span className="text-[10.5px] sm:text-xs text-slate-400 font-medium whitespace-nowrap">
                      {featuredPost.readTimeMinutes} min read
                    </span>
                  </div>

                  <span className="px-2 py-0.5 rounded-full text-[9.5px] sm:text-[10.5px] font-bold bg-[#f0750f] text-white shadow-2xs whitespace-nowrap flex-shrink-0">
                    Featured Guide
                  </span>
                </div>

                <Link href={`/blog/${featuredPost.slug}`}>
                  <h2 className="text-base sm:text-xl lg:text-2xl font-bold text-slate-900 group-hover:text-orange-600 transition leading-snug">
                    {featuredPost.title}
                  </h2>
                </Link>

                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 sm:mt-2.5 line-clamp-2 sm:line-clamp-3 leading-relaxed">
                  {featuredPost.excerpt}
                </p>
              </div>

              <div className="pt-3 mt-3 sm:pt-4 sm:mt-4 lg:pt-5 lg:mt-5 border-t border-slate-100 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] sm:text-xs font-bold text-slate-800 block truncate">
                    {featuredPost.author}
                  </span>
                  <span className="text-[10px] sm:text-[11px] text-slate-400 block truncate">
                    {formatDate(featuredPost.publishedAt || featuredPost.createdAt)}
                  </span>
                </div>

                <Link
                  href={`/blog/${featuredPost.slug}`}
                  className="inline-flex items-center gap-1 sm:gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs font-bold text-white bg-slate-900 group-hover:bg-orange-600 rounded-lg sm:rounded-xl transition shadow-xs whitespace-nowrap flex-shrink-0"
                >
                  <span>Read Guide</span>
                  <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                  </svg>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Grid of Articles */}
      {filteredPosts.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-2xl border border-slate-200">
          <svg className="w-12 h-12 text-slate-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <h3 className="text-sm font-bold text-slate-700">No matching travel guides</h3>
          <p className="text-xs text-slate-500 mt-1">Try searching for other destinations like Bangalore, Airport, or Temples.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {gridPosts.map((post) => (
            <article
              key={post.id}
              className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col group"
            >
              <Link href={`/blog/${post.slug}`} className="block relative w-full aspect-[16/9] overflow-hidden bg-slate-100">
                <img
                  src={post.coverImage || '/images/banner-airport.jpg'}
                  alt={post.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <span
                  className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-md text-[10px] font-bold border backdrop-blur-md ${getCategoryColor(
                    post.category
                  )}`}
                >
                  {post.category}
                </span>
                <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-900/75 text-white backdrop-blur-md">
                  {post.readTimeMinutes} min read
                </span>
              </Link>

              <div className="p-3.5 sm:p-5 flex-1 flex flex-col justify-between">
                <div>
                  <Link href={`/blog/${post.slug}`}>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-orange-600 transition line-clamp-2 leading-snug">
                      {post.title}
                    </h3>
                  </Link>

                  <p className="text-xs text-slate-500 mt-1.5 sm:mt-2 line-clamp-2 leading-relaxed">
                    {post.excerpt}
                  </p>
                </div>

                <div className="pt-3 mt-3 sm:pt-4 sm:mt-4 border-t border-slate-100 flex items-center justify-between">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-slate-700 block truncate">
                      {post.author}
                    </span>
                    <span className="text-[10px] text-slate-400 block">
                      {formatDate(post.publishedAt || post.createdAt)}
                    </span>
                  </div>

                  <Link
                    href={`/blog/${post.slug}`}
                    className="text-xs font-bold text-orange-600 hover:text-orange-700 flex items-center gap-1 transition"
                  >
                    <span>Read</span>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
                    </svg>
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
