/**
 * عدسة Liquid Glass: نسخة مكبرة من الشريط داخل المؤشر أثناء حركته أو سحبه،
 * بدون فلاتر SVG قد تتسبب في تكسّر الحواف على متصفحات الهواتف.
 */
export function attachLens(thumb: HTMLElement): () => void {
  const bar = thumb.parentElement;
  if (!bar) return () => {};
  let view: HTMLElement | null = null;
  let frame = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    view?.remove();
    view = null;
    thumb.classList.remove('has-lens');
  };

  const start = () => {
    const w = thumb.offsetWidth;
    const h = thumb.offsetHeight;
    if (!w || !h) return;

    const copy = bar.cloneNode(true) as HTMLElement;
    copy
      .querySelectorAll('[data-liquid-thumb], :scope > [class*="thumb"], [role="menu"]')
      .forEach((el) => el.remove());
    copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    copy.removeAttribute('id');
    copy.style.cssText += `;position:absolute;left:0;top:0;margin:0;width:${bar.offsetWidth}px;height:${bar.offsetHeight}px;transform-origin:0 0;background:transparent;border-color:transparent;box-shadow:none;pointer-events:none;`;

    view = document.createElement('span');
    view.className = 'lg-lens-view';
    view.setAttribute('aria-hidden', 'true');
    view.appendChild(copy);

    thumb.appendChild(view);
    copy.scrollLeft = bar.scrollLeft;
    copy.scrollTop = bar.scrollTop;
    thumb.classList.add('has-lens');

    const zoom = 1.24;
    const follow = () => {
      if (!view) return;
      const t = thumb.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      const baseW = thumb.offsetWidth || w;
      const baseH = thumb.offsetHeight || h;
      copy.style.width = `${bar.offsetWidth}px`;
      copy.style.height = `${bar.offsetHeight}px`;
      if (copy.scrollLeft !== bar.scrollLeft) {
        copy.scrollLeft = bar.scrollLeft;
      }
      // المؤشر نفسه مكبر أثناء الحركة أو السحب، فنلغي تكبيره من النسخة الداخلية
      const sx = t.width / baseW || 1;
      const sy = t.height / baseH || 1;
      const cx = t.left + t.width / 2 - b.left;
      const cy = t.top + t.height / 2 - b.top;
      copy.style.transform = `translate3d(${((t.width / 2 - zoom * cx) / sx).toFixed(2)}px, ${((t.height / 2 - zoom * cy) / sy).toFixed(2)}px, 0) scale(${(zoom / sx).toFixed(4)}, ${(zoom / sy).toFixed(4)})`;
      frame = requestAnimationFrame(follow);
    };
    follow();
  };

  const observer = new MutationObserver(() => {
    const moving = thumb.classList.contains('is-lens');
    if (moving && !view) start();
    else if (!moving && view) stop();
  });
  const barObserver = new MutationObserver(() => {
    if (!view) return;
    stop();
    if (thumb.classList.contains('is-lens')) start();
  });
  observer.observe(thumb, { attributes: true, attributeFilter: ['class'] });
  barObserver.observe(bar, { childList: true });
  return () => {
    observer.disconnect();
    barObserver.disconnect();
    stop();
  };
}

const GENIE_STEPS = 14;

function clampNum(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function buildGeniePolygon(t: number, u: number, fromBottom: boolean): string {
  const clampedT = clampNum(t, 0, 1);
  if (clampedT <= 0.001) {
    // نفس عدد النقاط لتفادي أي قفزة عند انتهاء الفتح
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
  // المرحلة 1: ينضغط الطرف القريب من زر القائمة أولاً ليشكّل عنق القمع، ثم يلحقه الطرف البعيد
  const edgeProgress = clampNum(clampedT * 1.85, 0, 1);
  const farProgress = clampNum((clampedT - 0.26) / 0.74, 0, 1);
  const minHalf = 2.4;
  const right: string[] = [];
  const left: string[] = [];

  const coords = (k: number) => {
    const y = k / GENIE_STEPS;
    const d = fromBottom ? y : 1 - y;
    const bell = 0.5 - 0.5 * Math.cos(Math.PI * Math.pow(d, 0.92));
    const localP = farProgress + (edgeProgress - farProgress) * bell;
    const s = localP * localP * (3 - 2 * localP);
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

  const steps = 16;
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    // نرسم منحنى التوقيت داخل الإطارات نفسها لتبدو مرحلتا القمع والانسياب بوضوح تام
    const t =
      mode === 'open'
        ? Math.pow(1 - f, 1.95)
        : f < 0.5
        ? 2 * f * f
        : 1 - Math.pow(-2 * f + 2, 2) / 2;

    const isLastOpen = mode === 'open' && i === steps;
    const isOpenSettle = mode === 'open' && i === steps - 1;
    const tx = remX * Math.pow(t, 1.1);
    const ty = gapY * Math.pow(t, 1.08);
    const sx = isOpenSettle
      ? 1.012
      : t > 0.68
      ? 1 - 0.72 * Math.pow((t - 0.68) / 0.32, 1.2)
      : 1;
    const sy = isOpenSettle ? 1.016 : 1 - 0.92 * Math.pow(t, 1.45);
    const opacity = t > 0.8 ? clampNum(1 - (t - 0.8) / 0.2, 0, 1) : 1;

    keyframes.push({
      offset: f,
      clipPath: buildGeniePolygon(t, u, fromBottom),
      transform: isLastOpen
        ? 'translate3d(0px, 0px, 0) scale(1, 1)'
        : `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`,
      opacity,
    });
  }

  const isTallWindow = m.height > 420;
  return menuEl.animate(keyframes, {
    duration: mode === 'open' ? (isTallWindow ? 520 : 470) : isTallWindow ? 420 : 390,
    easing: 'linear',
    fill: mode === 'close' ? 'forwards' : 'none',
  });
}
