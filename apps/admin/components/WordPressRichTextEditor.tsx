'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';

interface WordPressRichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: string;
}

export function WordPressRichTextEditor({
  value,
  onChange,
  placeholder = 'Start writing your article... Click the toolbar buttons to add headings, bullet points, and formatting.',
  minHeight = '320px',
}: WordPressRichTextEditorProps) {
  const [mode, setMode] = useState<'visual' | 'code'>('visual');
  const editorRef = useRef<HTMLDivElement>(null);
  const isInternalUpdate = useRef(false);

  // Sync external value changes into the contentEditable div when not actively typing
  useEffect(() => {
    if (editorRef.current && !isInternalUpdate.current) {
      if (editorRef.current.innerHTML !== value) {
        editorRef.current.innerHTML = value || '';
      }
    }
    isInternalUpdate.current = false;
  }, [value, mode]);

  // Notify parent of content changes
  const handleInput = useCallback(() => {
    if (editorRef.current) {
      isInternalUpdate.current = true;
      const html = editorRef.current.innerHTML;
      onChange(html);
    }
  }, [onChange]);

  // Execute standard formatting commands (bold, italic, lists, headings)
  const execCmd = (command: string, arg: string | undefined = undefined) => {
    if (mode !== 'visual') return;
    editorRef.current?.focus();
    document.execCommand(command, false, arg);
    handleInput();
  };

  // Insert custom HTML snippets at current cursor position
  const insertSnippet = (snippetHtml: string) => {
    if (mode === 'code') {
      onChange((value || '') + '\n' + snippetHtml);
      return;
    }

    editorRef.current?.focus();
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();

      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = snippetHtml;
      const fragment = document.createDocumentFragment();
      let node: ChildNode | null;
      let lastNode: ChildNode | null = null;
      while ((node = tempDiv.firstChild)) {
        lastNode = fragment.appendChild(node);
      }
      range.insertNode(fragment);

      if (lastNode) {
        range.setStartAfter(lastNode);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } else if (editorRef.current) {
      editorRef.current.innerHTML += snippetHtml;
    }
    handleInput();
  };

  // Helper for Link creation
  const handleAddLink = () => {
    if (mode !== 'visual') return;
    const url = window.prompt('Enter website or page URL (e.g. https://www.kandycabs.com/rates):');
    if (url) {
      execCmd('createLink', url);
    }
  };

  // Calculate quick stats
  const cleanText = (value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const wordCount = cleanText ? cleanText.split(' ').length : 0;
  const charCount = cleanText.length;

  return (
    <div className="border border-slate-300 rounded-xl overflow-hidden shadow-xs bg-white focus-within:ring-2 focus-within:ring-orange-500 focus-within:border-orange-500 transition-all">
      {/* 1. TOP HEADER: WordPress Mode Bar & Visual Indicator */}
      <div className="bg-slate-100 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* WordPress Logo / Style Icon */}
          <div className="w-6 h-6 rounded-md bg-[#21759b] text-white flex items-center justify-center font-serif font-black text-xs shadow-2xs">
            W
          </div>
          <span className="text-xs font-bold text-slate-800 tracking-tight">
            WordPress Visual Content Editor
          </span>
          <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full border border-emerald-200">
            Points & Rich Text
          </span>
        </div>

        {/* View Switcher Tabs: Visual (WordPress) vs HTML Code */}
        <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5">
          <button
            type="button"
            onClick={() => setMode('visual')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
              mode === 'visual'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <svg className="w-3.5 h-3.5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
            Visual (WordPress)
          </button>
          <button
            type="button"
            onClick={() => setMode('code')}
            className={`px-3 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
              mode === 'code'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <svg className="w-3.5 h-3.5 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
            </svg>
            HTML / Code
          </button>
        </div>
      </div>

      {/* 2. FORMATTING TOOLBAR (Always accessible when in Visual mode) */}
      {mode === 'visual' && (
        <div className="bg-slate-50/90 border-b border-slate-200 px-2.5 py-1.5 flex flex-wrap items-center gap-1 text-slate-700">
          {/* Paragraph & Headings */}
          <div className="flex items-center border-r border-slate-200 pr-1 mr-1 gap-0.5">
            <button
              type="button"
              onClick={() => execCmd('formatBlock', '<p>')}
              title="Normal Paragraph"
              className="px-2 py-1 text-xs font-semibold hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              Paragraph
            </button>
            <button
              type="button"
              onClick={() => execCmd('formatBlock', '<h2>')}
              title="Section Heading 2"
              className="px-2 py-1 text-xs font-bold text-slate-900 hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              H2
            </button>
            <button
              type="button"
              onClick={() => execCmd('formatBlock', '<h3>')}
              title="Sub-heading 3"
              className="px-2 py-1 text-xs font-bold text-slate-800 hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              H3
            </button>
          </div>

          {/* Inline Text Styles: Bold, Italic, Underline */}
          <div className="flex items-center border-r border-slate-200 pr-1 mr-1 gap-0.5">
            <button
              type="button"
              onClick={() => execCmd('bold')}
              title="Bold (Ctrl+B)"
              className="w-7 h-7 flex items-center justify-center font-bold text-xs hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              B
            </button>
            <button
              type="button"
              onClick={() => execCmd('italic')}
              title="Italic (Ctrl+I)"
              className="w-7 h-7 flex items-center justify-center italic text-xs hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              I
            </button>
            <button
              type="button"
              onClick={() => execCmd('underline')}
              title="Underline (Ctrl+U)"
              className="w-7 h-7 flex items-center justify-center underline text-xs hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              U
            </button>
          </div>

          {/* LISTS / POINTS EDITABLE BUTTONS */}
          <div className="flex items-center border-r border-slate-200 pr-1 mr-1 gap-1">
            <button
              type="button"
              onClick={() => execCmd('insertUnorderedList')}
              title="Bullet Points List"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded shadow-2xs transition active:scale-95"
            >
              <svg className="w-3.5 h-3.5 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              • Bullet Points
            </button>

            <button
              type="button"
              onClick={() => execCmd('insertOrderedList')}
              title="Numbered Points List (1, 2, 3)"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300 rounded shadow-2xs transition active:scale-95"
            >
              <span className="font-mono text-[11px] font-bold text-sky-700">1.2.</span>
              Numbered List
            </button>
          </div>

          {/* Links & Formatting */}
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleAddLink}
              title="Insert Link"
              className="w-7 h-7 flex items-center justify-center text-xs hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              🔗
            </button>
            <button
              type="button"
              onClick={() => execCmd('removeFormat')}
              title="Clear Formatting"
              className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-200/80 rounded transition active:scale-95"
            >
              Clear Format
            </button>
          </div>
        </div>
      )}

      {/* 3. QUICK INSERT BLOCK BUTTONS (One-Click Section Adders) */}
      <div className="bg-slate-50/50 border-b border-slate-100 px-3 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-slate-400 font-semibold uppercase text-[10px] tracking-wider mr-1">
          Quick Insert:
        </span>

        {/* Insert 3-Bullet Points Template */}
        <button
          type="button"
          onClick={() =>
            insertSnippet(`<h3>Key Highlights</h3>
<ul>
  <li><strong>First Point:</strong> Describe key detail, pickup spot, or temple feature.</li>
  <li><strong>Second Point:</strong> Travel time, best visiting hours, and route conditions.</li>
  <li><strong>Third Point:</strong> Verified cab fare with AC amenities and transparent billing.</li>
</ul>
<p></p>`)
          }
          className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-orange-50 border border-slate-200 hover:border-orange-300 text-slate-700 hover:text-orange-900 rounded font-medium shadow-2xs transition active:scale-95"
        >
          <span className="text-orange-500 font-bold">+</span> Bullet Points Block
        </button>

        {/* Insert Numbered Itinerary Steps Template */}
        <button
          type="button"
          onClick={() =>
            insertSnippet(`<h3>Day Tour Itinerary & Route Steps</h3>
<ol>
  <li><strong>Step 1:</strong> Doorstep pickup from your home or hotel in Mangalore.</li>
  <li><strong>Step 2:</strong> Scenic drive through NH66 with optional breakfast stop.</li>
  <li><strong>Step 3:</strong> Priority temple darshan & sightseeing at your own pace.</li>
  <li><strong>Step 4:</strong> Comfortable return drop at your destination.</li>
</ol>
<p></p>`)
          }
          className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-700 hover:text-blue-900 rounded font-medium shadow-2xs transition active:scale-95"
        >
          <span className="text-blue-500 font-bold">+</span> Numbered Steps
        </button>
      </div>

      {/* 4. MAIN EDITING CANVAS */}
      <div className="relative">
        {mode === 'visual' ? (
          <div
            ref={editorRef}
            contentEditable
            onInput={handleInput}
            onBlur={handleInput}
            style={{ minHeight }}
            data-placeholder={placeholder}
            className="w-full px-5 py-4 text-sm text-slate-800 focus:outline-none overflow-y-auto leading-relaxed
              prose max-w-none
              [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-5 [&_h2]:mb-2.5 [&_h2]:border-b [&_h2]:border-slate-100 [&_h2]:pb-1
              [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-800 [&_h3]:mt-4 [&_h3]:mb-1.5
              [&_p]:mb-3 [&_p]:text-slate-700 [&_p]:leading-relaxed
              [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-3 [&_ul]:space-y-1.5 [&_ul]:text-slate-700
              [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-3 [&_ol]:space-y-1.5 [&_ol]:text-slate-700
              [&_li]:text-slate-700 [&_li]:leading-relaxed
              [&_blockquote]:border-l-4 [&_blockquote]:border-orange-500 [&_blockquote]:bg-orange-50/60 [&_blockquote]:py-2 [&_blockquote]:px-4 [&_blockquote]:rounded-r-lg [&_blockquote]:my-3 [&_blockquote]:italic [&_blockquote]:text-slate-800
              [&_strong]:font-bold [&_strong]:text-slate-900
              [&_a]:text-blue-600 [&_a]:underline
              empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 empty:before:pointer-events-none"
          />
        ) : (
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            style={{ minHeight }}
            placeholder={placeholder}
            className="w-full p-4 text-xs font-mono text-slate-800 bg-slate-900 text-slate-100 focus:outline-none resize-y leading-relaxed"
          />
        )}
      </div>

      {/* 5. FOOTER STATUS BAR (Word Counter & Shortcut Help) */}
      <div className="bg-slate-50 border-t border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <span>Words: <strong className="text-slate-700 font-semibold">{wordCount}</strong></span>
          <span className="text-slate-300">•</span>
          <span>Characters: <strong className="text-slate-700 font-semibold">{charCount}</strong></span>
          <span className="text-slate-300">•</span>
          <span>Est. Reading Time: <strong className="text-slate-700 font-semibold">{Math.max(1, Math.ceil(wordCount / 180))} min</strong></span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span>Press <kbd className="px-1 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] font-mono">Enter</kbd> for new point</span>
          <span>•</span>
          <span><kbd className="px-1 py-0.5 bg-slate-200 text-slate-700 rounded text-[10px] font-mono">Shift+Enter</kbd> for line break</span>
        </div>
      </div>
    </div>
  );
}
