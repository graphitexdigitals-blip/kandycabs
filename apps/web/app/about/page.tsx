'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CustomerHeader } from '@/components/CustomerHeader';
import { WebAuthModal } from '@/components/WebAuthModal';

export default function AboutPage() {
  const [authModalOpen, setAuthModalOpen] = useState(false);

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans">
      <CustomerHeader activeNav="about" onOpenAuth={() => setAuthModalOpen(true)} />

      {/* Main Content Area - Simple, Editorial & Clean (No Cards, No Fleets) */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-4 sm:px-6 py-10 sm:py-16">
        {/* Header Title Section */}
        <div className="border-b border-slate-200 pb-8 mb-10">
          <span className="text-xs font-semibold text-[#f0750f] tracking-widest uppercase block mb-2">
            About Kandy Cabs
          </span>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-slate-900 tracking-tight leading-snug">
            Safe, Reliable & Hassle-Free Travel Since 2012
          </h1>
          <p className="text-sm sm:text-base text-slate-500 mt-2 font-normal">
            14 Years of Experience on the Roads of Karnataka and South India
          </p>
        </div>

        {/* Narrative & Founder Image Section */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-start mb-12">
          {/* Left: Detailed Story Prose */}
          <div className="md:col-span-7 lg:col-span-8 space-y-5 text-slate-700 text-sm sm:text-base leading-relaxed">
            <p>
              <strong>Kandy Cabs</strong> is a trusted travel and transportation service provider, established in 2012, committed to delivering safe, reliable, and hassle-free travel experiences. With 14 years of experience on the roads, we strive to provide professional service, comfortable journeys, and dependable transportation solutions for individuals, families, businesses, and groups.
            </p>
            <p>
              We specialize in <strong>Outstation One-Way Drops, Outstation Round Trips, Local Travel Packages, Airport Transfers, Corporate Travel Services, and Pilgrimage Tours</strong>. Our services are designed to meet diverse travel needs with a focus on punctuality, customer satisfaction, safety, and transparency.
            </p>
            <p>
              At Kandy Cabs, we believe every journey deserves care, comfort, and reliability. Our commitment is to make every trip smooth and convenient through professional coordination, well-maintained vehicles, and dedicated customer support.
            </p>
            <p>
              Whether you are travelling for business, leisure, airport transfers, or religious visits, Kandy Cabs is committed to making your journey comfortable and worry-free.
            </p>
          </div>

          {/* Right: Founder Sample Image & Caption */}
          <div className="md:col-span-5 lg:col-span-4">
            <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100">
              <div className="relative aspect-[4/5] w-full rounded-xl overflow-hidden bg-slate-200">
                <img
                  src="/images/founder-sample.jpg"
                  alt="Founder, Kandy Cabs"
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div className="mt-3 px-1">
                <h3 className="text-sm font-bold text-slate-900">Leadership & Founder</h3>
                <span className="text-xs text-[#f0750f] font-semibold block">Founder & Managing Director</span>
                <p className="text-xs text-slate-500 italic mt-2 leading-relaxed border-t border-slate-200/80 pt-2">
                  &ldquo;Every trip is a personal responsibility. From our very first ride in 2012 to today, our philosophy remains unchanged: treat every traveler with care, transparency, and dependable punctuality.&rdquo;
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Extended Section: Our Journey & Milestones */}
        <section className="border-t border-slate-200 pt-10 mb-12">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-4">
            Our Journey & Milestone Timeline
          </h2>
          <div className="space-y-4 text-sm sm:text-base text-slate-700 leading-relaxed">
            <p>
              Starting in 2012 with a modest fleet and a passionate team in Mangaluru, Kandy Cabs recognized the critical need for transparent, surge-free travel across the Coastal Karnataka and Western Ghats corridors. Over the past 14 years, we have safely chauffeured tens of thousands of passengers across Bengaluru, Mysuru, Udupi, Coorg, Chikmagalur, Kasaragod, Goa, and beyond.
            </p>
            <p>
              Today, our operations blend experienced highway drivers with digital pre-booking convenience, ensuring round-the-clock availability for family vacations, emergency airport departures, corporate events, and sacred pilgrimage circuits.
            </p>
          </div>
        </section>

        {/* Extended Section: What We Specialize In */}
        <section className="border-t border-slate-200 pt-10 mb-12">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-4">
            Our Comprehensive Travel Services
          </h2>
          <ul className="space-y-3 text-sm sm:text-base text-slate-700 leading-relaxed list-disc list-inside">
            <li>
              <strong>Outstation One-Way Drops:</strong> Pay only for the distance you travel with zero return fare charges between key South Indian cities.
            </li>
            <li>
              <strong>Outstation Round Trips & Sightseeing:</strong> Multi-day holiday packages with experienced drivers who double as local route advisors.
            </li>
            <li>
              <strong>24/7 Airport Transfers:</strong> Punctual pickups and drops for Mangaluru International Airport (IXE) and Kempegowda International Airport (BLR) with flight tracking.
            </li>
            <li>
              <strong>Temple & Pilgrimage Circuits:</strong> Respectful, unhurried darshan tours covering Kukke Subramanya, Dharmasthala, Kateel, Kollur Mookambika, Murudeshwar, and Gokarna.
            </li>
            <li>
              <strong>Corporate & Executive Travel:</strong> Clean, quiet, and air-conditioned travel solutions tailored for business meetings, conferences, and delegatory visits.
            </li>
            <li>
              <strong>Local Hourly City Rentals:</strong> Flexible 4-hour, 8-hour, and full-day cabs for hospital visits, shopping tours, and family outings.
            </li>
          </ul>
        </section>

        {/* Extended Section: The Kandy Cabs Promise */}
        <section className="border-t border-slate-200 pt-10 mb-12">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mb-4">
            The Kandy Cabs Core Promise
          </h2>
          <div className="space-y-4 text-sm sm:text-base text-slate-700 leading-relaxed">
            <p>
              <strong>1. Zero Hidden Charges:</strong> All tolls, driver allowances, state permits, and GST are calculated upfront with 100% transparency.
            </p>
            <p>
              <strong>2. Punctuality Guarantee:</strong> Our chauffeurs arrive at least 15 minutes before your scheduled departure time so you never miss a flight, train, or meeting.
            </p>
            <p>
              <strong>3. Verified Chauffeurs:</strong> Every driver partner undergoes background verification, commercial license vetting, and defensive highway training.
            </p>
            <p>
              <strong>4. Vehicle Sanitation & Safety:</strong> Every cab is thoroughly cleaned, mechanically inspected, and GPS-monitored before dispatch.
            </p>
          </div>
        </section>

        {/* Brand Contact & Details */}
        <section className="border-t border-slate-200 pt-10 pb-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div>
              <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">
                KANDY CABS
              </h3>
              <p className="text-xs font-bold text-[#f0750f] uppercase tracking-wider mt-0.5">
                Safe | Reliable | Hassle-Free
              </p>
              <div className="mt-3 text-xs sm:text-sm text-slate-600 space-y-1">
                <p>
                  <strong>Website:</strong>{' '}
                  <a href="https://www.kandycabs.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                    www.kandycabs.com
                  </a>
                </p>
                <p>
                  <strong>Email:</strong>{' '}
                  <a href="mailto:kandycabsmlr@gmail.com" className="text-blue-600 hover:underline">
                    kandycabsmlr@gmail.com
                  </a>
                </p>
                <p>
                  <strong>Customer Helpline:</strong> +91 9481086058
                </p>
              </div>
            </div>

            <Link
              href="/"
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#f0750f] hover:bg-[#d96509] text-white font-bold text-sm rounded-xl shadow-sm transition active:scale-95 flex-shrink-0"
            >
              <span>Book Your Cab Online</span>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </Link>
          </div>
        </section>
      </main>

      {/* Simple Footer */}
      <footer className="bg-white border-t border-slate-200 py-3 px-4 text-center text-xs text-slate-500">
        <p>&copy; {new Date().getFullYear()} Kandy Cabs. Safe | Reliable | Hassle-Free. All rights reserved.</p>
        <p className="mt-1">
          Website: <a href="https://www.kandycabs.com" className="hover:underline">www.kandycabs.com</a> &bull; Email: <a href="mailto:kandycabsmlr@gmail.com" className="hover:underline">kandycabsmlr@gmail.com</a>
        </p>
      </footer>

      {/* Web Auth Modal */}
      <WebAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
