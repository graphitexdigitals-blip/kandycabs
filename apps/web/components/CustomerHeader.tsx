'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/AuthContext';

interface CustomerHeaderProps {
  onOpenAuth?: () => void;
  activeNav?: 'home' | 'about' | 'support' | 'blog' | 'booking' | 'fleets' | 'bookings';
}

export function CustomerHeader({ onOpenAuth, activeNav = 'home' }: CustomerHeaderProps) {
  const router = useRouter();
  const { user, isAuthenticated, logout } = useAuth();
  const [greeting, setGreeting] = useState('Good Evening');
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) {
      setGreeting('Good Morning');
    } else if (hour < 17) {
      setGreeting('Good Afternoon');
    } else {
      setGreeting('Good Evening');
    }
  }, []);

  // Prevent background scrolling when drawer is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const loggedInName = isAuthenticated ? (user?.fullName || (user?.phone ? `+91 ${user.phone.slice(-10)}` : '')) : '';

  return (
    <header className="bg-[#162232] text-white sticky top-0 z-40 shadow-md">
      <div className="max-w-6xl xl:max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 py-2 sm:py-2.5 flex items-center justify-between relative">
        {/* Left: Brand Logo */}
        <Link href="/" className="flex items-center gap-2 group z-10 flex-shrink-0">
          <div className="relative h-7 sm:h-9 w-20 sm:w-28">
            <Image
              src="/images/logo-white.png"
              alt="Kandy Cabs Logo"
              fill
              className="object-contain"
              priority
            />
          </div>
        </Link>

        {/* Center Tagline in Header 1 */}
        <div className="hidden sm:flex items-center justify-center absolute left-1/2 -translate-x-1/2 pointer-events-none">
          <span className="text-xs md:text-sm font-bold tracking-wider text-slate-200 uppercase whitespace-nowrap">
            Your Journey <span className="text-[#f0750f] mx-1">•</span> Our Responsibility
          </span>
        </div>

        {/* Right Section: Since 2012 Badge, Good Evening [User] / Sign In (Desktop), and Hamburger Toggle (Mobile/Tab) */}
        <div className="flex items-center gap-2.5 sm:gap-4 z-10 flex-shrink-0">
          {/* Since 2012 Badge */}
          <div className="hidden lg:flex items-center select-none">
            <div className="leading-tight">
              <p className="text-xs font-extrabold text-[#f0750f] tracking-wide">Since 2012</p>
              <p className="text-[10.5px] font-medium text-slate-200">14 Years on These Roads</p>
            </div>
          </div>

          {/* User Profile / Greeting: Visible on Desktop (lg+) only */}
          {isAuthenticated && loggedInName ? (
            <div className="relative hidden lg:block">
              <div
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="flex flex-col items-start cursor-pointer select-none group min-w-0 px-1 py-0.5"
              >
                <span className="text-[10px] sm:text-xs text-slate-300 font-medium leading-tight truncate block">
                  {greeting}
                </span>
                <span className="text-xs sm:text-sm font-extrabold text-[#f0750f] tracking-wide flex items-center gap-1 group-hover:text-orange-400 transition-colors truncate">
                  <span className="truncate max-w-[120px] xl:max-w-[160px]">{loggedInName}</span>
                  <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#f0750f] group-hover:text-orange-400 transition-colors flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
                  </svg>
                </span>
              </div>

              {/* User Dropdown Menu (Desktop) */}
              {showUserMenu && (
                <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-xl shadow-xl py-2 z-50 text-slate-800 border border-slate-100 animate-in fade-in slide-in-from-top-2 duration-150 text-left">
                  <div className="px-4 py-2 border-b border-slate-100">
                    <p className="text-xs text-slate-400">Signed in as</p>
                    <p className="text-sm font-semibold truncate text-slate-800">{user?.fullName || 'User'}</p>
                    <p className="text-xs text-slate-500 truncate">{user?.phone ? `+91 ${user.phone.slice(-10)}` : ''}</p>
                  </div>
                  <Link
                    href="/customer/dashboard"
                    onClick={() => setShowUserMenu(false)}
                    className="flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#f0750f]"
                  >
                    <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    My Bookings
                  </Link>
                  <button
                    onClick={async () => {
                      setShowUserMenu(false);
                      try {
                        await logout();
                      } catch (_) {}
                      router.push('/');
                    }}
                    className="w-full text-left flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                    </svg>
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : !isAuthenticated ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden lg:flex px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-md font-bold text-[11px] sm:text-xs text-white bg-[#f0750f] hover:bg-[#ea580c] border border-[#f0750f] transition-all items-center gap-1 active:scale-95 flex-shrink-0"
            >
              <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
              </svg>
              <span>Sign In</span>
            </button>
          ) : null}

          {/* Mobile & Tablet Menu Hamburger Button (Visible on screens < lg) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden p-1.5 sm:p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors flex items-center justify-center flex-shrink-0"
          >
            <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        </div>
      </div>

      {/* Header 2 (2nd Bottom Bar): Home, About, Support, Blog & Download App (Desktop only) */}
      <div className="hidden lg:block border-t border-white/20 bg-[#162232]">
        <div className="max-w-6xl xl:max-w-7xl mx-auto px-2.5 sm:px-4 md:px-6 py-1.5 relative flex items-center justify-between sm:justify-end gap-2">
          <nav className="flex items-center gap-4 sm:gap-6 md:gap-8 overflow-x-auto scrollbar-none sm:absolute sm:left-1/2 sm:-translate-x-1/2">
            <Link
              href="/"
              className={`text-xs sm:text-sm font-bold tracking-wide transition-all py-0.5 whitespace-nowrap ${
                activeNav === 'home'
                  ? 'text-[#f0750f] border-b-2 border-[#f0750f]'
                  : 'text-slate-200 hover:text-[#f0750f]'
              }`}
            >
              Home
            </Link>
            <Link
              href="/about"
              className={`text-xs sm:text-sm font-bold tracking-wide transition-all py-0.5 whitespace-nowrap ${
                activeNav === 'about'
                  ? 'text-[#f0750f] border-b-2 border-[#f0750f]'
                  : 'text-slate-200 hover:text-[#f0750f]'
              }`}
            >
              About
            </Link>
            <Link
              href="/support"
              className={`text-xs sm:text-sm font-bold tracking-wide transition-all py-0.5 whitespace-nowrap ${
                activeNav === 'support'
                  ? 'text-[#f0750f] border-b-2 border-[#f0750f]'
                  : 'text-slate-200 hover:text-[#f0750f]'
              }`}
            >
              Support
            </Link>
            <Link
              href="/blog"
              className={`text-xs sm:text-sm font-bold tracking-wide transition-all py-0.5 whitespace-nowrap ${
                activeNav === 'blog'
                  ? 'text-[#f0750f] border-b-2 border-[#f0750f]'
                  : 'text-slate-200 hover:text-[#f0750f]'
              }`}
            >
              Blog
            </Link>
          </nav>

          <a
            href="/kandy-cabs-customer.apk"
            download="kandy-cabs-customer.apk"
            className="px-2.5 py-1 sm:px-3 sm:py-1 rounded-md font-bold text-[11px] sm:text-xs text-white bg-[#f0750f] hover:bg-[#ea580c] border border-[#f0750f] transition-all flex items-center gap-1.5 active:scale-95 flex-shrink-0"
            title="Download Kandy Cabs Customer App"
          >
            <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            <span>Download App</span>
          </a>
        </div>
      </div>

      {/* Full-Height Slide-Over Drawer (Smooth Right-to-Left Slide Transition on Mobile & Tablet) */}
      <div
        className={`fixed inset-0 z-50 lg:hidden transition-[visibility] duration-300 ${
          mobileMenuOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none delay-300'
        }`}
      >
        {/* Backdrop Overlay with smooth fade */}
        <div
          onClick={() => setMobileMenuOpen(false)}
          className={`fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ease-in-out ${
            mobileMenuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Side Drawer Panel (White Background with smooth right-to-left slide transition) */}
        <div
          className={`fixed top-0 right-0 bottom-0 h-full w-full sm:w-80 md:w-96 max-w-full bg-white text-slate-800 z-50 shadow-2xl flex flex-col justify-between p-4 sm:p-5 border-l border-slate-100 transform transition-transform duration-300 ease-out will-change-transform ${
            mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
            {/* Top Area: Header, User Profile Card, Nav Links */}
            <div className="flex flex-col space-y-3.5 overflow-y-auto">
              {/* Drawer Top Bar: Brand Logo & Close Button */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="relative h-7 sm:h-8 w-24 sm:w-28">
                  <Image
                    src="/images/logo.png"
                    alt="Kandy Cabs Logo"
                    fill
                    className="object-contain"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1 sm:p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                  aria-label="Close menu"
                >
                  <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* User Profile Card inside Hamburger Drawer */}
              {isAuthenticated && loggedInName && (
                <div className="bg-slate-50/90 rounded-xl px-3.5 py-2.5 sm:px-4 sm:py-3 border border-slate-200/80 shadow-sm -mt-0.5">
                  <div className="flex items-center gap-2.5 sm:gap-3">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-orange-100/90 border border-orange-200 text-[#f0750f] font-black text-sm sm:text-base flex items-center justify-center flex-shrink-0">
                      {loggedInName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] sm:text-[11px] text-slate-500 font-medium leading-none">{greeting}</p>
                      <p className="text-xs sm:text-sm font-extrabold text-[#f0750f] tracking-wide truncate mt-0.5">{loggedInName}</p>
                      {user?.phone && (
                        <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5 leading-none">+91 {user.phone.slice(-10)}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Navigation Links inside Drawer */}
              <div className="space-y-1.5 pt-1">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all ${
                    activeNav === 'home'
                      ? 'bg-[#f0750f] text-white shadow-md shadow-orange-500/20'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <svg className="w-5 h-5 text-current flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />
                  </svg>
                  Home
                </Link>

                <Link
                  href="/about"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all ${
                    activeNav === 'about'
                      ? 'bg-[#f0750f] text-white shadow-md shadow-orange-500/20'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <svg className="w-5 h-5 text-current flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  About
                </Link>

                <Link
                  href="/support"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all ${
                    activeNav === 'support'
                      ? 'bg-[#f0750f] text-white shadow-md shadow-orange-500/20'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <svg className="w-5 h-5 text-current flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 18v-6a9 9 0 0118 0v6" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" />
                  </svg>
                  Support
                </Link>

                <Link
                  href="/blog"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all ${
                    activeNav === 'blog'
                      ? 'bg-[#f0750f] text-white shadow-md shadow-orange-500/20'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <svg className="w-5 h-5 text-current flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z" />
                  </svg>
                  Blog & Travel Guides
                </Link>

                {isAuthenticated && (
                  <Link
                    href="/customer/dashboard"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all ${
                      activeNav === 'bookings'
                        ? 'bg-[#f0750f] text-white shadow-md shadow-orange-500/20'
                        : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <svg className="w-5 h-5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    My Bookings
                  </Link>
                )}

                <a
                  href="/kandy-cabs-customer.apk"
                  download="kandy-cabs-customer.apk"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-all"
                >
                  <svg className="w-5 h-5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  Download App
                </a>
              </div>
            </div>

            {/* Bottom Section: Sign In / Sign Out Button Pinned at Bottom */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              {isAuthenticated ? (
                <button
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    try {
                      await logout();
                    } catch (_) {}
                    router.push('/');
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 rounded-xl border border-red-200 transition-colors active:scale-98"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                  </svg>
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth?.();
                  }}
                  className="w-full px-4 py-3 rounded-xl font-bold text-sm text-white bg-[#f0750f] hover:bg-[#d96509] transition-colors flex items-center justify-center gap-2 shadow-md active:scale-95"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
                  </svg>
                  Sign In / Register
                </button>
              )}
              <p className="text-center text-[10px] text-slate-400 font-medium">
                Kandy Cabs • Safe | Reliable | Hassle-Free
              </p>
            </div>
          </div>
        </div>
    </header>
  );
}
