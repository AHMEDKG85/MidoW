/** عدسة Liquid Glass: نسخة مكبرة من الشريط داخل المؤشر أثناء حركته، مع انكسار عند الحواف. */
let uid = 0;

function refractionMap(w: number, h: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const r = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const qx = x - Math.min(Math.max(x, r), w - r);
      const qy = y - r;
      const d = Math.hypot(qx, qy) || 1;
      const t = Math.min(1, Math.max(0, 1 - (r - d) / (r * 0.7)));
      const i = (y * w + x) * 4;
      img.data[i] = 128 - (qx / d) * t * t * 127;
      img.data[i + 1] = 128 - (qy / d) * t * t * 127;
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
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
    view?.remove();
    svg?.remove();
    view = svg = null;
    thumb.classList.remove('has-lens');
  };

  const start = () => {
    const w = thumb.offsetWidth;
    const h = thumb.offsetHeight;
    if (!w || !h) return;

    const holder = document.createElement('div');
    holder.innerHTML = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${id}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB"><feImage href="${refractionMap(w, h)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/><feDisplacementMap in="SourceGraphic" in2="map" scale="${h * 0.4}" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
    svg = holder.firstElementChild!;
    document.body.appendChild(svg);

    const copy = bar.cloneNode(true) as HTMLElement;
    copy.querySelector(':scope > [class*="thumb"]')?.remove();
    copy.removeAttribute('id');
    copy.style.cssText = `position:absolute;left:0;top:0;margin:0;width:${bar.offsetWidth}px;height:${bar.offsetHeight}px;transform-origin:0 0;background:transparent;border-color:transparent;box-shadow:none;`;
    view = document.createElement('span');
    view.className = 'lg-lens-view';
    view.setAttribute('aria-hidden', 'true');
    view.style.filter = `url(#${id})`;
    view.appendChild(copy);
    thumb.appendChild(view);
    thumb.classList.add('has-lens');

    const zoom = 1.22;
    const follow = () => {
      const t = thumb.getBoundingClientRect();
      const b = bar.getBoundingClientRect();
      // المؤشر نفسه مكبر أثناء السحب، فنلغي تكبيره من النسخة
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
