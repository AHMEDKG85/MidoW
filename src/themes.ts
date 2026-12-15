/**
 * ثيمات Mido Optics (متوافقة مع Liquid Glass iOS 26)
 *
 * لإضافة ثيم جديد: أضف سطرًا واحدًا في THEMES بالأسفل. كل الباقي (درجات الزجاج، الحدود،
 * اللمعة، الظلال، الأزرار) يتولّد تلقائيًا من اللون الأساسي.
 *
 *   accent  : اللون الأساسي (hex). يتحكم في الأزرار، الحدود، الأيقونات، لمعة الزجاج.
 *   glow1   : لون الإضاءة العلوية اليمنى في الخلفية (R,G,B)
 *   glow2   : لون الإضاءة السفلية اليسرى في الخلفية (R,G,B)
 */
export interface ThemeDef {
  id: string;
  name: string;
  accent: string;
  glow1: [number, number, number];
  glow2: [number, number, number];
}

export const THEMES: ThemeDef[] = [
  { id: 'gold', name: 'ذهبي', accent: '#c9a24b', glow1: [78, 132, 220], glow2: [201, 162, 75] },
  { id: 'ocean', name: 'محيط', accent: '#2f8fd8', glow1: [40, 120, 220], glow2: [60, 190, 210] },
  { id: 'emerald', name: 'زمردي', accent: '#2faa7a', glow1: [30, 160, 120], glow2: [120, 200, 90] },
  { id: 'rose', name: 'وردي', accent: '#d8587a', glow1: [220, 80, 130], glow2: [255, 150, 120] },
  { id: 'violet', name: 'بنفسجي', accent: '#8b6be0', glow1: [120, 90, 230], glow2: [200, 110, 220] },
  { id: 'sunset', name: 'غروب', accent: '#e8803a', glow1: [240, 120, 60], glow2: [240, 70, 110] },
  { id: 'graphite', name: 'جرافيت', accent: '#8a94a6', glow1: [100, 115, 140], glow2: [150, 160, 180] },
];

export const DEFAULT_THEME_ID = 'gold';
const STORAGE_KEY = 'mido_color_theme';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl([r, g, b]: RGB): RGB {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb([h, s, l]: RGB): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

const clamp = (v: number, lo = 0.08, hi = 0.95) => Math.min(hi, Math.max(lo, v));
const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const triplet = (c: RGB) => c.join(' ');

/** يشتق كل درجات الثيم من اللون الأساسي بنفس نسب الثيم الذهبي الأصلي */
function derive(accent: string) {
  const [h, s, l] = rgbToHsl(hexToRgb(accent));
  const shade = (dl: number, ds = 1, max = 0.95): RGB => hslToRgb([h, Math.min(1, s * ds), clamp(l + dl, 0.08, max)]);
  return {
    base: hexToRgb(accent),
    deep: shade(-0.11),
    deepHover: shade(-0.18),
    text: hslToRgb([h, s, Math.min(Math.max(l - 0.21, 0.2), 0.36)]),
    light: shade(0.15),
    hi: shade(0.07),
    hiHover: shade(0.13),
    tint: hslToRgb([h, Math.min(1, s * 0.6), 0.93]),
    gold: shade(-0.09),
    goldDark: shade(0.13),
  };
}

export function getSavedThemeId(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // التخزين غير متاح
  }
  return DEFAULT_THEME_ID;
}

export function applyTheme(id: string): void {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  const d = derive(theme.accent);
  const root = document.documentElement;
  const set = (k: string, v: string) => root.style.setProperty(k, v);

  set('--t-accent', toHex(d.base));
  set('--t-accent-deep', toHex(d.deep));
  set('--t-accent-deep-hover', toHex(d.deepHover));
  set('--t-accent-text', toHex(d.text));
  set('--t-accent-light', toHex(d.light));
  set('--t-accent-hi', toHex(d.hi));
  set('--t-accent-hi-hover', toHex(d.hiHover));
  set('--t-accent-tint', toHex(d.tint));
  set('--t-gold', toHex(d.gold));
  set('--t-gold-dark', toHex(d.goldDark));
  set('--t-accent-rgb', triplet(d.base));
  set('--t-deep-rgb', triplet(d.deep));
  set('--t-hi-rgb', triplet(d.hi));
  set('--t-light-rgb', triplet(d.light));
  set('--t-a1-rgb', triplet(theme.glow1));
  set('--t-a2-rgb', triplet(theme.glow2));
  root.setAttribute('data-color-theme', theme.id);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', toHex(d.base));

  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    // التخزين غير متاح
  }
}
