import { useEffect, useState } from 'react';
import { CustomerRecord } from '../types/optics';

const TRASH = 'mido_trash';
const SNAPS = 'mido_auto_backups';
type Trashed = { at: number; record: CustomerRecord };
type Snap = { day: string; records: CustomerRecord[] };

const read = <T,>(key: string): T[] => {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
const fresh = () => read<Trashed>(TRASH).filter((t) => Date.now() - t.at < 30 * 864e5);

/** يتنادى قبل الحذف: يحتفظ بنسخة من العميل 30 يوم. */
export function moveToTrash(record?: CustomerRecord) {
  if (!record) return;
  const rest = fresh().filter((t) => t.record.id !== record.id);
  // لو المساحة خلصت نحفظ من غير الصورة
  if (!write(TRASH, [{ at: Date.now(), record }, ...rest])) {
    write(TRASH, [{ at: Date.now(), record: { ...record, photo: '' } }, ...rest]);
  }
}

export function SafetyPanel({ customers, onRestore }: { customers: CustomerRecord[]; onRestore: (list: unknown[]) => number }) {
  const [, refresh] = useState(0);

  useEffect(() => {
    if (!customers.length) return;
    const day = new Date().toLocaleDateString('en-CA');
    const snaps = read<Snap>(SNAPS);
    const today = snaps.find((s) => s.day === day);
    if (today && today.records.length > customers.length) return;
    const next = [{ day, records: customers.map((c) => ({ ...c, photo: '' })) }, ...snaps.filter((s) => s.day !== day)].slice(0, 3);
    if (!write(SNAPS, next)) write(SNAPS, next.slice(0, 1));
  }, [customers]);

  const ids = new Set(customers.map((c) => c.id));
  const trash = fresh().filter((t) => !ids.has(t.record.id));
  const restore = (list: CustomerRecord[]) => {
    if (list.length) onRestore(list);
    refresh((n) => n + 1);
  };

  return (
    <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#15232f] p-3 text-sm">
      <summary className="cursor-pointer font-bold">المحذوف والنسخ التلقائية</summary>
      <p className="text-xs opacity-60 py-2">محفوظة على الجهاز ده بس. استمر في "حفظ نسخة" لملف برّه الجهاز.</p>
      {trash.length === 0 && <p className="opacity-60">مفيش محذوفات.</p>}
      {trash.map((t) => (
        <div key={t.record.id} className="flex justify-between gap-2 py-1.5">
          <span className="truncate">{t.record.name}</span>
          <button type="button" className="text-[#c9a24b] font-bold" onClick={() => restore([t.record])}>استرجاع</button>
        </div>
      ))}
      {read<Snap>(SNAPS).map((s) => {
        const missing = s.records.filter((r) => !ids.has(r.id));
        return (
          <div key={s.day} className="flex justify-between gap-2 py-1.5">
            <span>نسخة {s.day} ({s.records.length})</span>
            <button type="button" disabled={!missing.length} className="text-[#c9a24b] font-bold disabled:opacity-40"
              onClick={() => window.confirm(`ترجع ${missing.length} عميل ناقص (من غير صور)؟`) && restore(missing)}>
              رجّع الناقص ({missing.length})
            </button>
          </div>
        );
      })}
    </details>
  );
}
