'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { AdminNavbar } from '@/components/AdminNavbar';
import { WordPressRichTextEditor } from '@/components/WordPressRichTextEditor';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';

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

const CATEGORY_OPTIONS = [
  'Travel Guide',
  'Airport Guide',
  'Outstation Trips',
  'Local Rental Tips',
  'Pilgrimage & Temples',
  'Company News',
];

const PRESET_COVERS = [
  { label: 'Airport Transfers', url: '/images/banner-airport.jpg' },
  { label: 'Coastal Highway', url: '/images/banner-coastal-highway.jpg' },
  { label: 'Pilgrimage Temple', url: '/images/banner-pilgrimage.jpg' },
  { label: 'EV Cab & Fleet', url: '/images/banner-ev-cab.jpg' },
  { label: 'Coorg Hills', url: '/images/banner-coorg.jpg' },
];

export default function AdminBlogPage() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [counts, setCounts] = useState({ all: 0, published: 0, drafts: 0 });

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPost | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Form State
  const [formTitle, setFormTitle] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [formCategory, setFormCategory] = useState('Travel Guide');
  const [formAuthor, setFormAuthor] = useState('Kandy Cabs Travel Desk');
  const [formCoverImage, setFormCoverImage] = useState('/images/banner-airport.jpg');
  const [formExcerpt, setFormExcerpt] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formTags, setFormTags] = useState('');
  const [formTargetRoute, setFormTargetRoute] = useState('');
  const [formMetaTitle, setFormMetaTitle] = useState('');
  const [formMetaDescription, setFormMetaDescription] = useState('');
  const [formKeywords, setFormKeywords] = useState('');
  const [formPublished, setFormPublished] = useState(false);
  const [imageInputMode, setImageInputMode] = useState<'upload' | 'presets' | 'url'>('upload');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const fetchPosts = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);

      const res = await fetch(`/api/admin/blog?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
        if (data.counts) setCounts(data.counts);
      }
    } catch (err) {
      console.error('Failed to load posts:', err);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, categoryFilter]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  const handleOpenCreate = () => {
    setEditingPost(null);
    setFormTitle('');
    setFormSlug('');
    setFormCategory('Travel Guide');
    setFormAuthor('Kandy Cabs Travel Desk');
    setFormCoverImage('/images/banner-airport.jpg');
    setFormExcerpt('');
    setFormContent(`<h2>Overview</h2>\n<p>Write your detailed guide or article here...</p>\n\n<h3>Key Highlights</h3>\n<ul>\n  <li>Tip 1</li>\n  <li>Tip 2</li>\n</ul>`);
    setFormTags('Mangalore, Cab Service, Travel');
    setFormTargetRoute('');
    setFormMetaTitle('');
    setFormMetaDescription('');
    setFormKeywords('Mangalore cab, taxi booking, outstation cab');
    setFormPublished(true);
    setErrorMsg('');
    setSuccessMsg('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (post: BlogPost) => {
    setEditingPost(post);
    setFormTitle(post.title);
    setFormSlug(post.slug);
    setFormCategory(post.category);
    setFormAuthor(post.author);
    setFormCoverImage(post.coverImage || '/images/banner-airport.jpg');
    setFormExcerpt(post.excerpt || '');
    setFormContent(post.content);
    setFormTags(post.tags?.join(', ') || '');
    setFormTargetRoute(post.targetRoute || '');
    setFormMetaTitle(post.metaTitle || post.title);
    setFormMetaDescription(post.metaDescription || post.excerpt || '');
    setFormKeywords(post.keywords || '');
    setFormPublished(post.published);
    setErrorMsg('');
    setSuccessMsg('');
    setIsModalOpen(true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Image size exceeds 10MB. Please choose a smaller image.');
      return;
    }

    setUploadingImage(true);
    setUploadError('');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/admin/blog/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (res.ok && data.success && data.url) {
        setFormCoverImage(data.url);
      } else {
        // Fallback: Read as Base64 data URL
        const reader = new FileReader();
        reader.onload = (uploadEvent) => {
          const base64Data = uploadEvent.target?.result as string;
          if (base64Data) setFormCoverImage(base64Data);
        };
        reader.readAsDataURL(file);
      }
    } catch {
      // Fallback: Read as Base64 data URL
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        const base64Data = uploadEvent.target?.result as string;
        if (base64Data) setFormCoverImage(base64Data);
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleTitleChange = (val: string) => {
    setFormTitle(val);
    if (!editingPost) {
      const generatedSlug = val
        .toLowerCase()
        .trim()
        .replace(/[\s\W-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      setFormSlug(generatedSlug);
      if (!formMetaTitle) setFormMetaTitle(val ? `${val} | Kandy Cabs` : '');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!formTitle.trim()) {
      setErrorMsg('Article title is required.');
      return;
    }
    if (!formContent.trim()) {
      setErrorMsg('Article content is required.');
      return;
    }

    try {
      setSaving(true);
      const payload = {
        title: formTitle,
        slug: formSlug,
        category: formCategory,
        author: formAuthor,
        coverImage: formCoverImage,
        excerpt: formExcerpt,
        content: formContent,
        tags: formTags.split(',').map((t) => t.trim()).filter(Boolean),
        targetRoute: formTargetRoute,
        metaTitle: formMetaTitle || formTitle,
        metaDescription: formMetaDescription || formExcerpt,
        keywords: formKeywords,
        published: formPublished,
      };

      const url = editingPost ? `/api/admin/blog/${editingPost.id}` : '/api/admin/blog';
      const method = editingPost ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save blog post');
      }

      setSuccessMsg(editingPost ? 'Post updated successfully!' : 'Post published successfully!');
      setTimeout(() => {
        setIsModalOpen(false);
        fetchPosts();
      }, 700);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error saving post');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublish = async (post: BlogPost) => {
    try {
      const res = await fetch(`/api/admin/blog/${post.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: !post.published }),
      });
      if (res.ok) {
        fetchPosts();
      }
    } catch (err) {
      console.error('Failed to toggle publish status:', err);
    }
  };

  const handleDelete = async (post: BlogPost) => {
    if (!window.confirm(`Are you sure you want to permanently delete "${post.title}"?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/blog/${post.id}`, { method: 'DELETE' });
      if (res.ok) {
        fetchPosts();
      }
    } catch (err) {
      console.error('Failed to delete post:', err);
    }
  };

  const totalViews = posts.reduce((acc, p) => acc + (p.views || 0), 0);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <AdminNavbar />

      <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full">
        {/* Header Title & Top Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-700">
                SEO & Content Engine
              </span>
              <span className="text-xs text-slate-500 font-medium">Google Ranking & CMS</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
              Blog & Search Engine CMS
            </h1>
            <p className="text-sm text-slate-500">
              Publish travel guides, airport advice, and high-ranking commercial route articles for organic Google search traffic.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={`${
                process.env.NEXT_PUBLIC_WEB_URL ||
                (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
                  ? 'http://localhost:3000'
                  : 'https://www.kandycabs.com')
              }/blog`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-xs transition"
            >
              <span>View Live Blog</span>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm transition active:scale-95"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
              </svg>
              <span>Write New Article</span>
            </button>
          </div>
        </div>

        {/* Metrics KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mb-6">
          <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-xs">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block">Total Articles</span>
            <span className="text-2xl font-bold text-slate-900 mt-1 block">{counts.all}</span>
            <span className="text-[11px] text-slate-400 mt-0.5 block">Stored in CMS</span>
          </div>

          <div className="bg-white border border-emerald-200/80 rounded-xl p-4 shadow-xs">
            <span className="text-xs font-semibold text-emerald-600 uppercase tracking-wider block">Live on Google</span>
            <span className="text-2xl font-bold text-emerald-700 mt-1 block">{counts.published}</span>
            <span className="text-[11px] text-emerald-600/80 mt-0.5 block">Indexed & Published</span>
          </div>

          <div className="bg-white border border-amber-200/80 rounded-xl p-4 shadow-xs">
            <span className="text-xs font-semibold text-amber-600 uppercase tracking-wider block">Drafts</span>
            <span className="text-2xl font-bold text-amber-700 mt-1 block">{counts.drafts}</span>
            <span className="text-[11px] text-amber-600/80 mt-0.5 block">Hidden from Public</span>
          </div>

          <div className="bg-white border border-blue-200/80 rounded-xl p-4 shadow-xs">
            <span className="text-xs font-semibold text-blue-600 uppercase tracking-wider block">Article Reads</span>
            <span className="text-2xl font-bold text-blue-700 mt-1 block">{totalViews}</span>
            <span className="text-[11px] text-blue-600/80 mt-0.5 block">Total Customer Views</span>
          </div>
        </div>

        {/* Filters & Search Toolbar */}
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 mb-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative w-full max-w-sm">
              <input
                type="text"
                placeholder="Search articles by title, keywords or route..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white transition"
              />
              <svg className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="ALL">All Categories</option>
              {CATEGORY_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {(['ALL', 'PUBLISHED', 'DRAFT'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                  statusFilter === s
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {s === 'ALL' ? 'All' : s === 'PUBLISHED' ? 'Published' : 'Drafts'}
              </button>
            ))}
          </div>
        </div>

        {/* Articles Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          {loading ? (
            <div className="p-12 text-center text-slate-400 text-sm">
              <div className="animate-spin w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full mx-auto mb-2" />
              Loading blog articles...
            </div>
          ) : posts.length === 0 ? (
            <div className="p-12 text-center">
              <svg className="w-12 h-12 text-slate-300 mx-auto mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
              </svg>
              <h3 className="text-sm font-bold text-slate-700">No blog posts found</h3>
              <p className="text-xs text-slate-500 mt-1 mb-4">Start your organic SEO engine by publishing your first article.</p>
              <button
                onClick={handleOpenCreate}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-orange-600 rounded-lg shadow-xs hover:bg-orange-700"
              >
                Create First Article
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4">Article</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">SEO & Route</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-center">Views</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {posts.map((post) => (
                    <tr key={post.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-4 max-w-sm">
                        <div className="flex items-start gap-3">
                          <img
                            src={resolveImageUrl(post.coverImage) || '/images/banner-airport.jpg'}
                            alt=""
                            className="w-14 h-10 object-cover rounded-md border border-slate-200 flex-shrink-0 mt-0.5"
                            onError={(e) => handleAdminImageError(e, post.coverImage, '/images/banner-airport.jpg')}
                          />
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate hover:text-orange-600 transition" title={post.title}>
                              {post.title}
                            </span>
                            <span className="text-[11px] text-slate-400 block truncate font-mono mt-0.5">
                              /blog/{post.slug}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-md">
                          {post.category}
                        </span>
                        <span className="block text-[10px] text-slate-400 mt-0.5">
                          {post.readTimeMinutes} min read
                        </span>
                      </td>

                      <td className="py-3 px-4 max-w-xs">
                        {post.targetRoute ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded">
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                            </svg>
                            {post.targetRoute}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">General Tourism</span>
                        )}
                        <span className="block text-[10px] text-slate-400 truncate mt-0.5" title={post.keywords || ''}>
                          {post.keywords || 'Auto-generated SEO'}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <button
                          onClick={() => handleTogglePublish(post)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                            post.published
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${post.published ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          {post.published ? 'Published' : 'Draft'}
                        </button>
                      </td>

                      <td className="py-3 px-4 text-center font-semibold text-slate-600">
                        {post.views}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <a
                            href={`${
                              process.env.NEXT_PUBLIC_WEB_URL ||
                              (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
                                ? 'http://localhost:3000'
                                : 'https://www.kandycabs.com')
                            }/blog/${post.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition"
                            title="Preview on live website"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                            </svg>
                          </a>

                          <button
                            onClick={() => handleOpenEdit(post)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md transition"
                            title="Edit Article"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>

                          <button
                            onClick={() => handleDelete(post)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-md transition"
                            title="Delete Article"
                          >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Modal: Comprehensive Article & SEO Editor */}
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full my-6 overflow-hidden flex flex-col max-h-[92vh]">
              {/* Modal Top Bar */}
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {editingPost ? 'Edit Blog Article & SEO Settings' : 'Create High-Ranking Blog Article'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Target organic search queries, travel guides & airport transit keywords.
                  </p>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Form Scroll Area */}
              <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
                {errorMsg && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-medium">
                    {errorMsg}
                  </div>
                )}
                {successMsg && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-medium">
                    {successMsg}
                  </div>
                )}

                {/* Primary Metadata */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                      Article Headline / H1 Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Mangalore to Bangalore Outstation Cab: Best Routes & Sightseeing"
                      value={formTitle}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm text-slate-900 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                      URL Slug (/blog/...) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. mangalore-to-bangalore-cab-guide"
                      value={formSlug}
                      onChange={(e) => setFormSlug(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                      Category
                    </label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    >
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                      Author Name
                    </label>
                    <input
                      type="text"
                      value={formAuthor}
                      onChange={(e) => setFormAuthor(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs text-slate-800 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                      Target Route Keyword
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Mangalore Airport, Mangalore to Coorg"
                      value={formTargetRoute}
                      onChange={(e) => setFormTargetRoute(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs text-slate-800 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Featured Cover Image Picker & Uploader */}
                <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Featured Cover Image *
                      </label>
                      <span className="text-[11px] text-slate-500">
                        Upload a photo from your computer/phone or pick from presets
                      </span>
                    </div>

                    {/* Mode Selector Tabs */}
                    <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setImageInputMode('upload')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition flex items-center gap-1.5 ${
                          imageInputMode === 'upload'
                            ? 'bg-orange-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                        </svg>
                        Upload Image
                      </button>

                      <button
                        type="button"
                        onClick={() => setImageInputMode('presets')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                          imageInputMode === 'presets'
                            ? 'bg-orange-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Presets
                      </button>

                      <button
                        type="button"
                        onClick={() => setImageInputMode('url')}
                        className={`px-3 py-1 text-xs font-semibold rounded-md transition ${
                          imageInputMode === 'url'
                            ? 'bg-orange-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Direct URL
                      </button>
                    </div>
                  </div>

                  {uploadError && (
                    <div className="p-2.5 mb-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 font-medium">
                      {uploadError}
                    </div>
                  )}

                  {/* Mode 1: Upload from Device */}
                  {imageInputMode === 'upload' && (
                    <div className="space-y-3">
                      <div className="relative border-2 border-dashed border-slate-300 hover:border-orange-500 rounded-xl p-5 text-center bg-white transition cursor-pointer group">
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/jpg,image/webp,image/avif"
                          onChange={handleFileUpload}
                          disabled={uploadingImage}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                        <div className="flex flex-col items-center justify-center pointer-events-none">
                          <div className="w-10 h-10 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                            {uploadingImage ? (
                              <div className="animate-spin w-5 h-5 border-2 border-orange-600 border-t-transparent rounded-full" />
                            ) : (
                              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                              </svg>
                            )}
                          </div>
                          <span className="text-xs font-bold text-slate-800">
                            {uploadingImage ? 'Uploading image to server...' : 'Click to Browse or Drag & Drop Cover Image'}
                          </span>
                          <span className="text-[11px] text-slate-400 mt-0.5">
                            Supports PNG, JPG, WebP, AVIF (Max 10MB)
                          </span>
                        </div>
                      </div>

                      {/* Current Image Preview */}
                      {formCoverImage && (
                        <div className="flex items-center gap-3 p-3 bg-white border border-slate-200 rounded-xl">
                          <img
                            src={resolveImageUrl(formCoverImage)}
                            alt="Cover preview"
                            className="w-20 h-14 object-cover rounded-lg border border-slate-200 flex-shrink-0"
                            onError={(e) => handleAdminImageError(e, formCoverImage)}
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-xs font-bold text-slate-800 block truncate">
                              Cover Image Selected
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono block truncate">
                              {formCoverImage.slice(0, 60)}...
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setFormCoverImage('')}
                            className="px-2.5 py-1 text-[11px] font-semibold text-red-600 hover:bg-red-50 rounded-md transition"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Mode 2: Presets */}
                  {imageInputMode === 'presets' && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {PRESET_COVERS.map((preset) => (
                        <button
                          type="button"
                          key={preset.label}
                          onClick={() => setFormCoverImage(preset.url)}
                          className={`relative rounded-xl overflow-hidden border-2 text-left group transition-all ${
                            formCoverImage === preset.url
                              ? 'border-orange-500 ring-2 ring-orange-500/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="h-16 w-full overflow-hidden bg-slate-100">
                            <img
                              src={preset.url}
                              alt={preset.label}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </div>
                          <div className="p-2 bg-white flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-800 truncate block">
                              {preset.label}
                            </span>
                            {formCoverImage === preset.url && (
                              <span className="w-2 h-2 rounded-full bg-orange-600 flex-shrink-0" />
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Mode 3: Direct URL */}
                  {imageInputMode === 'url' && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={formCoverImage}
                          onChange={(e) => setFormCoverImage(e.target.value)}
                          placeholder="https://images.unsplash.com/... or /images/..."
                          className="flex-1 px-3 py-2 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        />
                        {formCoverImage && (
                          <img
                            src={resolveImageUrl(formCoverImage)}
                            alt="Preview"
                            className="w-14 h-10 object-cover rounded-lg border border-slate-200 flex-shrink-0"
                            onError={(e) => handleAdminImageError(e, formCoverImage)}
                          />
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        Enter any valid image link or local path.
                      </span>
                    </div>
                  )}
                </div>

                {/* Excerpt */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Article Excerpt / Quick Summary (Appears on cards & search snippet)
                  </label>
                  <textarea
                    rows={2}
                    value={formExcerpt}
                    onChange={(e) => setFormExcerpt(e.target.value)}
                    placeholder="Short 2-sentence description summarizing the ride route and highlights..."
                    className="w-full px-3 py-2 text-xs text-slate-800 border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                  />
                </div>

                {/* Content Body (WordPress Visual Editor with Points & Formatting) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-orange-500"></span>
                      Article Content (WordPress Format & Points Editable) *
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Visual WYSIWYG Editor with Bullet Points, Headings & Live HTML
                    </span>
                  </div>
                  <WordPressRichTextEditor
                    value={formContent}
                    onChange={(val) => setFormContent(val)}
                    minHeight="340px"
                  />
                </div>

                {/* Google Search Engine Preview & SEO Meta */}
                <div className="bg-gradient-to-br from-slate-50 to-orange-50/30 border border-orange-200/60 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <span className="text-xs font-bold text-orange-800 uppercase tracking-wide flex items-center gap-1.5">
                      <svg className="w-3.5 h-3.5 text-orange-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                      Google SERP & Meta Optimization
                    </span>
                  </div>

                  {/* Google Live Snippet Preview */}
                  <div className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-2xs mb-4">
                    <span className="text-[11px] text-slate-400 block font-sans">https://www.kandycabs.com › blog › {formSlug || 'article-slug'}</span>
                    <h4 className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer leading-snug mt-0.5">
                      {formMetaTitle || formTitle || 'Your Article Title | Kandy Cabs'}
                    </h4>
                    <p className="text-xs text-slate-600 line-clamp-2 mt-1 leading-relaxed">
                      {formMetaDescription || formExcerpt || 'Discover rates, route guides, and booking tips with Kandy Cabs.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-1">
                        <span>Meta Title</span>
                        <span className="text-slate-400">{formMetaTitle.length}/60</span>
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. Mangalore to Bangalore Outstation Cab | Kandy Cabs"
                        value={formMetaTitle}
                        onChange={(e) => setFormMetaTitle(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-1">
                        <span>Focus Keywords</span>
                        <span className="text-slate-400">Comma-separated</span>
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. airport taxi, cab booking, outstation cab"
                        value={formKeywords}
                        onChange={(e) => setFormKeywords(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <div className="flex justify-between text-[11px] font-semibold text-slate-700 mb-1">
                        <span>Meta Description</span>
                        <span className="text-slate-400">{formMetaDescription.length}/160</span>
                      </div>
                      <textarea
                        rows={2}
                        placeholder="Meta description for search engine result snippets..."
                        value={formMetaDescription}
                        onChange={(e) => setFormMetaDescription(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Publish Toggle */}
                <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">Publication Status</span>
                    <span className="text-[11px] text-slate-500 block">
                      {formPublished
                        ? 'Live: Instantly indexed, included in XML sitemap, and accessible by Google'
                        : 'Draft: Visible only inside this Admin CMS'}
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formPublished}
                      onChange={(e) => setFormPublished(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
              </form>

              {/* Modal Bottom Actions */}
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-5 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm transition active:scale-95 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingPost ? 'Update Article' : 'Publish Article'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
