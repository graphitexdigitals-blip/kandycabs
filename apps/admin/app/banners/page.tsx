'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AdminNavbar } from '@/components/AdminNavbar';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';

export const dynamic = 'force-dynamic';

type RedirectType = 'NONE' | 'TRANSFER' | 'URL';
type TransferCategory = 'ONEWAY' | 'ROUND' | 'LOCAL' | 'AIRPORT' | 'CORPORATE' | 'TOUR';

interface BannerItem {
  id: string;
  tagline?: string;
  image: string;
  redirectType?: RedirectType;
  category?: TransferCategory | '';
  linkUrl?: string;
  isActive: boolean;
  order: number;
  createdAt?: string;
}

const TRANSFER_OPTIONS: { id: TransferCategory; label: string }[] = [
  { id: 'ONEWAY', label: 'One Way' },
  { id: 'ROUND', label: 'Round Trip' },
  { id: 'LOCAL', label: 'Local Rental' },
  { id: 'AIRPORT', label: 'Airport' },
  { id: 'CORPORATE', label: 'Corporate' },
  { id: 'TOUR', label: 'Tour' },
];

function resolveRedirectType(banner: Partial<BannerItem>): RedirectType {
  if (banner.redirectType === 'NONE' || banner.redirectType === 'TRANSFER' || banner.redirectType === 'URL') {
    return banner.redirectType;
  }
  if (banner.linkUrl && banner.linkUrl.trim()) return 'URL';
  if (banner.category) return 'TRANSFER';
  return 'NONE';
}

function getTransferLabel(category?: string): string {
  const match = TRANSFER_OPTIONS.find((opt) => opt.id === category);
  return match ? match.label : category || 'One Way';
}

function getRedirectSummary(banner: Partial<BannerItem>): { badge: string; tone: 'slate' | 'amber' | 'emerald' } {
  const mode = resolveRedirectType(banner);
  if (mode === 'TRANSFER') {
    return { badge: `Transfer: ${getTransferLabel(banner.category)}`, tone: 'amber' };
  }
  if (mode === 'URL') {
    return { badge: `URL: ${banner.linkUrl || 'Not set'}`, tone: 'emerald' };
  }
  return { badge: 'No Link (Banner Only)', tone: 'slate' };
}

