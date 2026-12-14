/**
 * عدسة Liquid Glass: نسخة مكبرة من الشريط داخل المؤشر أثناء حركته أو سحبه،
 * مع خريطة انكسار ضوئية عند الحواف تحاكي عدسة الزجاج السائل.
 */
let uid = 0;
const refractionMapCache = new Map<string, string>();

function refractionMap(w: number, h: number): string {
  const key = `${w}x${h}`;
  const cached = refractionMapCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const r = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const qx = x - Math.min(Math.max(x, r), w - r);
      const qy = y - r;
      const d = Math.hypot(qx, qy) || 1;
      const t = Math.min(1, Math.max(0, 1 - (r - d) / (r * 0.72)));
      const i = (y * w + x) * 4;
      img.data[i] = 128 - (qx / d) * t * t * 127;
      img.data[i + 1] = 128 - (qy / d) * t * t * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL();
  refractionMapCache.set(key, url);
  return url;
}

export function attachLens(thumb: HTMLElement): () => void {
  const bar = thumb.parentElement;
  if (!bar) return () => {};
  const id = `lg-refract-${++uid}`;
  let view: HTMLElement | null = null;
  let svg: Element | null = null;
  let frame = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    view?.remove();
    svg?.remove();
    view = null;
    svg = null;
    thumb.classList.remove('has-lens');
  };

  const start = () => {
    const w = thumb.offsetWidth;
    const h = thumb.offsetHeight;
    if (!w || !h) return;

    const mapHref = refractionMap(w, h);
    const holder = document.createElement('div');
    holder.innerHTML = `<svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feImage href="${mapHref}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${(h * 0.42).toFixed(1)}" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
    svg = holder.firstElementChild;
    if (svg) document.body.appendChild(svg);

    const copy = bar.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[data-liquid-thumb], :scope > [class*="thumb"], [role="menu"]').forEach((el) => el.remove());
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    copy.removeAttribute('id');
    copy.style.cssText = `position:absolute;left:0;top:0;margin:0;width:${bar.offsetWidth}px;height:${bar.offsetHeight}px;transform-origin:0 0;background:transparent;border-color:transparent;box-shadow:none;pointer-events:none;`;

    view = document.createElement('span');
    view.className = 'lg-lens-view';
    view.setAttribute('aria-hidden', 'true');
    if (svg) view.style.filter = `url(#${id})`;
    view.appendChild(copy);
    thumb.appendChild(view);
    thumb.classList.add('has-lens');

    const zoom = 1.24;
    const follow = () => {
      if (!view) return;
      const t = thumb.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      // المؤشر نفسه مكبر أثناء الحركة أو السحب، فنلغي تكبيره من النسخة الداخلية
      const sx = t.width / w || 1;
      const sy = t.height / h || 1;
      const cx = t.left + t.width / 2 - b.left;
      const cy = t.top + t.height / 2 - b.top;
      copy.style.transform = `translate(${(t.width / 2 - zoom * cx) / sx}px, ${(t.height / 2 - zoom * cy) / sy}px) scale(${zoom / sx}, ${zoom / sy})`;
      frame = requestAnimationFrame(follow);
    };
    follow();
  };

  const observer = new MutationObserver(() => {
    const moving = thumb.classList.contains('is-lens');
    if (moving && !view) start();
    else if (!moving && view) stop();
  });
  observer.observe(thumb, { attributes: true, attributeFilter: ['class'] });
  return () => {
    observer.disconnect();
    stop();
  };
}

const GENIE_STEPS = 8;

