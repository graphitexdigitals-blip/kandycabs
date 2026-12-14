'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { CustomerHeader } from '@/components/CustomerHeader';
import { WebAuthModal } from '@/components/WebAuthModal';

interface FAQItem {
  id: string;
  category: 'booking' | 'payment' | 'cancellation' | 'driver' | 'app';
  q: string;
  a: string;
  tags?: string[];
}

const FAQ_CATEGORIES = [
  { id: 'all', label: 'FAQs' },
  { id: 'booking', label: 'Booking Support' },
  { id: 'payment', label: 'Payment Issues' },
  { id: 'cancellation', label: 'Cancellation & Refunds' },
  { id: 'driver', label: 'Driver & Trip Support' },
  { id: 'app', label: 'App Support' },
] as const;

const ALL_FAQS: FAQItem[] = [
  // Booking Support
  {
    id: 'faq-b1',
    category: 'booking',
    q: 'How do I book a cab with KANDY CABS?',
    a: 'Open the website or app, select your pickup and drop-off locations, choose your travel type (One Way, Round Trip, or Local Airport) and preferred vehicle, review the fixed fare and trip details, and proceed to confirmation. Once confirmed, you can track driver assignment in My Bookings.',
    tags: ['book', 'booking', 'reserve', 'how to book', 'ride', 'cab']
  },
  {
    id: 'faq-b2',
    category: 'booking',
    q: 'How do I select my pickup location?',
    a: 'Enter your pickup address in the location search bar or select your city and landmark. Check the displayed city, landmark, and building name carefully before confirming your booking.',
    tags: ['pickup', 'location', 'address', 'pin', 'map', 'start']
  },
  {
    id: 'faq-b3',
    category: 'booking',
    q: 'How do I choose a vehicle?',
    a: 'Select from the available vehicle categories displayed for your route (e.g. Sedan, Ertiga, Innova, Crysta). Review seating capacity, luggage capability, AC amenities, and all-inclusive transparent fare before confirming.',
    tags: ['vehicle', 'car', 'sedan', 'ertiga', 'innova', 'crysta', 'suv', 'seating']
  },
  {
    id: 'faq-b4',
    category: 'booking',
    q: 'Where can I find my booking details?',
    a: 'Go to "My Bookings" in the navigation bar at any time to view your booking reference, status, assigned driver details, vehicle registration, travel schedule, and payment summary.',
    tags: ['details', 'my bookings', 'status', 'reference', 'driver details', 'vehicle']
  },
  {
    id: 'faq-b5',
    category: 'booking',
    q: 'Can I book a cab for someone else?',
    a: 'Yes. In the passenger details step during booking, enter the actual passenger\'s name and mobile number. All trip updates, driver assignment details, and OTP will be sent directly to their phone.',
    tags: ['someone else', 'friend', 'family', 'guest', 'passenger', 'book for other']
  },

  // Payment Issues
  {
    id: 'faq-p1',
    category: 'payment',
    q: 'How is the fare calculated?',
    a: 'Your fare is transparent and all-inclusive. It is calculated based on vehicle class, trip type, total distance/package kilometres, driver allowance, and toll estimates. Review the complete fare breakdown on the summary screen before confirmation.',
    tags: ['fare', 'price', 'pricing', 'cost', 'calculate', 'surge', 'rate']
  },
  {
    id: 'faq-p2',
    category: 'payment',
    q: 'Are tolls, state permits, and driver allowance included?',
    a: 'Yes, our fare calculator transparently breaks down the estimated fare, driver allowance, GST, and advance amount before you confirm. Any state entry taxes or parking fees will be clearly documented on your digital invoice.',
    tags: ['toll', 'permit', 'allowance', 'state permit', 'taxes', 'charges']
  },
  {
    id: 'faq-p3',
    category: 'payment',
    q: 'How can I make a payment?',
    a: 'You can pay securely online via UPI, Credit/Debit cards, Net Banking, or pay directly to the driver via cash or UPI upon trip completion, depending on the booking configuration.',
    tags: ['payment', 'pay', 'upi', 'card', 'cash', 'net banking', 'method']
  },
  {
    id: 'faq-p4',
    category: 'payment',
    q: 'Why did my payment fail?',
    a: 'Check your internet connection and bank UPI limits. Do not immediately pay again if the amount may have been debited. Check "My Bookings" first. If the amount was deducted without confirmation, contact Support (+91 9481086058) with your bank transaction UTR reference.',
    tags: ['failed', 'payment failed', 'deducted', 'debited', 'upi failed', 'transaction']
  },
  {
    id: 'faq-p5',
    category: 'payment',
    q: 'How can I check my advance payment?',
    a: 'Open "My Bookings", select your booking card, and review the Payment Breakdown. It displays the advance paid, balance due to the driver, and payment mode.',
    tags: ['advance', 'deposit', 'balance', 'receipt', 'payment status']
  },
  {
    id: 'faq-p6',
    category: 'payment',
    q: 'Will I get a tax invoice for my booking?',
    a: 'Yes. Official GST-compliant tax invoices are automatically generated upon trip completion. You can download your invoice directly from My Bookings or request a copy sent to your email.',
    tags: ['invoice', 'tax', 'bill', 'receipt', 'gst', 'business']
  },

  // Cancellation and Refunds
  {
    id: 'faq-c1',
    category: 'cancellation',
    q: 'Can I cancel or reschedule my booking?',
    a: 'Open "My Bookings", select the active booking, and tap "Cancel Booking". Free cancellation is available up to 3 hours prior to scheduled departure. Cancellations within 3 hours incur a nominal cancellation fee (₹500 for Sedans, ₹1000 for SUVs and larger fleets).',
    tags: ['cancel', 'cancellation', 'reschedule', 'change date', 'modify']
  },
  {
    id: 'faq-c2',
    category: 'cancellation',
    q: 'Will I receive a refund after cancellation?',
    a: 'If your booking is eligible for a refund under our cancellation policy, the refund is initiated automatically to your original source of payment (UPI, Bank Account, or Card).',
    tags: ['refund', 'money back', 'cancellation refund', 'return']
  },
  {
    id: 'faq-c3',
    category: 'cancellation',
    q: 'How long does a refund take?',
    a: 'UPI and wallet refunds are processed within 24 to 48 hours. Bank account and credit/debit card refunds typically reflect within 3 to 7 business days depending on your issuing bank.',
    tags: ['refund timeline', 'how long', 'days', 'time', 'delay']
  },

  // Driver and Trip Support
  {
    id: 'faq-d1',
    category: 'driver',
    q: 'How will I receive my driver and vehicle details?',
    a: 'Once a driver partner is dispatched for your ride, you will receive an SMS and WhatsApp update with driver details, car registration number, and live tracking.',
    tags: ['driver details', 'vehicle details', 'dispatch', 'sms', 'whatsapp']
  },
  {
    id: 'faq-d2',
    category: 'driver',
    q: 'How can I contact my assigned driver?',
    a: 'Once a driver is assigned (usually 1-2 hours before outstation trips or immediately for instant rides), their name, phone number, vehicle model, and registration plate appear on your active booking card with a direct "Call Driver" button.',
    tags: ['driver', 'contact driver', 'call driver', 'number', 'assigned']
  },
  {
    id: 'faq-d3',
    category: 'driver',
    q: 'What should I do if my driver is delayed?',
    a: 'Check the live trip tracking on the booking card or call your assigned driver. If the driver is unreachable or delayed beyond 15 minutes, tap App Support Helpline or Call Us immediately at +91 9481086058 for backup vehicle dispatch.',
    tags: ['delay', 'late', 'driver late', 'waiting', 'not arrived']
  },
  {
    id: 'faq-d4',
    category: 'driver',
    q: 'What if my flight or train is delayed?',
    a: 'For airport and railway station pickups, our drivers monitor flight and train arrival timings. Free waiting time is provided for scheduled airport pickups.',
    tags: ['flight delay', 'train delay', 'late flight', 'waiting time', 'airport delay']
  },
  {
    id: 'faq-d5',
    category: 'driver',
    q: 'Why do I need to provide an OTP?',
    a: 'A unique 4-digit Ride Start OTP protects your safety by ensuring only authorized passengers board the designated cab. Share your OTP with the driver only after verifying the vehicle registration number and sitting safely inside.',
    tags: ['otp', 'pin', 'verification', 'start trip', 'security']
  },
  {
    id: 'faq-d6',
    category: 'driver',
    q: 'What should I do if the driver or vehicle details do not match?',
    a: 'Do NOT board the vehicle if the license plate or driver differs from your booking card. Call our 24x7 Customer Helpline (+91 9481086058) immediately. For immediate personal danger, call Police Emergency (112).',
    tags: ['mismatch', 'wrong vehicle', 'different car', 'safety', 'danger', 'fraud']
  },
  {
    id: 'faq-d7',
    category: 'driver',
    q: 'What should I do if I leave an item in the cab?',
    a: 'Contact our support desk immediately at +91 9481086058 with your booking reference, travel date, and description of the lost item. We will contact the assigned chauffeur to retrieve and return your belongings.',
    tags: ['lost', 'lost item', 'left in cab', 'forgot', 'belongings', 'bag']
  },

  // App Support
  {
    id: 'faq-a1',
    category: 'app',
    q: 'I cannot log in. What should I do?',
    a: 'Verify your 10-digit mobile number and mobile network. If you do not receive the SMS OTP, wait 30 seconds before tapping "Resend OTP". If the issue persists, contact App Support at +91 9481086058.',
    tags: ['login', 'sign in', 'cannot log in', 'account', 'phone number']
  },
  {
    id: 'faq-a2',
    category: 'app',
    q: 'I am not receiving my OTP.',
    a: 'Ensure your SIM has active SMS service and no DND blocking on transactional messages. Restart the app or check if airplane mode is off. You can also tap App Support Helpline for immediate technical resolution.',
    tags: ['otp issue', 'not receiving otp', 'sms', 'code']
  },
  {
    id: 'faq-a3',
    category: 'app',
    q: 'The app is not showing my current location.',
    a: 'Go to your phone\'s Settings > Apps > KANDY CABS > Permissions, and enable "Location" set to "Allow while using the app" with "Precise Location" enabled. Also check that your device GPS is switched on.',
    tags: ['gps', 'location', 'permission', 'map not working', 'accuracy']
  },
  {
    id: 'faq-a4',
    category: 'app',
    q: 'I am not receiving trip notifications.',
    a: 'Ensure push notifications are allowed in your device Settings for KANDY CABS. Important booking confirmations and driver details will also always be available inside the "My Bookings" tab.',
    tags: ['notification', 'alerts', 'push', 'updates']
  },
  {
    id: 'faq-a5',
    category: 'app',
    q: 'The app is crashing or not working properly.',
    a: 'Close and restart the app, or clear app cache in Android Settings. Ensure you are running the latest app version. You can submit an App Support ticket or call our technical helpline at +91 9481086058.',
    tags: ['crash', 'bug', 'glitch', 'not working', 'error', 'freeze']
  },
  {
    id: 'faq-a6',
    category: 'app',
    q: 'How do I change or select my preferred language?',
    a: 'Open the Profile tab from the bottom navigation or menu, tap "App Language", choose your preferred language (English, ಕನ್ನಡ - Kannada, or हिन्दी - Hindi), and tap "Apply Language". The app will instantly update to your chosen language.',
    tags: ['language', 'change language', 'select language', 'kannada', 'hindi', 'english', 'preferred language', 'translate']
  }
];

