'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AdminNavbar } from '@/components/AdminNavbar';
import { resolveImageUrl, handleAdminImageError } from '@/lib/resolveImageUrl';

export const dynamic = 'force-dynamic';

interface CustomerRecord {
  id: string;
  userId: string;
  fullName: string;
  phone: string;
  email: string;
  preferredLanguage: string;
  profilePhoto: string | null;
  hasActiveSession: boolean;
  sessionVersion: number;
  roles: string[];
  joinedAt: string | null;
  totalBookings: number;
  completedBookings: number;
  cancelledBookings: number;
  totalSpent: number;
  lastBookingRef: string | null;
  lastBookingStatus: string | null;
  lastBookingAt: string | null;
}

const LANG_LABEL: Record<string, string> = {
  en: 'English',
  kn: 'ಕನ್ನಡ (Kannada)',
  hi: 'हिन्दी (Hindi)',
};

export default function AdminCustomersPage() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState({
    totalCustomers: 0,
    withEmailCount: 0,
    activeSessionCount: 0,
    totalBookingsCount: 0,
  });
  const [pagination, setPagination] = useState({
    totalCount: 0,
    totalPages: 1,
    limit: 30,
    page: 1,
  });

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '30',
        ...(search ? { search } : {}),
      });
      const res = await fetch(`/api/admin/customers?${params}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.customers || []);
        if (data.summary) setSummary(data.summary);
        if (data.pagination) setPagination(data.pagination);
      }
    } catch (err) {
      console.error('Failed to load customers:', err);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatDateTime = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-[#f4f7fc] text-slate-900 flex flex-col font-sans">
      <AdminNavbar />

      <main className="flex-1 w-full px-4 sm:px-6 lg:pl-6 lg:pr-72 py-4 sm:py-6 space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
              Registered &amp; Logged-In Customers
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              All customer accounts who have signed in via the Customer App or Website
            </p>
          </div>
          <button
            onClick={() => fetchCustomers()}
            className="self-end sm:self-auto px-3.5 py-2 bg-slate-50 hover:bg-slate-100 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 transition shadow-2xs shrink-0"
          >
            Refresh
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Customers
            </span>
            <p className="text-2xl font-black text-slate-900 mt-1">{summary.totalCustomers}</p>
            <span className="text-[11px] text-slate-500">Registered accounts</span>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Active App Logins
            </span>
            <p className="text-2xl font-black text-emerald-600 mt-1">{summary.activeSessionCount}</p>
            <span className="text-[11px] text-slate-500">Devices currently signed in</span>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Email / GST Provided
            </span>
            <p className="text-2xl font-black text-blue-600 mt-1">{summary.withEmailCount}</p>
            <span className="text-[11px] text-slate-500">With invoice email</span>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Rides Booked
            </span>
            <p className="text-2xl font-black text-orange-600 mt-1">{summary.totalBookingsCount}</p>
            <span className="text-[11px] text-slate-500">Across all customers</span>
          </div>
        </div>

        {/* Search Bar */}
        <form
          onSubmit={handleSearchSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center shadow-xs"
        >
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by customer name, mobile number, or email..."
            className="flex-1 px-3.5 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500 focus:bg-white"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded-xl transition"
            >
              Search
            </button>
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearch('');
                  setPage(1);
                }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition"
              >
                Clear
              </button>
            )}
          </div>
        </form>

        {/* Customers Table / Cards */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">Loading customers...</div>
          ) : customers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No customers found{search ? ` matching "${search}"` : ''}.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Contact Details</th>
                      <th className="py-3 px-4">Language</th>
                      <th className="py-3 px-4">Session Status</th>
                      <th className="py-3 px-4">Bookings &amp; Spend</th>
                      <th className="py-3 px-4">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {customers.map((c) => {
                      const initial = (c.fullName || c.phone || 'K').replace(/^\+91/, '').charAt(0).toUpperCase();
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              {c.profilePhoto ? (
                                <img
                                  src={resolveImageUrl(c.profilePhoto)}
                                  alt={c.fullName || 'Customer'}
                                  className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                                  onError={(e) => handleAdminImageError(e, c.profilePhoto)}
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center text-sm shrink-0">
                                  {initial}
                                </div>
                              )}
                              <div>
                                <div className="font-bold text-slate-900 text-sm">
                                  {c.fullName || (
                                    <span className="text-slate-400 italic font-medium">Name Not Provided</span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono">
                                  ID: {c.id.slice(0, 12)}...
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <a
                              href={`tel:${c.phone}`}
                              className="font-bold text-slate-800 hover:text-orange-600 block"
                            >
                              {c.phone || '—'}
                            </a>
                            <span className="text-[11px] text-slate-500 block mt-0.5">
                              {c.email || 'No email'}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                              {LANG_LABEL[c.preferredLanguage] || c.preferredLanguage || 'English'}
                            </span>
                          </td>

                          <td className="py-3 px-4">
                            {c.hasActiveSession ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                                Signed Out
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">
                              {c.totalBookings} {c.totalBookings === 1 ? 'Ride' : 'Rides'}
                              {c.totalSpent > 0 && (
                                <span className="text-emerald-700 ml-1.5">
                                  (₹{Math.round(c.totalSpent).toLocaleString('en-IN')})
                                </span>
                              )}
                            </div>
                            {c.lastBookingRef ? (
                              <span className="text-[11px] text-slate-500 block mt-0.5">
                                Latest: {c.lastBookingRef} • {c.lastBookingStatus}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 block mt-0.5">No bookings yet</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                            {formatDateTime(c.joinedAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {customers.map((c) => {
                  const initial = (c.fullName || c.phone || 'K').replace(/^\+91/, '').charAt(0).toUpperCase();
                  return (
                    <div key={c.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          {c.profilePhoto ? (
                            <img
                              src={resolveImageUrl(c.profilePhoto)}
                              alt={c.fullName || 'Customer'}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200"
                              onError={(e) => handleAdminImageError(e, c.profilePhoto)}
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-orange-100 text-orange-700 font-bold flex items-center justify-center text-sm">
                              {initial}
                            </div>
                          )}
                          <div>
                            <div className="font-bold text-slate-900 text-sm">
                              {c.fullName || 'Name Not Provided'}
                            </div>
                            <a href={`tel:${c.phone}`} className="text-xs font-semibold text-orange-600">
                              {c.phone}
                            </a>
                          </div>
                        </div>
                        {c.hasActiveSession && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Active
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl p-2.5">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Email</span>
                          <span className="font-medium break-all">{c.email || '—'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Language</span>
                          <span className="font-medium">
                            {LANG_LABEL[c.preferredLanguage] || c.preferredLanguage || 'English'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Rides</span>
                          <span className="font-bold text-slate-900">
                            {c.totalBookings} (₹{Math.round(c.totalSpent).toLocaleString('en-IN')})
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Joined</span>
                          <span className="font-medium">{formatDate(c.joinedAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                  <span>
                    Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong> (
                    {pagination.totalCount} total)
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold disabled:opacity-40"
                    >
                      Previous
                    </button>
                    <button
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
