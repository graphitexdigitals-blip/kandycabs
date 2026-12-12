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
        src="/images/kandy-cabs-ratings-banner.jpg"
        alt="Kandy Cabs Ratings & Reviews - App Store 4.8, Google 4.8, Play Store 4.9"
        className="w-full h-auto object-contain rounded-xl sm:rounded-2xl select-none"
        loading="eager"
      />
    </div>
  );

  return (
    <div className={`w-full max-w-md md:max-w-lg lg:max-w-xl mx-auto ${className}`}>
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
