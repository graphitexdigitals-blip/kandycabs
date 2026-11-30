import React from 'react';

export default function AdminLoading() {
  return (
    <div className="min-h-screen bg-[#f4f7fc] flex flex-col items-center justify-center font-sans">
      <div className="flex flex-col items-center space-y-3">
        <div className="w-8 h-8 border-3 border-[#F95700] border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500">Loading console page...</p>
      </div>
    </div>
  );
}
