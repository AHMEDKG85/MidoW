import React, { useState } from 'react';
import {
  CheckSquare,
  ExternalLink,
  FileSearch,
  Globe,
  Image as ImageIcon,
  Loader2,
  Search,
  Square,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import type {
  AssistantWebSource,
  ExtractedPagePreview,
  ProductImageCard,
} from '../../utils/midoAiTypes';

interface WebSearchGalleryViewProps {
  mode: 'search' | 'gallery';
  initialQuery?: string;
  searchResults: AssistantWebSource[];
  searchAnswer?: string;
  galleryImages: ProductImageCard[];
  onSearchResultsUpdate: (results: AssistantWebSource[], answer?: string) => void;
  onGalleryImagesUpdate: (images: ProductImageCard[]) => void;
}

export const WebSearchGalleryView: React.FC<WebSearchGalleryViewProps> = ({
  mode,
  initialQuery = '',
  searchResults,
  searchAnswer,
  galleryImages,
  onSearchResultsUpdate,
  onGalleryImagesUpdate,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [imageQuery, setImageQuery] = useState(initialQuery || 'Ray-Ban sunglasses');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Safe Page Reader Modal State
  const [previewLoadingUrl, setPreviewLoadingUrl] = useState<string | null>(null);
  const [pagePreview, setPagePreview] = useState<ExtractedPagePreview | null>(null);

  // Side-by-Side Image Comparison State
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const authHeaders = async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await auth.currentUser?.getIdToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };

  const runWebSearch = async (q: string) => {
    const clean = q.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/assistant/search', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ query: clean, maxResults: 6 }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        configured?: boolean;
        answer?: string;
        results?: AssistantWebSource[];
        notice?: string;
        error?: string;
      } | null;

      if (!data) throw new Error('تعذر الاتصال بخدمة البحث.');
      if (data.notice) setNotice(data.notice);
      if (data.error && data.configured !== false) setError(data.error);
      if (Array.isArray(data.results)) {
        onSearchResultsUpdate(data.results, data.answer);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر البحث حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const openSafePagePreview = async (url: string) => {
    if (previewLoadingUrl) return;
    setPreviewLoadingUrl(url);
    setError('');
    try {
      const res = await fetch('/api/assistant/extract', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ url }),
      });
      const data = (await res.json().catch(() => null)) as ExtractedPagePreview | null;
      if (!data?.ok) {
        setError(data?.error || 'تعذر قراءة محتوى الصفحة.');
      } else {
        setPagePreview(data);
      }
    } catch {
      setError('تعذر معاينة الصفحة حالياً.');
    } finally {
      setPreviewLoadingUrl(null);
    }
  };

  const runImageSearch = async (q: string) => {
    const clean = q.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/assistant/images', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ query: clean, perPage: 8 }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        configured?: boolean;
        images?: ProductImageCard[];
        notice?: string;
        error?: string;
      } | null;
      if (!data) throw new Error('تعذر الاتصال بمعرض الصور.');
      if (data.notice) setNotice(data.notice);
      if (data.error && data.configured !== false) setError(data.error);
      if (Array.isArray(data.images)) {
        onGalleryImagesUpdate(data.images);
        setSelectedCompareIds([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر جلب الصور حالياً.');
    } finally {
      setLoading(false);
    }
  };

  const toggleCompareImage = (id: string) => {
    setSelectedCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const comparedImages = galleryImages.filter((img) => selectedCompareIds.includes(img.id));

  if (mode === 'search') {
    return (
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runWebSearch(searchQuery);
          }}
          className="flex items-center gap-2"
        >
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              dir="auto"
              placeholder="ابحث عن أسعار النظارات، العدسات، أو الموضة..."
              className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs sm:text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !searchQuery.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
            <span>بحث</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {[
            'سعر عدسات بلوكت في مصر 2026',
            'Ray-Ban Wayfarer optical frame trends',
            'أفضل عدسات فوتوكروميك للنظارات',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setSearchQuery(preset);
                void runWebSearch(preset);
              }}
              className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>

        {notice && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/85 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}

        {searchAnswer && (
          <div className="rounded-2xl border border-[#c9a24b]/40 bg-[#fdfaf2] dark:bg-[#19232f] p-3 text-xs leading-relaxed text-slate-800 dark:text-slate-100" dir="auto">
            <div className="font-extrabold text-[#8f6c1e] dark:text-[#e8cf8b] mb-1">
              ملخص نتائج البحث:
            </div>
            {searchAnswer}
          </div>
        )}

        {searchResults.length === 0 && !loading && (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            اكتب كلمة بحث لجلب نتائج ويب موثقة مع معاينة آمنة للمقالات.
          </div>
        )}

        <div className="space-y-2.5">
          {searchResults.map((src, idx) => (
            <article
              key={`${src.url}_${idx}`}
              className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/85 dark:bg-[#15232f]/90 p-3 flex gap-3 items-start"
            >
              {src.thumbnailUrl && (
                <img
                  src={src.thumbnailUrl}
                  alt={src.title}
                  loading="lazy"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-[#8f6c1e] dark:text-[#e8cf8b] truncate">
                    {src.domain || 'Web Source'}
                  </span>
                  {src.publishedDate && (
                    <span className="font-mono-num shrink-0">{src.publishedDate.slice(0, 10)}</span>
                  )}
                </div>
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug" dir="auto">
                  {src.title}
                </h4>
                {src.snippet && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed" dir="auto">
                    {src.snippet}
                  </p>
                )}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={previewLoadingUrl === src.url}
                    onClick={() => void openSafePagePreview(src.url)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer hover:border-[#c9a24b]"
                  >
                    {previewLoadingUrl === src.url ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileSearch className="w-3.5 h-3.5 text-[#c9a24b]" />
                    )}
                    <span>معاينة سريعة</span>
                  </button>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-[#c9a24b]/50 bg-[#f9f3e3] dark:bg-[#242017] text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b] inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>المصدر الأصلي</span>
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>

        {/* Safe Page Reader Modal */}
        {pagePreview && (
          <div
            role="dialog"
            aria-label="معاينة المقال"
            className="fixed inset-0 z-[70] bg-slate-950/60 flex items-center justify-center p-3"
            onClick={() => setPagePreview(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl max-h-[80vh] rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]">
                    {pagePreview.domain} · {pagePreview.wordCount} كلمة
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate" dir="auto">
                    {pagePreview.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPagePreview(null)}
                  aria-label="إغلاق المعاينة"
                  className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-200" dir="auto">
                {pagePreview.summaryText}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
                <a
                  href={pagePreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-4 py-1.5 rounded-full bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح المصدر الأصلي</span>
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runImageSearch(imageQuery);
        }}
        className="flex items-center gap-2"
      >
        <div className="flex-1 relative">
          <ImageIcon className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="text"
            value={imageQuery}
            onChange={(e) => setImageQuery(e.target.value)}
            dir="auto"
            placeholder="مثال: Aviator sunglasses, Titanium glasses, Cat eye..."
            className="w-full min-h-[40px] ps-9 pe-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#15232f] text-xs sm:text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={loading || !imageQuery.trim()}
          className="min-h-[40px] px-4 rounded-xl bg-gradient-to-br from-[#d9b65c] to-[#a8832f] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>صور</span>
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {['Ray-Ban sunglasses', 'Optical eyeglasses frame', 'Cat eye glasses', 'Round titanium frame'].map(
            (tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setImageQuery(tag);
                  void runImageSearch(tag);
                }}
                className="px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#c9a24b] cursor-pointer"
              >
                {tag}
              </button>
            ),
          )}
        </div>
        {selectedCompareIds.length >= 2 && (
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="h-8 px-3 rounded-full bg-emerald-600 text-white text-xs font-bold cursor-pointer"
          >
            مقارنة ({selectedCompareIds.length})
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/85 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/85 dark:bg-rose-950/35 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {galleryImages.length === 0 && !loading ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          ابحث عن صور نظارات مرخصة من Pexels لعرض الموديلات والمقارنة بينها جنباً إلى جنب.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {galleryImages.map((img) => {
            const selected = selectedCompareIds.includes(img.id);
            return (
              <div
                key={img.id}
                className={`rounded-2xl border overflow-hidden bg-white dark:bg-[#15232f] flex flex-col ${
                  selected
                    ? 'border-[#c9a24b] ring-2 ring-[#c9a24b]/30'
                    : 'border-slate-200 dark:border-slate-700/80'
                }`}
              >
                <div className="relative aspect-[4/3] bg-slate-100 dark:bg-slate-900">
                  <img
                    src={img.thumbnailUrl}
                    alt={img.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => toggleCompareImage(img.id)}
                    aria-label="تحديد للمقارنة"
                    className="absolute top-2 end-2 w-7 h-7 rounded-lg bg-white/90 dark:bg-slate-900/90 text-slate-800 dark:text-white grid place-items-center shadow cursor-pointer"
                  >
                    {selected ? (
                      <CheckSquare className="w-4 h-4 text-[#c9a24b]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <div className="p-2 space-y-1">
                  <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate" dir="auto">
                    {img.title}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {img.sourceName} · {img.photographer}
                    </span>
                    <a
                      href={img.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#8f6c1e] dark:text-[#e8cf8b] font-bold shrink-0"
                    >
                      المصدر
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {compareOpen && comparedImages.length >= 2 && (
        <div
          role="dialog"
          aria-label="مقارنة صور النظارات"
          className="fixed inset-0 z-[70] bg-slate-950/65 flex items-center justify-center p-3"
          onClick={() => setCompareOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[85vh] rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101c28] shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <h3 className="text-sm font-extrabold">مقارنة الموديلات المحددة ({comparedImages.length})</h3>
              <button
                type="button"
                onClick={() => setCompareOpen(false)}
                className="w-8 h-8 rounded-full border border-slate-200 dark:border-slate-700 grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`grid grid-cols-${comparedImages.length} gap-3 p-4 overflow-y-auto`}>
              {comparedImages.map((img) => (
                <div key={img.id} className="space-y-2 rounded-2xl border border-slate-200 dark:border-slate-700 p-2.5">
                  <img
                    src={img.imageUrl}
                    alt={img.title}
                    className="w-full aspect-[4/3] object-cover rounded-xl"
                  />
                  <div className="text-xs font-bold text-slate-900 dark:text-white" dir="auto">
                    {img.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {img.queryTag} · {img.photographer} ({img.sourceName})
                  </div>
                  <a
                    href={img.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8f6c1e] dark:text-[#e8cf8b]"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>صفحة الصورة</span>
                  </a>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
