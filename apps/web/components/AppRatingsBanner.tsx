'use client';

import React from 'react';
import Link from 'next/link';

interface AppRatingsBannerProps {
  className?: string;
  ctaMode?: 'playstore' | 'book';
}

export function AppRatingsBanner({ className = '', ctaMode = 'playstore' }: AppRatingsBannerProps) {
  const content = (
    <div className="relative w-full overflow-hidden rounded-xl sm:rounded-2xl transition-all duration-300 hover:shadow-lg hover:brightness-[1.02] active:scale-[0.995]">
      <img
        src="/images/kandy-cabs-app-banner-mobile.png"
        alt="KANDY CABS - Safe, Reliable, Hassle Free | Download on Play Store"
        className="w-full h-auto object-contain block sm:hidden rounded-xl select-none"
        loading="eager"
      />
      <img
        src="/images/kandy-cabs-app-banner.png"
        alt="KANDY CABS - Safe, Reliable, Hassle Free | Verified Drivers, Fixed Fare, Instant Booking"
        className="w-full h-auto object-contain hidden sm:block rounded-xl sm:rounded-2xl select-none"
        loading="eager"
      />
    </div>
  );

  return (
    <div className={`w-full max-w-4xl mx-auto ${className}`}>
      {ctaMode === 'book' ? (
        <Link
          href="/"
          title="Book a Cab with Kandy Cabs"
          className="block w-full focus:outline-hidden"
        >
          {content}
        </Link>
      ) : (
        <a
          href="/kandy-cabs-customer.apk"
          download="kandy-cabs-customer.apk"
          title="Download Kandy Cabs on Google Play Store"
          className="block w-full focus:outline-hidden cursor-pointer"
        >
          {content}
        </a>
      )}
    </div>
  );
}