export default function AdminBannersPage() {
  const [banners, setBanners] = useState<BannerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Partial<BannerItem> | null>(null);
  const [imageInputMode, setImageInputMode] = useState<'upload' | 'url'>('upload');
  const [previewIndex, setPreviewIndex] = useState(0);

  const fetchBanners = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/banners');
      if (res.ok) {
        const data = await res.json();
        setBanners(data.banners || []);
      }
    } catch (err) {
      console.error('Failed to load banners:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBanners();
  }, [fetchBanners]);

  const handleOpenAddModal = () => {
    setEditingBanner({
      tagline: '',
      redirectType: 'NONE',
      category: '',
      linkUrl: '',
      image: '',
      isActive: true,
      order: banners.length + 1,
    });
    setImageInputMode('upload');
    setShowModal(true);
  };

  const handleOpenEditModal = (banner: BannerItem) => {
    const mode = resolveRedirectType(banner);
    setEditingBanner({
      ...banner,
      redirectType: mode,
      category: mode === 'TRANSFER' ? (banner.category || 'ONEWAY') : '',
      linkUrl: mode === 'URL' ? (banner.linkUrl || '') : '',
    });
    setImageInputMode(banner.image.startsWith('data:') ? 'upload' : 'url');
    setShowModal(true);
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 4 * 1024 * 1024) {
      alert('File size exceeds 4MB. Please choose an image smaller than 4MB (Recommended: < 500KB).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      const base64Data = uploadEvent.target?.result as string;
      setEditingBanner((prev) => (prev ? { ...prev, image: base64Data } : null));
    };
    reader.readAsDataURL(file);
  };

  const handleRedirectTypeChange = (nextType: RedirectType) => {
    setEditingBanner((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        redirectType: nextType,
        category: nextType === 'TRANSFER' ? (prev.category || 'ONEWAY') : '',
        linkUrl: nextType === 'URL' ? (prev.linkUrl || '') : '',
      };
    });
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBanner?.image?.trim()) {
      alert('Please upload an image or provide an image URL.');
      return;
    }

    const redirectType = resolveRedirectType(editingBanner);
    if (redirectType === 'URL' && !editingBanner.linkUrl?.trim()) {
      alert('Please enter a website URL link.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        id: editingBanner.id,
        tagline: editingBanner.tagline || '',
        image: editingBanner.image.trim(),
        redirectType,
        category: redirectType === 'TRANSFER' ? (editingBanner.category || 'ONEWAY') : '',
        linkUrl: redirectType === 'URL' ? (editingBanner.linkUrl || '').trim() : '',
        isActive: editingBanner.isActive ?? true,
        order: editingBanner.order ?? banners.length + 1,
      };

      const res = await fetch('/api/admin/banners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setShowModal(false);
        setEditingBanner(null);
        await fetchBanners();
      } else {
        const errData = await res.json();
        alert(errData.error || 'Failed to save banner.');
      }
    } catch (err) {
      console.error('Error saving banner:', err);
      alert('Network error while saving banner.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBanner = async (id: string) => {
    if (!confirm('Are you sure you want to delete this promotional banner?')) return;

    try {
      const res = await fetch(`/api/admin/banners?id=${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await fetchBanners();
      } else {
        alert('Failed to delete banner.');
      }
    } catch (err) {
      console.error('Error deleting banner:', err);
      alert('Network error while deleting banner.');
    }
  };

  const handleToggleActive = async (banner: BannerItem) => {
    try {
      const mode = resolveRedirectType(banner);
      const res = await fetch('/api/admin/banners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...banner,
          redirectType: mode,
          isActive: !banner.isActive,
        }),
      });
      if (res.ok) {
        await fetchBanners();
      }
    } catch (err) {
      console.error('Error toggling status:', err);
    }
  };

  const activeBanners = banners.filter((b) => b.isActive);
  const safePreviewIndex = activeBanners.length > 0 ? Math.min(previewIndex, activeBanners.length - 1) : 0;
  const currentSimBanner = activeBanners[safePreviewIndex];

  return (
    <div className="min-h-screen bg-[#f4f7fc] flex flex-col font-sans">
      <AdminNavbar />

      <main className="flex-1 w-full px-4 sm:px-6 lg:pl-6 lg:pr-72 py-4 sm:py-6 space-y-4">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Promotional &amp; Carousel Banners
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Recommended size: <strong>1200 × 600 px</strong> (2:1) • WebP, JPG, PNG (&lt; 4 MB)
            </p>
          </div>

          <div className="flex items-center shrink-0">
            <button
              onClick={handleOpenAddModal}
              className="w-full sm:w-auto inline-flex items-center justify-center space-x-1.5 px-4 py-2 sm:px-5 sm:py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold rounded-xl transition shadow-sm hover:shadow active:scale-95 cursor-pointer"
            >
              <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
              </svg>
              <span>Add New Banner</span>
            </button>
          </div>
        </div>

        {/* LIVE CAROUSEL PREVIEW */}
        {activeBanners.length > 0 && currentSimBanner && (
          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2.5 sm:space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  Live Carousel Preview
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500">
                  Banner #{safePreviewIndex + 1} of {activeBanners.length} • {getRedirectSummary(currentSimBanner).badge}
                </p>
              </div>

              <div className="flex items-center space-x-1.5 self-start sm:self-auto">
                {activeBanners.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setPreviewIndex(idx)}
                    className={`h-2 sm:h-2.5 rounded-full transition-all duration-300 cursor-pointer ${
                      safePreviewIndex === idx ? 'w-6 sm:w-8 bg-amber-500' : 'w-2 sm:w-2.5 bg-slate-200 hover:bg-slate-300'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="relative w-full max-w-2xl mx-auto aspect-[2.4/1] rounded-xl sm:rounded-2xl overflow-hidden shadow-md border border-slate-300 bg-slate-100">
              <img
                src={currentSimBanner.image}
                alt={currentSimBanner.tagline || 'Promotional Banner'}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        )}

        {/* BANNERS MANAGEMENT LIST */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-3.5 sm:p-5 border-b border-slate-200">
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              Configured Carousel Banners ({banners.length})
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Active banners rotate automatically on the Customer App &amp; Website.
            </p>
          </div>

          {loading ? (
            <div className="p-8 sm:p-12 text-center text-slate-500 font-semibold text-xs sm:text-sm">
              Loading banners...
            </div>
          ) : banners.length === 0 ? (
            <div className="p-8 sm:p-12 text-center space-y-2 sm:space-y-3">
              <div className="text-sm sm:text-base font-bold text-slate-700">No Carousel Banners Found</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Upload promotional banners to display on the Customer App and Website.
              </p>
              <button
                onClick={handleOpenAddModal}
                className="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-amber-500 text-slate-950 font-bold rounded-xl text-xs hover:bg-amber-400 cursor-pointer"
              >
                + Add First Banner
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {banners.map((b) => {
                const redirectInfo = getRedirectSummary(b);
                const badgeToneClass =
                  redirectInfo.tone === 'amber'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : redirectInfo.tone === 'emerald'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200';

                return (
                  <div
                    key={b.id}
                    className="p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/80 transition"
                  >
                    <div className="flex items-start sm:items-center space-x-3 min-w-0">
                      {/* Thumbnail */}
                      <div className="w-24 sm:w-32 aspect-[2.4/1] rounded-xl overflow-hidden bg-slate-200 shrink-0 border border-slate-300 relative shadow-2xs">
                        <img
                          src={resolveImageUrl(b.image)}
                          alt={b.tagline || 'Banner'}
                          className="w-full h-full object-cover"
                          onError={(e) =>
                            handleAdminImageError(
                              e,
                              b.image,
                              'https://placehold.co/1200x600/1e293b/f59e0b?text=Kandy+Cabs'
                            )
                          }
                        />
                      </div>

                      {/* Details */}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {b.isActive ? (
                            <span className="text-[9px] sm:text-[10px] font-extrabold px-1.5 sm:px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded flex items-center gap-1">
                              <span className="w-1.5 h-1.5 bg-emerald-600 rounded-full animate-pulse" />
                              Active
                            </span>
                          ) : (
                            <span className="text-[9px] sm:text-[10px] font-extrabold px-1.5 sm:px-2 py-0.5 bg-slate-200 text-slate-600 rounded">
                              Inactive
                            </span>
                          )}

                          <span className={`text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded border truncate max-w-[260px] ${badgeToneClass}`}>
                            {redirectInfo.badge}
                          </span>
                        </div>

                        <h4 className="text-xs sm:text-sm font-black text-slate-900 mt-1 truncate">
                          {b.tagline || 'Promotional Banner'}
                        </h4>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center space-x-1.5 self-end md:self-center shrink-0">
                      <button
                        onClick={() => handleToggleActive(b)}
                        className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer ${
                          b.isActive
                            ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                        }`}
                      >
                        {b.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        onClick={() => handleOpenEditModal(b)}
                        className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteBanner(b.id)}
                        className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* MODAL: ADD / EDIT BANNER */}
      {showModal && editingBanner && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 my-4 sm:my-8 space-y-4 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3.5">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {editingBanner.id ? 'Edit Promotional Banner' : 'Add Promotional Banner'}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Shown on both Customer App and Website carousel
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 text-2xl font-bold p-1 leading-none cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveBanner} className="space-y-4">
              {/* 1. Banner Image */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                    Banner Image *
                  </label>
                  <div className="flex items-center space-x-1.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setImageInputMode('upload')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        imageInputMode === 'upload'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Upload File
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageInputMode('url')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                        imageInputMode === 'url'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Image URL
                    </button>
                  </div>
                </div>

                {imageInputMode === 'upload' ? (
                  <div className="border-2 border-dashed border-slate-300 hover:border-amber-400 rounded-xl p-4 text-center bg-slate-50 hover:bg-amber-50/20 transition cursor-pointer">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileUpload}
                      className="hidden"
                      id="bannerFileInput"
                    />
                    <label htmlFor="bannerFileInput" className="cursor-pointer block space-y-1">
                      <div className="w-8 h-8 mx-auto text-slate-400 flex items-center justify-center">
                        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                        </svg>
                      </div>
                      <div className="text-xs font-bold text-slate-700">
                        Click to select an image from your computer
                      </div>
                      <div className="text-[11px] text-slate-400">
                        PNG, JPG, or WebP • Recommended 1200×600 px (&lt; 4 MB)
                      </div>
                    </label>
                  </div>
                ) : (
                  <input
                    type="url"
                    placeholder="https://example.com/banner-image.jpg"
                    value={editingBanner.image || ''}
                    onChange={(e) => setEditingBanner({ ...editingBanner, image: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                )}

                {/* Clean Image Preview */}
                {editingBanner.image && (
                  <div className="relative w-full aspect-[2.4/1] rounded-xl overflow-hidden border border-slate-300 bg-slate-100 mt-2">
                    <img
                      src={editingBanner.image}
                      alt="Banner Preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              {/* 2. Banner Label (Optional) */}
              <div>
                <label className="block text-xs font-extrabold text-slate-800 uppercase tracking-wider mb-1">
                  Banner Label (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. EV Cab Launch / Airport Offer"
                  value={editingBanner.tagline || ''}
                  onChange={(e) => setEditingBanner({ ...editingBanner, tagline: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <p className="text-[10px] text-slate-400 mt-0.5">Internal label for the admin list (not shown over the image)</p>
              </div>

              {/* 3. Redirect Behavior */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <label className="block text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                  On Click Redirect To *
                </label>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'NONE', label: 'No Link', desc: 'Banner only' },
                      { id: 'TRANSFER', label: 'Transfer Type', desc: 'Booking tab' },
                      { id: 'URL', label: 'Website URL', desc: 'External link' },
                    ] as const
                  ).map((option) => {
                    const isSelected = resolveRedirectType(editingBanner) === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => handleRedirectTypeChange(option.id)}
                        className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className={`text-xs font-black ${isSelected ? 'text-amber-900' : 'text-slate-800'}`}>
                          {option.label}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{option.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {resolveRedirectType(editingBanner) === 'TRANSFER' && (
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-xs font-extrabold text-slate-800 uppercase tracking-wider mb-1">
                      Select Transfer Type *
                    </label>
                    <select
                      value={editingBanner.category || 'ONEWAY'}
                      onChange={(e) =>
                        setEditingBanner({
                          ...editingBanner,
                          category: e.target.value as TransferCategory,
                        })
                      }
                      className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      {TRANSFER_OPTIONS.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {resolveRedirectType(editingBanner) === 'URL' && (
                  <div className="pt-2 border-t border-slate-200">
                    <label className="block text-xs font-extrabold text-slate-800 uppercase tracking-wider mb-1">
                      Website URL Link *
                    </label>
                    <input
                      type="url"
                      required
                      placeholder="https://www.kandycabs.com/... or https://wa.me/919008090090"
                      value={editingBanner.linkUrl || ''}
                      onChange={(e) => setEditingBanner({ ...editingBanner, linkUrl: e.target.value })}
                      className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                )}
              </div>

              {/* 4. Active Toggle */}
              <div className="flex items-center space-x-2 pt-1">
                <input
                  type="checkbox"
                  id="modalIsActive"
                  checked={editingBanner.isActive ?? true}
                  onChange={(e) => setEditingBanner({ ...editingBanner, isActive: e.target.checked })}
                  className="w-4 h-4 text-amber-500 focus:ring-amber-400 border-slate-300 rounded cursor-pointer"
                />
                <label htmlFor="modalIsActive" className="text-xs font-bold text-slate-700 cursor-pointer">
                  Activate banner immediately on Customer App &amp; Website
                </label>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end space-x-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-black text-slate-950 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 rounded-xl transition shadow-sm cursor-pointer"
                >
                  {saving ? 'Saving...' : editingBanner.id ? 'Save Changes' : 'Publish Banner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