function clampNum(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function buildGeniePolygon(p: number, u: number, fromBottom: boolean): string {
  const clampedP = clampNum(p, 0, 1);
  if (clampedP <= 0.001) {
    // مسار مستقيم مطابق لعدد النقاط لتجنب القفزة عند اكتمال الفتح
    const right: string[] = [];
    const left: string[] = [];
    for (let k = 0; k <= GENIE_STEPS; k++) {
      const yPct = ((k / GENIE_STEPS) * 100).toFixed(2);
      right.push(`100% ${yPct}%`);
    }
    for (let k = GENIE_STEPS; k >= 0; k--) {
      const yPct = ((k / GENIE_STEPS) * 100).toFixed(2);
      left.push(`0% ${yPct}%`);
    }
    return `polygon(${[...right, ...left].join(', ')})`;
  }

  const uPct = u * 100;
  const edgeProgress = clampNum(clampedP * 1.48, 0, 1);
  const farProgress = clampNum((clampedP - 0.24) / 0.76, 0, 1);
  const right: string[] = [];
  const left: string[] = [];

  const coords = (k: number) => {
    const y = k / GENIE_STEPS;
    const d = fromBottom ? y : 1 - y;
    const localP = farProgress + (edgeProgress - farProgress) * Math.pow(d, 1.35);
    const s = localP * localP * (3 - 2 * localP);
    const minHalf = 2.6;
    const xL = clampNum(s * (uPct - minHalf), 0, uPct - minHalf);
    const xR = clampNum(100 - s * (100 - uPct - minHalf), uPct + minHalf, 100);
    return { xL: xL.toFixed(2), xR: xR.toFixed(2), yPct: (y * 100).toFixed(2) };
  };

  for (let k = 0; k <= GENIE_STEPS; k++) {
    const { xR, yPct } = coords(k);
    right.push(`${xR}% ${yPct}%`);
  }
  for (let k = GENIE_STEPS; k >= 0; k--) {
    const { xL, yPct } = coords(k);
    left.push(`${xL}% ${yPct}%`);
  }
  return `polygon(${[...right, ...left].join(', ')})`;
}

/**
 * أنيميشن Genie Effect مثل macOS: تنكمش أو تنبثق القائمة بشكل قمعي منحني نحو زر القائمة بدقة.
 */
export function animateGenieMenu(
  menuEl: HTMLElement,
  triggerEl: HTMLElement | null,
  mode: 'open' | 'close',
): Animation | null {
  if (typeof window === 'undefined') return null;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;

  const m = menuEl.getBoundingClientRect();
  if (!m.width || !m.height) return null;

  const b = triggerEl?.getBoundingClientRect();
  const hasBtn = Boolean(b && b.width > 0 && b.height > 0);
  const btnCx = hasBtn ? b!.left + b!.width / 2 : m.left + m.width * 0.14;
  const btnCy = hasBtn
    ? b!.top + b!.height / 2
    : window.matchMedia('(min-width: 768px)').matches
    ? m.top - 24
    : m.bottom + 36;

  const fromBottom = btnCy > m.top + m.height / 2;
  const rawU = (btnCx - m.left) / m.width;
  const u = clampNum(rawU, 0.06, 0.94);
  const remX = btnCx - (m.left + u * m.width);
  const gapY = btnCy - (fromBottom ? m.bottom : m.top);

  menuEl.style.transformOrigin = `${(u * 100).toFixed(2)}% ${fromBottom ? '100%' : '0%'}`;

  const progressStops =
    mode === 'open'
      ? [1, 0.84, 0.64, 0.44, 0.25, 0.1, 0.02, 0]
      : [0, 0.08, 0.22, 0.42, 0.64, 0.84, 1];

  const keyframes: Keyframe[] = progressStops.map((p, idx) => {
    const isLast = idx === progressStops.length - 1;
    const isOpenSettle = mode === 'open' && idx === progressStops.length - 2;
    const tx = remX * Math.pow(p, 1.25);
    const ty = gapY * Math.pow(p, 1.18);
    const sx = isOpenSettle
      ? 1.015
      : p > 0.72
      ? 1 - 0.74 * Math.pow((p - 0.72) / 0.28, 1.3)
      : 1;
    const sy = isOpenSettle ? 1.02 : 1 - 0.92 * Math.pow(p, 1.5);
    const opacity = p > 0.78 ? clampNum(1 - (p - 0.78) / 0.22, 0, 1) : 1;
    const blur = p > 0.82 ? ((p - 0.82) / 0.18) * 5 : 0;

    return {
      clipPath: buildGeniePolygon(p, u, fromBottom),
      transform: isLast && mode === 'open'
        ? 'translate3d(0px, 0px, 0) scale(1, 1)'
        : `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
      opacity,
      filter: blur > 0.1 ? `blur(${blur.toFixed(1)}px)` : 'blur(0px)',
    };
  });

  const anim = menuEl.animate(keyframes, {
    duration: mode === 'open' ? 430 : 330,
    easing: mode === 'open' ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.42, 0, 0.65, 1)',
    fill: mode === 'close' ? 'forwards' : 'none',
  });

  return anim;
}