export default function SupportPage() {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-b1');

  // Filter FAQs by category & search query
  const filteredFaqs = useMemo(() => {
    return ALL_FAQS.filter((faq) => {
      const matchesCategory = selectedCategory === 'all' || faq.category === selectedCategory;
      if (!matchesCategory) return false;

      if (!searchQuery.trim()) return true;

      const qLower = searchQuery.toLowerCase().trim();
      const matchQuestion = faq.q.toLowerCase().includes(qLower);
      const matchAnswer = faq.a.toLowerCase().includes(qLower);
      const matchTags = faq.tags?.some((t) => t.toLowerCase().includes(qLower));

      return matchQuestion || matchAnswer || matchTags;
    });
  }, [selectedCategory, searchQuery]);

  return (
    <div className="min-h-screen bg-white flex flex-col font-sans">
      <CustomerHeader activeNav="support" onOpenAuth={() => setAuthModalOpen(true)} />

      {/* Main Content */}
      <main className="w-full max-w-6xl mx-auto px-2.5 sm:px-6 lg:px-8 pt-2 sm:pt-4 md:pt-6 pb-10 sm:pb-14 space-y-5 sm:space-y-8 lg:space-y-10 flex-1">
        <h1 className="sr-only">Kandy Cabs 24/7 Dedicated Support Desk - How Can We Help You?</h1>

        {/* FAQs Section */}
        <div className="bg-white rounded-xl sm:rounded-2xl p-3 sm:p-5 lg:p-7 border border-slate-100 shadow-sm space-y-3.5 sm:space-y-5">
          {/* Search bar matching customer app */}
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 sm:pl-3.5 flex items-center pointer-events-none text-slate-400">
              <svg className="w-4 h-4 sm:w-4.5 sm:h-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions & topics..."
              className="w-full pl-9 sm:pl-10 pr-9 py-2 sm:py-2.5 md:py-3 bg-slate-50/80 hover:bg-slate-100/70 focus:bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#f0750f]/20 focus:border-[#f0750f] transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 text-sm"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          {/* Category Filter Pills (horizontal scroll on mobile, wrap on tablet/laptop) */}
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1 scrollbar-none md:flex-wrap -mx-0.5 px-0.5">
            {FAQ_CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    setOpenFaqId(null);
                  }}
                  className={`px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all border ${
                    isActive
                      ? 'bg-[#f0750f] text-white border-[#f0750f] shadow-sm shadow-[#f0750f]/25'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Section Heading */}
          <div className="border-b border-slate-100 pb-2.5 sm:pb-3.5 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-xl md:text-2xl font-black text-slate-900">
                Frequently Asked Questions
              </h2>
              <p className="text-[11px] sm:text-xs md:text-sm text-slate-500 mt-0.5 sm:mt-1">
                {searchQuery
                  ? `Showing results for "${searchQuery}"`
                  : 'Find answers to common questions about booking and rides'}
              </p>
            </div>
            {selectedCategory !== 'all' && (
              <button
                onClick={() => {
                  setSelectedCategory('all');
                  setSearchQuery('');
                }}
                className="text-xs sm:text-sm font-bold text-[#f0750f] hover:underline whitespace-nowrap shrink-0"
              >
                View All →
              </button>
            )}
          </div>

          {/* Accordion List */}
          {filteredFaqs.length === 0 ? (
            <div className="py-10 sm:py-12 text-center space-y-3">
              <p className="text-sm font-bold text-slate-700">No questions found matching your search</p>
              <p className="text-xs text-slate-500">Try searching with different keywords or browse our categories above.</p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className="inline-block text-xs font-bold text-[#f0750f] bg-orange-50 px-3.5 py-1.5 rounded-lg hover:bg-orange-100 transition-colors"
              >
                Reset Search
              </button>
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-2.5 md:space-y-3">
              {filteredFaqs.map((faq) => {
                const isOpen = openFaqId === faq.id;
                return (
                  <div
                    key={faq.id}
                    className="border border-slate-100 rounded-xl overflow-hidden transition-colors"
                  >
                    <button
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-3 sm:px-4 md:px-5 py-2.5 sm:py-3.5 md:py-4 flex items-center justify-between text-left font-bold text-xs sm:text-sm md:text-base text-slate-900 bg-slate-50/50 hover:bg-slate-50 active:bg-slate-100/70 transition-colors"
                    >
                      <span className="pr-3 leading-snug">{faq.q}</span>
                      <svg
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#f0750f]' : ''
                        }`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    {isOpen && (
                      <div className="px-3 sm:px-4 md:px-5 py-2.5 sm:py-3.5 text-xs sm:text-sm text-slate-600 bg-white leading-relaxed border-t border-slate-100">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Direct Channels Cards (Phone, WhatsApp, Email, App) - 2 in a row on mobile, 4 on desktop */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 lg:gap-5">
          {/* Phone */}
          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-2.5 sm:space-y-3 hover:shadow-md transition-shadow">
            <div className="space-y-1 sm:space-y-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <svg className="w-4 h-4 sm:w-5 sm:h-5 text-[#059669] shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path fillRule="evenodd" d="M1.5 4.5a3 3 0 013-3h1.372c.86 0 1.61.586 1.819 1.42l1.105 4.423a1.875 1.875 0 01-.694 1.955l-1.293.97c-.135.101-.164.249-.126.352a11.285 11.285 0 006.697 6.697c.103.038.25.009.352-.126l.97-1.293a1.875 1.875 0 011.955-.694l4.423 1.105c.834.209 1.42.959 1.42 1.82V19.5a3 3 0 01-3 3h-2.25C8.552 22.5 1.5 15.448 1.5 6.75V4.5z" clipRule="evenodd" />
                </svg>
                <h3 className="text-xs sm:text-base font-bold text-slate-900 leading-tight">Phone Support</h3>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 leading-snug line-clamp-2">
                Immediate ride bookings and 24/7 travel assistance.
              </p>
            </div>
            <a
              href="tel:+919481086058"
              className="w-full bg-[#162232] hover:bg-slate-800 text-white font-bold text-[10.5px] sm:text-xs py-2 sm:py-2.5 px-1 rounded-lg sm:rounded-xl text-center transition-colors block truncate"
              title="Call +91 9481086058"
            >
              Call +91 9481086058
            </a>
          </div>

          {/* WhatsApp */}
          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-2.5 sm:space-y-3 hover:shadow-md transition-shadow">
            <div className="space-y-1 sm:space-y-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <svg className="w-4 h-4 sm:w-5 sm:h-5 text-[#25D366] shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2zm5.78 14.07c-.24.68-1.39 1.3-1.92 1.38-.49.08-1.12.11-3.6-0.89-3.17-1.28-5.21-4.49-5.37-4.7-.16-.21-1.29-1.72-1.29-3.28 0-1.56.81-2.33 1.1-2.65.29-.32.64-.4.85-.4.21 0 .43 0 .61.01.2.01.46-.07.72.55.27.64.92 2.25.99 2.42.08.17.13.37.02.59-.11.22-.16.36-.32.55-.16.19-.34.42-.49.56-.16.16-.33.34-.14.66.19.32.84 1.38 1.8 2.24 1.24 1.11 2.29 1.45 2.61 1.61.32.16.51.13.7-.08.19-.21.8-0.93 1.01-1.25.21-.32.43-.27.72-.16.29.11 1.86.88 2.18 1.04.32.16.54.24.62.37.08.13.08.77-.16 1.45z"/>
                </svg>
                <h3 className="text-xs sm:text-base font-bold text-slate-900 leading-tight">WhatsApp Chat</h3>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 leading-snug line-clamp-2">
                Live updates, location sharing, and instant chat.
              </p>
            </div>
            <a
              href="https://wa.me/919008090090?text=Hello%20Kandy%20Cabs,%20I%20need%20assistance%20with%20my%20booking"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full bg-[#162232] hover:bg-slate-800 text-white font-bold text-[10.5px] sm:text-xs py-2 sm:py-2.5 px-1 rounded-lg sm:rounded-xl text-center transition-colors block truncate"
              title="Chat on WhatsApp"
            >
              Chat on WhatsApp
            </a>
          </div>

          {/* Email */}
          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-2.5 sm:space-y-3 hover:shadow-md transition-shadow">
            <div className="space-y-1 sm:space-y-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                {/* Open envelope icon matching reference */}
                <svg className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" viewBox="0 0 24 24" fill="none">
                  {/* Flap open behind */}
                  <path d="M2.5 9.5L12 2L21.5 9.5" fill="#E2E8F0" stroke="#EF4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  {/* Letter inside */}
                  <rect x="4.5" y="7" width="15" height="10" rx="1" fill="#FFFFFF" />
                  <line x1="7" y1="10" x2="17" y2="10" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
                  <line x1="7" y1="13" x2="14" y2="13" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
                  {/* Front envelope body */}
                  <path d="M2.5 9.5V20C2.5 20.55 2.95 21 3.5 21H20.5C21.05 21 21.5 20.55 21.5 20V9.5L12 16L2.5 9.5Z" fill="#FFFFFF" />
                  {/* Red V fold & outline */}
                  <path d="M2.5 9.5L12 16L21.5 9.5" stroke="#EF4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M2.5 9.5V20C2.5 20.55 2.95 21 3.5 21H20.5C21.05 21 21.5 20.55 21.5 20V9.5" stroke="#EF4444" strokeWidth="1.6" strokeLinejoin="round" />
                </svg>
                <h3 className="text-xs sm:text-base font-bold text-slate-900 leading-tight">Email Support</h3>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 leading-snug line-clamp-2">
                Corporate queries, GST invoices, and feedback.
              </p>
            </div>
            <a
              href="mailto:kandycabsmlr@gmail.com"
              className="w-full bg-[#162232] hover:bg-slate-800 text-white font-bold text-[10.5px] sm:text-xs py-2 sm:py-2.5 px-1 rounded-lg sm:rounded-xl text-center transition-colors block truncate"
              title="kandycabsmlr@gmail.com"
            >
              kandycabsmlr@gmail.com
            </a>
          </div>

          {/* App Support */}
          <div className="bg-white p-2.5 sm:p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-2.5 sm:space-y-3 hover:shadow-md transition-shadow">
            <div className="space-y-1 sm:space-y-2">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <svg className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" viewBox="0 0 32 32" fill="none">
                  {/* Phone Body */}
                  <rect x="4" y="2" width="18.5" height="28" rx="4" fill="#1e3a5f" />
                  {/* Phone Screen */}
                  <rect x="6.8" y="5.5" width="13" height="20" rx="1.5" fill="#ffffff" />
                  {/* Top Camera */}
                  <circle cx="13.25" cy="3.8" r="0.9" fill="#ffffff" />
                  {/* Bottom Home Button */}
                  <rect x="10.8" y="26.8" width="5" height="1.8" rx="0.9" fill="#ffffff" />
                  {/* Code Symbol </> inside screen */}
                  <path d="M9.6 19.5L8 21.2L9.6 22.9" stroke="#1e3a5f" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  <line x1="12.3" y1="23.2" x2="14.3" y2="19.2" stroke="#1e3a5f" strokeWidth="1.7" strokeLinecap="round" />
                  <path d="M17 19.5L18.6 21.2L17 22.9" stroke="#1e3a5f" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  {/* Overlapping APP Badge */}
                  <rect x="9" y="8" width="18.5" height="9.8" rx="2.5" fill="#0284c7" />
                  <text x="18.25" y="15.4" textAnchor="middle" fill="#ffffff" fontSize="6.8" fontWeight="900" fontFamily="system-ui, -apple-system, sans-serif" letterSpacing="0.2">APP</text>
                </svg>
                <h3 className="text-xs sm:text-base font-bold text-slate-900 leading-tight">App Support</h3>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 leading-snug line-clamp-2">
                Live cab tracking, one-tap booking, and app help.
              </p>
            </div>
            <a
              href="/kandy-cabs-customer.apk"
              download="kandy-cabs-customer.apk"
              className="w-full bg-[#162232] hover:bg-slate-800 text-white font-bold text-[10.5px] sm:text-xs py-2 sm:py-2.5 px-1 rounded-lg sm:rounded-xl text-center transition-colors block truncate"
              title="Download App"
            >
              Download App
            </a>
          </div>
        </div>

        {/* Track or view bookings via Kandy Cabs App */}
        <div className="bg-slate-900 text-white rounded-xl sm:rounded-2xl p-4 sm:p-6 lg:p-8 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h3 className="text-lg sm:text-xl font-bold">Have an active booking?</h3>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">To track or view your bookings, download the Kandy Cabs App.</p>
          </div>
          <a
            href="/kandy-cabs-customer.apk"
            download="kandy-cabs-customer.apk"
            className="bg-[#f0750f] hover:bg-[#d96509] text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-xl whitespace-nowrap transition-all shadow-md active:scale-95 text-center"
          >
            Download Kandy Cabs App →
          </a>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-3 px-4 text-center text-xs text-slate-500">
        <p>© {new Date().getFullYear()} Kandy Cabs. Safe | Reliable | Hassle-Free. All rights reserved.</p>
        <p className="mt-1">Website: www.kandycabs.com • Email: kandycabsmlr@gmail.com • Contact: +91 9481086058</p>
      </footer>

      {/* Web Auth Modal */}
      <WebAuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </div>
  );
}
