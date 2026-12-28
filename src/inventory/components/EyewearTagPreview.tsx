import React, { useMemo } from 'react';
import {
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  EYEWEAR_TAG_TAGLINE_LINES,
  EyewearTagConfig,
  EyewearTagRecord,
  getEyewearTagTheme,
  getMaxDrawableQrSizeMm,
  normalizeEyewearTagConfig,
  splitPriceParts,
} from '../lib/eyewearTag';
import { renderQrPayloadDataUrl } from '../lib/eyewearTagPdf';

export type EyewearTagPreviewMode = 'spread' | 'front' | 'back';

interface EyewearTagPreviewProps {
  tag: EyewearTagRecord;
  config?: Partial<EyewearTagConfig>;
  mode?: EyewearTagPreviewMode;
  showDimensions?: boolean;
  showFoldLine?: boolean;
  showShadow?: boolean;
  className?: string;
}

/**
 * Scalable SVG preview supporting all 5 luxury themes, arbitrary custom dimensions,
 * both fold orientations (Front upright bottom or Back upright bottom), optional model name,
 * and optional FOLD label beside the bridge.
 */
export const EyewearTagPreview: React.FC<EyewearTagPreviewProps> = ({
  tag,
  config: rawConfig,
  mode = 'spread',
  showDimensions = true,
  showFoldLine,
  showShadow = true,
  className = '',
}) => {
  const config = useMemo(
    () => normalizeEyewearTagConfig(rawConfig ?? DEFAULT_TAG_CONFIG),
    [rawConfig]
  );
  const theme = useMemo(() => getEyewearTagTheme(config.themeId), [config.themeId]);
  const dims = useMemo(() => deriveTagDimensions(config), [config]);
  const qrDataUrl = useMemo(() => renderQrPayloadDataUrl(tag.qrPayload, 320), [tag.qrPayload]);

  const fW = dims.frontWidthMm;
  const fH = dims.frontHeightMm;
  const bStartX = dims.bridgeXStartMm;
  const bEndX = dims.bridgeXEndMm;
  const bStartY = dims.bridgeYStartMm;
  const bEndY = dims.bridgeYEndMm;
  const totalH = dims.totalHeightMm;
  const backY = dims.backYStartMm;
  const foldY = dims.foldYMm;
  const qrSize = dims.qrSizeMm;
  const s = Math.min(fW, fH) / 20;
  const effectiveFoldLine = showFoldLine ?? config.showFoldLine;

  const connectedPath = [
    `M 0 0`,
    `H ${fW}`,
    `V ${bStartY}`,
    `H ${bEndX}`,
    `V ${bEndY}`,
    `H ${fW}`,
    `V ${totalH}`,
    `H 0`,
    `V ${bEndY}`,
    `H ${bStartX}`,
    `V ${bStartY}`,
    `H 0`,
    `Z`,
  ].join(' ');

  const viewBox =
    mode === 'front'
      ? showDimensions
        ? `-7.8 -5.8 ${fW + 13.5} ${fH + 12.2}`
        : `0 0 ${fW} ${fH}`
      : mode === 'back'
      ? showDimensions
        ? `-7.8 -5.8 ${fW + 13.5} ${fH + 11.4}`
        : `0 0 ${fW} ${fH}`
      : showDimensions
      ? `-10.8 -5.8 ${fW + 22.8} ${totalH + 12.2}`
      : `0 0 ${fW} ${totalH}`;

  const cornerMarks = (
    ox: number,
    oy: number,
    w: number,
    h: number,
    len: number,
    color: string,
    sw: number
  ) => (
    <g stroke={color} strokeWidth={sw} fill="none">
      <path d={`M ${ox} ${oy + len} V ${oy} H ${ox + len}`} />
      <path d={`M ${ox + w - len} ${oy} H ${ox + w} V ${oy + len}`} />
      <path d={`M ${ox + w} ${oy + h - len} V ${oy + h} H ${ox + w - len}`} />
      <path d={`M ${ox + len} ${oy + h} H ${ox} V ${oy + h - len}`} />
    </g>
  );

  const cornerDots = (ox: number, oy: number, w: number, h: number, r: number, color: string) => (
    <g fill={color}>
      <circle cx={ox} cy={oy} r={r} />
      <circle cx={ox + w} cy={oy} r={r} />
      <circle cx={ox + w} cy={oy + h} r={r} />
      <circle cx={ox} cy={oy + h} r={r} />
    </g>
  );

  const cornerDiamonds = (
    ox: number,
    oy: number,
    w: number,
    h: number,
    r: number,
    color: string
  ) => (
    <g fill={color}>
      {[
        [ox, oy],
        [ox + w, oy],
        [ox + w, oy + h],
        [ox, oy + h],
      ].map(([cx, cy]) => (
        <polygon
          key={`${cx}-${cy}`}
          points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
        />
      ))}
    </g>
  );

  const ornamentalDivider = (
    x1: number,
    x2: number,
    y: number,
    lineColor: string,
    accentColor: string,
    sw = 0.14,
    diamondR = 0.28
  ) => {
    const mid = (x1 + x2) / 2;
    const gap = diamondR * 2.2;
    return (
      <g>
        <line x1={x1} y1={y} x2={mid - gap} y2={y} stroke={lineColor} strokeWidth={sw} />
        <line x1={mid + gap} y1={y} x2={x2} y2={y} stroke={lineColor} strokeWidth={sw} />
        <polygon
          points={`${mid},${y - diamondR} ${mid + diamondR},${y} ${mid},${y + diamondR} ${mid - diamondR},${y}`}
          fill={accentColor}
        />
      </g>
    );
  };

  const drawSvgFlower = (cx: number, cy: number, r: number, petalColor: string, centerColor: string) => (
    <g key={`fl-${cx}-${cy}`}>
      {[0, 72, 144, 216, 288].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const px = cx + Math.cos(rad) * r * 0.85;
        const py = cy + Math.sin(rad) * r * 0.85;
        return <circle key={deg} cx={px} cy={py} r={r * 0.56} fill={petalColor} />;
      })}
      <circle cx={cx} cy={cy} r={r * 0.44} fill={centerColor} />
    </g>
  );

  const drawSvgSparkle = (cx: number, cy: number, r: number, color: string) => (
    <path
      key={`sp-${cx}-${cy}`}
      d={`M ${cx} ${cy - r} Q ${cx + r * 0.18} ${cy - r * 0.18} ${cx + r} ${cy} Q ${cx + r * 0.18} ${cy + r * 0.18} ${cx} ${cy + r} Q ${cx - r * 0.18} ${cy + r * 0.18} ${cx - r} ${cy} Q ${cx - r * 0.18} ${cy - r * 0.18} ${cx} ${cy - r} Z`}
      fill={color}
    />
  );

  const drawSvgCar = (cx: number, cy: number, scale: number, bodyColor: string, windowColor: string, wheelColor: string) => (
    <g key={`car-${cx}-${cy}`} transform={`translate(${cx}, ${cy}) scale(${scale})`}>
      {/* Car body */}
      <rect x={-1.8} y={-0.35} width={3.6} height={1.15} rx={0.42} fill={bodyColor} />
      {/* Cabin roof */}
      <path d="M -1.05 -0.3 L -0.6 -1.1 H 0.65 L 1.15 -0.3 Z" fill={bodyColor} />
      {/* Windows */}
      <path d="M -0.82 -0.34 L -0.48 -0.88 H -0.05 V -0.34 Z" fill={windowColor} />
      <path d="M 0.08 -0.34 V -0.88 H 0.54 L 0.9 -0.34 Z" fill={windowColor} />
      {/* Wheels */}
      <circle cx={-1.0} cy={0.82} r={0.44} fill={wheelColor} />
      <circle cx={-1.0} cy={0.82} r={0.18} fill="#FFFFFF" />
      <circle cx={1.0} cy={0.82} r={0.44} fill={wheelColor} />
      <circle cx={1.0} cy={0.82} r={0.18} fill="#FFFFFF" />
    </g>
  );

  const filterId = `tag-sh-${tag.variantId}-${config.themeId}-${mode}`;
  const codeText = (tag.qrPayload || tag.sku).trim();
  const brandText = (tag.brand || 'MIDO').toUpperCase();
  const hasModel = config.showModelName && Boolean(tag.modelName.trim());
  const showSubSku = Boolean(tag.sku) && tag.sku.toUpperCase() !== codeText.toUpperCase();

  // Render Front Face in local box (0..fW × 0..fH)
  const renderFrontSvg = () => {
    const maxDrawableQr = getMaxDrawableQrSizeMm(dims, hasModel);
    const drawQrSize = Math.min(qrSize, maxDrawableQr);
    const isOversizedQr = drawQrSize > fH - 13;
    const qrX = (fW - drawQrSize) / 2;
    const isEdgeToEdgeQr = qrX < 1.15;
    const frameInset = isEdgeToEdgeQr ? 0.18 : 0.48;
    const frameInnerInset = isEdgeToEdgeQr ? 0.18 : 0.88;
    const frameStroke = isEdgeToEdgeQr ? 0.14 : 0.18;
    const frameRadius = isEdgeToEdgeQr ? 0.3 : 0.48;
    const qrY = isEdgeToEdgeQr
      ? Math.max(0.32, Math.min(0.65, (fH - drawQrSize) * 0.045))
      : Math.max(isOversizedQr ? 1.05 : 1.38, Math.min(2.1, (fH - drawQrSize) * 0.1));
    const bracketPad = 0.28;
    const dividerY = qrY + drawQrSize + (isEdgeToEdgeQr ? 0.34 : 0.72);
    const infoStartY = dividerY + (isEdgeToEdgeQr ? 0.32 : 0.42);
    const infoEndY = fH - (isOversizedQr ? 0.82 : 1.18);
    const infoSpan = Math.max(6.5, infoEndY - infoStartY);
    const brandY = infoStartY + infoSpan * (hasModel ? 0.105 : 0.12);
    const modelY = infoStartY + infoSpan * 0.27;
    const colorY = infoStartY + infoSpan * (hasModel ? 0.425 : 0.305);
    const priceY = infoStartY + infoSpan * (hasModel ? 0.648 : 0.568);
    const codeY = infoStartY + infoSpan * (showSubSku ? 0.83 : 0.86);
    const subSkuY = infoStartY + infoSpan * 0.95;
    const priceBoxH = Math.max(2.45, Math.min(isOversizedQr ? 3.2 : 3.85, infoSpan * 0.26));
    const priceBoxW = Math.max(1, fW - 4.4);
    const { amount: priceAmount, currency: priceCurrency } = splitPriceParts(tag.priceFormatted);
    const priceGradId = `price-grad-${tag.variantId}-${theme.id}-${mode}`;
    const badgeMap: Record<
      typeof theme.id,
      {
        gradTop: string;
        gradBottom: string;
        outerStroke: string;
        innerStroke: string;
        accent: string;
        amountColor: string;
        currencyColor: string;
        radiusMm: number;
        ornament: 'diamond' | 'dot';
      }
    > = {
      classic_gold: {
        gradTop: '#FFFEFB',
        gradBottom: '#F7EED7',
        outerStroke: '#C5A059',
        innerStroke: '#E8D8B2',
        accent: '#B89242',
        amountColor: '#1E293B',
        currencyColor: '#8B6A28',
        radiusMm: 0.45,
        ornament: 'diamond',
      },
      modern_navy: {
        gradTop: '#162944',
        gradBottom: '#0C1829',
        outerStroke: '#C9A75C',
        innerStroke: '#7A6438',
        accent: '#DEC27E',
        amountColor: '#FFFFFF',
        currencyColor: '#E8CF8E',
        radiusMm: 0.48,
        ornament: 'diamond',
      },
      minimal_black: {
        gradTop: '#1F242E',
        gradBottom: '#0E1117',
        outerStroke: '#DEC27E',
        innerStroke: '#4B4435',
        accent: '#DEC27E',
        amountColor: '#FFFFFF',
        currencyColor: '#EFE0B2',
        radiusMm: 0.42,
        ornament: 'diamond',
      },
      sky_pearl: {
        gradTop: '#F8FCFF',
        gradBottom: '#E3F2FD',
        outerStroke: '#0369A1',
        innerStroke: '#C5A059',
        accent: '#0369A1',
        amountColor: '#0C4A6E',
        currencyColor: '#0369A1',
        radiusMm: 0.48,
        ornament: 'dot',
      },
      ivory_editorial: {
        gradTop: '#FFFEFA',
        gradBottom: '#F3E8CE',
        outerStroke: '#9A7028',
        innerStroke: '#DFCCA0',
        accent: '#9A7028',
        amountColor: '#3B2809',
        currencyColor: '#785214',
        radiusMm: 0.36,
        ornament: 'diamond',
      },
      rose_glam: {
        gradTop: '#FFFBFD',
        gradBottom: '#F7E3E8',
        outerStroke: '#B76E79',
        innerStroke: '#EBCBD2',
        accent: '#B76E79',
        amountColor: '#4A1D29',
        currencyColor: '#9E4D5B',
        radiusMm: priceBoxH * 0.44,
        ornament: 'diamond',
      },
      kids_sky: {
        gradTop: '#F0F9FF',
        gradBottom: '#CDECFD',
        outerStroke: '#0284C7',
        innerStroke: '#FFFFFF',
        accent: '#F59E0B',
        amountColor: '#0C4A6E',
        currencyColor: '#0284C7',
        radiusMm: priceBoxH * 0.46,
        ornament: 'dot',
      },
      kids_pink: {
        gradTop: '#FFF5F9',
        gradBottom: '#FCD5E6',
        outerStroke: '#DB2777',
        innerStroke: '#FFFFFF',
        accent: '#F472B6',
        amountColor: '#831843',
        currencyColor: '#BE185D',
        radiusMm: priceBoxH * 0.46,
        ornament: 'dot',
      },
    };
    const b = badgeMap[theme.id];
    const px = (fW - priceBoxW) / 2;
    const py = priceY - priceBoxH / 2;

    return (
      <g>
        <rect
          x={0.14}
          y={0.14}
          width={fW - 0.28}
          height={fH - 0.28}
          rx={0.5}
          fill={theme.frontBg}
        />

        {qrDataUrl ? (
          <image
            href={qrDataUrl}
            x={qrX}
            y={qrY}
            width={drawQrSize}
            height={drawQrSize}
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <rect
            x={qrX + 0.4}
            y={qrY + 0.4}
            width={Math.max(1, drawQrSize - 0.8)}
            height={Math.max(1, drawQrSize - 0.8)}
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth={0.18}
          />
        )}

        {!isEdgeToEdgeQr &&
          cornerMarks(
            qrX - bracketPad,
            qrY - bracketPad,
            drawQrSize + bracketPad * 2,
            drawQrSize + bracketPad * 2,
            1.15 * s,
            theme.qrCornerColor,
            0.14
          )}

        {/* Ornamental boutique hairline divider separating QR & details */}
        {isEdgeToEdgeQr ? (
          <line
            x1={frameInset + 0.4}
            y1={dividerY}
            x2={fW - frameInset - 0.4}
            y2={dividerY}
            stroke={theme.frontBorderOuter}
            strokeWidth={0.12}
          />
        ) : (
          ornamentalDivider(
            frameInnerInset + 1.1,
            fW - frameInnerInset - 1.1,
            dividerY,
            theme.frontBorderInner,
            theme.qrCornerColor,
            0.13,
            0.22
          )
        )}

        {/* Refined outer & inner hairline frame harmonized with the active theme */}
        <rect
          x={frameInset}
          y={frameInset}
          width={fW - frameInset * 2}
          height={fH - frameInset * 2}
          rx={frameRadius}
          fill="none"
          stroke={theme.frontBorderOuter}
          strokeWidth={frameStroke}
        />
        {!isEdgeToEdgeQr && (
          <>
            <rect
              x={frameInnerInset}
              y={frameInnerInset}
              width={fW - frameInnerInset * 2}
              height={fH - frameInnerInset * 2}
              rx={0.28}
              fill="none"
              stroke={theme.frontBorderInner}
              strokeWidth={0.1}
            />
            {theme.frontAccentBar && (
              <line
                x1={fW / 2 - 2.4 * s}
                y1={frameInset}
                x2={fW / 2 + 2.4 * s}
                y2={frameInset}
                stroke={theme.frontAccentBar}
                strokeWidth={0.34}
                strokeLinecap="round"
              />
            )}
          </>
        )}

        <g fontFamily="Cairo, Segoe UI, Arial, sans-serif" textAnchor="middle">
          <text
            x={fW / 2}
            y={brandY}
            dominantBaseline="middle"
            fontSize={Math.min(2.15, 1.82 * s)}
            fontWeight="800"
            letterSpacing="0.14"
            fill={theme.brandColor}
            lengthAdjust="spacingAndGlyphs"
            textLength={brandText.length > 10 ? fW - 3.8 : undefined}
          >
            {brandText}
          </text>

          {hasModel && (
            <text
              x={fW / 2}
              y={modelY}
              dominantBaseline="middle"
              fontSize={Math.min(1.55, 1.28 * s)}
              fontWeight="600"
              fill={theme.modelColor}
            >
              {tag.modelName}
            </text>
          )}

          <text
            x={fW / 2}
            y={colorY}
            dominantBaseline="middle"
            fontSize={Math.min(1.85, 1.56 * s)}
            fontWeight="600"
            fill={theme.colorTextColor}
            lengthAdjust="spacingAndGlyphs"
            textLength={tag.colorName.length > 13 ? fW - 3.8 : undefined}
          >
            {tag.colorName}
          </text>

          <defs>
            <linearGradient id={priceGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={b.gradTop} />
              <stop offset="100%" stopColor={b.gradBottom} />
            </linearGradient>
          </defs>

          <rect
            x={px}
            y={py}
            width={priceBoxW}
            height={priceBoxH}
            rx={b.radiusMm}
            fill={`url(#${priceGradId})`}
            stroke={b.outerStroke}
            strokeWidth={0.16}
          />
          <rect
            x={px + 0.28}
            y={py + 0.28}
            width={priceBoxW - 0.56}
            height={priceBoxH - 0.56}
            rx={Math.max(0.16, b.radiusMm - 0.18)}
            fill="none"
            stroke={b.innerStroke}
            strokeWidth={0.08}
          />
          {[px + 1.15, px + priceBoxW - 1.15].map((ox) =>
            b.ornament === 'diamond' ? (
              <polygon
                key={ox}
                points={`${ox},${priceY - 0.2} ${ox + 0.2},${priceY} ${ox},${priceY + 0.2} ${ox - 0.2},${priceY}`}
                fill={b.accent}
              />
            ) : (
              <circle key={ox} cx={ox} cy={priceY} r={0.18} fill={b.accent} />
            )
          )}

          <text
            x={fW / 2}
            y={priceY + 0.06}
            dominantBaseline="middle"
            fontWeight="800"
          >
            <tspan fontSize={Math.min(2.42, priceBoxH * 0.64)} fill={b.amountColor}>
              {priceAmount}
            </tspan>
            {priceCurrency && (
              <tspan
                dx="0.42"
                dy="0.14"
                fontSize={Math.min(1.42, priceBoxH * 0.36)}
                fontWeight="700"
                letterSpacing="0.08"
                fill={b.currencyColor}
              >
                {priceCurrency}
              </tspan>
            )}
          </text>

          <text
            x={fW / 2}
            y={codeY}
            dominantBaseline="middle"
            fontSize={Math.min(1.52, 1.3 * s)}
            fontWeight="600"
            letterSpacing="0.06"
            fill={theme.codeColor}
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            lengthAdjust="spacingAndGlyphs"
            textLength={codeText.length > 13 ? fW - 3.8 : undefined}
          >
            {codeText}
          </text>

          {showSubSku && (
            <text
              x={fW / 2}
              y={subSkuY}
              dominantBaseline="middle"
              fontSize={Math.min(1.08, 0.92 * s)}
              fontWeight="500"
              letterSpacing="0.05"
              fill="#64748B"
              fontFamily="JetBrains Mono, ui-monospace, monospace"
            >
              {tag.sku}
            </text>
          )}
        </g>
      </g>
    );
  };

  // Render bespoke luxury Back Face in local box (0..fW × 0..fH)
  const renderBackSvg = () => {
    const bgGradId = `back-grad-${tag.variantId}-${theme.id}-${mode}`;
    const bgTop = theme.backBgTop || theme.backBg;
    const bgBottom = theme.backBgBottom || theme.backBg;
    const frameStyle = theme.backFrameStyle || 'classic';
    const silhouette = theme.frameSilhouette || 'acetate_square';

    const renderGlassesSilhouette = () => {
      if (silhouette === 'aviator') {
        // Bold men's double-bridge aviator / navigator sunglasses
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M -5.9 -1.25 Q -3.4 -1.65 -0.95 -1.1 C -0.75 0.6 -1.55 2.1 -3.35 2.1 C -5.15 2.1 -6.05 0.6 -5.9 -1.25 Z"
              fill={theme.glassesFill}
              stroke={theme.glassesStroke}
              strokeWidth={0.34}
            />
            <path
              d="M 5.9 -1.25 Q 3.4 -1.65 0.95 -1.1 C 0.75 0.6 1.55 2.1 3.35 2.1 C 5.15 2.1 6.05 0.6 5.9 -1.25 Z"
              fill={theme.glassesFill}
              stroke={theme.glassesStroke}
              strokeWidth={0.34}
            />
            {/* Signature double bridge brow bar + lower arch */}
            <line x1={-4.6} y1={-1.48} x2={4.6} y2={-1.48} stroke={theme.glassesBridge} strokeWidth={0.3} />
            <path d="M -0.98 -0.68 Q 0 -1.25 0.98 -0.68" fill="none" stroke={theme.glassesBridge} strokeWidth={0.26} />
            <line x1={-5.9} y1={-0.95} x2={-7.3} y2={-1.25} stroke={theme.glassesBridge} strokeWidth={0.28} />
            <line x1={5.9} y1={-0.95} x2={7.3} y2={-1.25} stroke={theme.glassesBridge} strokeWidth={0.28} />
            <line x1={-4.7} y1={0.55} x2={-3.65} y2={-0.75} stroke="#FFFFFF" strokeWidth={0.2} opacity="0.55" />
            <line x1={1.95} y1={0.55} x2={3.0} y2={-0.75} stroke="#FFFFFF" strokeWidth={0.2} opacity="0.55" />
          </g>
        );
      }

      if (silhouette === 'cateye') {
        // Glamorous lifted women's cat-eye sunglasses
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M -6.35 -1.75 Q -3.6 -1.4 -0.92 -0.65 C -0.75 0.85 -1.75 1.85 -3.5 1.85 C -5.1 1.85 -6.05 0.55 -6.35 -1.75 Z"
              fill={theme.glassesFill}
              stroke={theme.glassesStroke}
              strokeWidth={0.36}
            />
            <path
              d="M 6.35 -1.75 Q 3.6 -1.4 0.92 -0.65 C 0.75 0.85 1.75 1.85 3.5 1.85 C 5.1 1.85 6.05 0.55 6.35 -1.75 Z"
              fill={theme.glassesFill}
              stroke={theme.glassesStroke}
              strokeWidth={0.36}
            />
            <path d="M -0.92 -0.45 Q 0 -1.1 0.92 -0.45" fill="none" stroke={theme.glassesBridge} strokeWidth={0.28} />
            <circle cx={-5.8} cy={-1.35} r={0.24} fill="#FFFFFF" opacity="0.9" />
            <circle cx={5.8} cy={-1.35} r={0.24} fill="#FFFFFF" opacity="0.9" />
            <line x1={-4.65} y1={0.55} x2={-3.7} y2={-0.62} stroke="#FFFFFF" strokeWidth={0.22} opacity="0.7" />
            <line x1={2.1} y1={0.55} x2={3.05} y2={-0.62} stroke="#FFFFFF" strokeWidth={0.22} opacity="0.7" />
          </g>
        );
      }

      if (silhouette === 'wire_round') {
        // Fine titanium metal wireframe round optical spectacles
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <circle cx={-3.35} cy={0.1} r={2.25} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.24} />
            <circle cx={3.35} cy={0.1} r={2.25} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.24} />
            <path d="M -1.1 -0.2 Q 0 -0.95 1.1 -0.2" fill="none" stroke={theme.glassesBridge} strokeWidth={0.24} />
            <line x1={-5.6} y1={-0.15} x2={-7.25} y2={-0.65} stroke={theme.glassesBridge} strokeWidth={0.22} />
            <line x1={5.6} y1={-0.15} x2={7.25} y2={-0.65} stroke={theme.glassesBridge} strokeWidth={0.22} />
            {/* Tiny metallic end-piece pearls */}
            <circle cx={-5.6} cy={-0.15} r={0.22} fill={theme.glassesStroke} />
            <circle cx={5.6} cy={-0.15} r={0.22} fill={theme.glassesStroke} />
            <path d="M -4.45 -0.8 A 1.55 1.55 0 0 1 -3.0 -1.35" fill="none" stroke="#FFFFFF" strokeWidth={0.22} opacity="0.85" />
            <path d="M 2.25 -0.8 A 1.55 1.55 0 0 1 3.7 -1.35" fill="none" stroke="#FFFFFF" strokeWidth={0.22} opacity="0.85" />
          </g>
        );
      }

      if (silhouette === 'estate_bold') {
        // Sharp geometric obsidian boutique wayfarer / estate frame
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <rect x={-6.0} y={-1.65} width={5.15} height={3.2} rx={0.62} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.44} />
            <rect x={0.85} y={-1.65} width={5.15} height={3.2} rx={0.62} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.44} />
            {/* Sculpted top browline bar */}
            <line x1={-6.15} y1={-1.52} x2={6.15} y2={-1.52} stroke={theme.glassesStroke} strokeWidth={0.4} />
            <rect x={-5.5} y={-1.15} width={0.48} height={0.22} rx={0.1} fill={theme.glassesStroke} />
            <rect x={5.02} y={-1.15} width={0.48} height={0.22} rx={0.1} fill={theme.glassesStroke} />
            <line x1={-6.0} y1={-1.0} x2={-7.35} y2={-1.25} stroke={theme.glassesBridge} strokeWidth={0.32} />
            <line x1={6.0} y1={-1.0} x2={7.35} y2={-1.25} stroke={theme.glassesBridge} strokeWidth={0.32} />
            <line x1={-4.6} y1={0.55} x2={-3.85} y2={-0.65} stroke="#FFFFFF" strokeWidth={0.18} opacity="0.45" />
            <line x1={2.2} y1={0.55} x2={2.95} y2={-0.65} stroke="#FFFFFF" strokeWidth={0.18} opacity="0.45" />
          </g>
        );
      }

      if (silhouette === 'tr_oval') {
        // Ultralight flexible oval TR silhouette with sculpted double-line bridge
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <ellipse cx={-3.35} cy={0.05} rx={2.55} ry={1.75} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.28} />
            <ellipse cx={3.35} cy={0.05} rx={2.55} ry={1.75} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.28} />
            <path d="M -0.85 -0.35 Q 0 -1.05 0.85 -0.35" fill="none" stroke={theme.glassesBridge} strokeWidth={0.28} />
            <path d="M -5.88 -0.25 Q -6.8 -0.65 -7.45 -0.45" fill="none" stroke={theme.glassesBridge} strokeWidth={0.26} />
            <path d="M 5.88 -0.25 Q 6.8 -0.65 7.45 -0.45" fill="none" stroke={theme.glassesBridge} strokeWidth={0.26} />
            <line x1={-4.35} y1={0.5} x2={-3.55} y2={-0.65} stroke="#FFFFFF" strokeWidth={0.2} opacity="0.7" />
            <line x1={2.35} y1={0.5} x2={3.15} y2={-0.65} stroke="#FFFFFF" strokeWidth={0.2} opacity="0.7" />
          </g>
        );
      }

      if (silhouette === 'kids_round') {
        // Playful chunky rounded kids spectacles
        return (
          <g strokeLinecap="round" strokeLinejoin="round">
            <circle cx={-3.15} cy={0.1} r={2.2} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.44} />
            <circle cx={3.15} cy={0.1} r={2.2} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.44} />
            <path d="M -0.95 -0.2 Q 0 -0.9 0.95 -0.2" fill="none" stroke={theme.glassesBridge} strokeWidth={0.42} />
            <line x1={-5.35} y1={-0.1} x2={-6.95} y2={-0.6} stroke={theme.glassesStroke} strokeWidth={0.34} />
            <line x1={5.35} y1={-0.1} x2={6.95} y2={-0.6} stroke={theme.glassesStroke} strokeWidth={0.34} />
            <circle cx={-3.85} cy={-0.75} r={0.36} fill="#FFFFFF" opacity="0.8" />
            <circle cx={2.45} cy={-0.75} r={0.36} fill="#FFFFFF" opacity="0.8" />
          </g>
        );
      }

      // Default: 'acetate_square' (Classic Gold / Fashion Plastic) — sculptural rounded-square frame
      return (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect x={-5.95} y={-1.7} width={5.1} height={3.45} rx={1.15} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.42} />
          <rect x={0.85} y={-1.7} width={5.1} height={3.45} rx={1.15} fill={theme.glassesFill} stroke={theme.glassesStroke} strokeWidth={0.42} />
          <path d="M -0.9 -0.65 Q 0 -1.35 0.9 -0.65" fill="none" stroke={theme.glassesBridge} strokeWidth={0.36} />
          <line x1={-5.95} y1={-0.75} x2={-7.25} y2={-1.08} stroke={theme.glassesBridge} strokeWidth={0.32} />
          <line x1={5.95} y1={-0.75} x2={7.25} y2={-1.08} stroke={theme.glassesBridge} strokeWidth={0.32} />
          <circle cx={-5.2} cy={-1.1} r={0.18} fill={theme.glassesStroke} />
          <circle cx={5.2} cy={-1.1} r={0.18} fill={theme.glassesStroke} />
          <line x1={-4.65} y1={0.5} x2={-3.85} y2={-0.7} stroke="#FFFFFF" strokeWidth={0.22} opacity="0.72" />
          <line x1={2.15} y1={0.5} x2={2.95} y2={-0.7} stroke="#FFFFFF" strokeWidth={0.22} opacity="0.72" />
        </g>
      );
    };

    // Beveled chamfered inner rectangle path for minimal_black / estate
    const bx = 1.25;
    const by = 1.25;
    const bw = fW - 2.5;
    const bh = fH - 2.5;
    const ch = 1.35 * s;
    const beveledPath = `M ${bx + ch} ${by} H ${bx + bw - ch} L ${bx + bw} ${by + ch} V ${by + bh - ch} L ${bx + bw - ch} ${by + bh} H ${bx + ch} L ${bx} ${by + bh - ch} V ${by + ch} Z`;

    // Notched gallery inner frame path for ivory_editorial / TR
    const nx = 1.18;
    const ny = 1.18;
    const nw = fW - 2.36;
    const nh = fH - 2.36;
    const nr = 1.15 * s;
    const notchedPath = `M ${nx + nr} ${ny} H ${nx + nw - nr} A ${nr} ${nr} 0 0 0 ${nx + nw} ${ny + nr} V ${ny + nh - nr} A ${nr} ${nr} 0 0 0 ${nx + nw - nr} ${ny + nh} H ${nx + nr} A ${nr} ${nr} 0 0 0 ${nx} ${ny + nh - nr} V ${ny + nr} A ${nr} ${nr} 0 0 0 ${nx + nr} ${ny} Z`;

    return (
      <g>
        <defs>
          <linearGradient id={bgGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={bgTop} />
            <stop offset="100%" stopColor={bgBottom} />
          </linearGradient>
        </defs>

        <rect
          x={0.28}
          y={0.28}
          width={fW - 0.56}
          height={fH - 0.56}
          rx={0.5}
          fill={`url(#${bgGradId})`}
        />

        {/* Outer tailored border */}
        <rect
          x={0.58}
          y={0.58}
          width={fW - 1.16}
          height={fH - 1.16}
          rx={frameStyle === 'playful' ? 0.95 : 0.42}
          fill="none"
          stroke={theme.backBorderOuter}
          strokeWidth={0.2}
        />

        {/* Category-specific inner decorative frame */}
        {frameStyle === 'beveled' ? (
          <>
            <path d={beveledPath} fill="none" stroke={theme.backBorderInner} strokeWidth={0.14} />
            <line x1={0.58} y1={fH / 2} x2={1.25} y2={fH / 2} stroke={theme.backCornerAccent} strokeWidth={0.22} />
            <line x1={fW - 1.25} y1={fH / 2} x2={fW - 0.58} y2={fH / 2} stroke={theme.backCornerAccent} strokeWidth={0.22} />
          </>
        ) : frameStyle === 'notched' ? (
          <>
            <path d={notchedPath} fill="none" stroke={theme.backBorderInner} strokeWidth={0.14} />
            {cornerMarks(1.5, 1.5, fW - 3.0, fH - 3.0, 1.0 * s, theme.backCornerAccent, 0.14)}
          </>
        ) : frameStyle === 'playful' ? (
          <rect
            x={1.18}
            y={1.18}
            width={fW - 2.36}
            height={fH - 2.36}
            rx={0.72}
            fill="none"
            stroke={theme.backBorderInner}
            strokeWidth={0.18}
            strokeDasharray="0.7 0.55"
          />
        ) : (
          <rect
            x={1.12}
            y={1.12}
            width={fW - 2.24}
            height={fH - 2.24}
            rx={0.28}
            fill="none"
            stroke={theme.backBorderInner}
            strokeWidth={0.1}
          />
        )}

        {/* Corner & Frame-style ornaments */}
        {frameStyle === 'pearl' ? (
          <g fill={theme.backCornerAccent}>
            {cornerDots(1.12, 1.12, fW - 2.24, fH - 2.24, 0.3, theme.backCornerAccent)}
            <circle cx={fW / 2} cy={1.12} r={0.34} fill="#FFFFFF" stroke={theme.backCornerAccent} strokeWidth={0.16} />
            <circle cx={fW / 2} cy={fH - 1.12} r={0.34} fill="#FFFFFF" stroke={theme.backCornerAccent} strokeWidth={0.16} />
          </g>
        ) : frameStyle === 'architectural' ? (
          cornerMarks(1.42, 1.42, fW - 2.84, fH - 2.84, 1.65 * s, theme.backCornerAccent, 0.24)
        ) : theme.backCornerStyle === 'dots' ? (
          cornerDots(1.12, 1.12, fW - 2.24, fH - 2.24, 0.24, theme.backCornerAccent)
        ) : theme.backCornerStyle === 'double' ? (
          cornerDiamonds(1.12, 1.12, fW - 2.24, fH - 2.24, 0.34, theme.backCornerAccent)
        ) : (
          cornerMarks(1.55, 1.55, fW - 3.1, fH - 3.1, 1.35 * s, theme.backCornerAccent, 0.16)
        )}

        {/* Top & Bottom bespoke category signature motifs */}
        {theme.backMotif === 'atelier_gold' && (
          <g>
            {/* Delicate gilded top arch crest */}
            <path
              d={`M ${fW * 0.24} ${fH * 0.135} Q ${fW / 2} ${fH * 0.068} ${fW * 0.76} ${fH * 0.135}`}
              fill="none"
              stroke={theme.backCornerAccent}
              strokeWidth={0.16}
            />
            <polygon
              points={`${fW / 2},${fH * 0.072 - 0.38} ${fW / 2 + 0.38},${fH * 0.072} ${fW / 2},${fH * 0.072 + 0.38} ${fW / 2 - 0.38},${fH * 0.072}`}
              fill={theme.backCornerAccent}
            />
            {/* Bottom filigree flourish */}
            {ornamentalDivider(fW * 0.28, fW * 0.72, fH * 0.905, theme.backDividerColor, theme.backCornerAccent, 0.12, 0.26)}
          </g>
        )}

        {theme.backMotif === 'estate_obsidian' && (
          <g>
            {/* Top boutique bar & diamond crown */}
            <line x1={fW * 0.3} y1={fH * 0.11} x2={fW * 0.7} y2={fH * 0.11} stroke={theme.backCornerAccent} strokeWidth={0.16} />
            <polygon
              points={`${fW / 2},${fH * 0.11 - 0.32} ${fW / 2 + 0.32},${fH * 0.11} ${fW / 2},${fH * 0.11 + 0.32} ${fW / 2 - 0.32},${fH * 0.11}`}
              fill={theme.backBg}
              stroke={theme.backCornerAccent}
              strokeWidth={0.14}
            />
            {/* Twin micro-ticks beside bottom edge */}
            <line x1={fW * 0.34} y1={fH * 0.905} x2={fW * 0.66} y2={fH * 0.905} stroke={theme.backCornerAccent} strokeWidth={0.15} />
            <circle cx={fW * 0.31} cy={fH * 0.905} r={0.16} fill={theme.backCornerAccent} />
            <circle cx={fW * 0.69} cy={fH * 0.905} r={0.16} fill={theme.backCornerAccent} />
          </g>
        )}

        {theme.backMotif === 'metal_pearl' && (
          <g>
            {/* Delicate pearl triple-dot constellation */}
            <circle cx={fW * 0.38} cy={fH * 0.115} r={0.22 * s} fill="#7DD3FC" />
            <circle cx={fW * 0.5} cy={fH * 0.105} r={0.32 * s} fill="#0369A1" />
            <circle cx={fW * 0.62} cy={fH * 0.115} r={0.22 * s} fill="#7DD3FC" />
            <line x1={fW * 0.24} y1={fH * 0.905} x2={fW * 0.76} y2={fH * 0.905} stroke="#C5A059" strokeWidth={0.14} />
            <circle cx={fW / 2} cy={fH * 0.905} r={0.26 * s} fill="#0369A1" />
          </g>
        )}

        {theme.backMotif === 'royal_ivory' && (
          <g>
            {/* Heritage chevron crest */}
            <path
              d={`M ${fW * 0.34} ${fH * 0.118} L ${fW / 2} ${fH * 0.088} L ${fW * 0.66} ${fH * 0.118}`}
              fill="none"
              stroke={theme.backCornerAccent}
              strokeWidth={0.15}
            />
            <path
              d={`M ${fW * 0.34} ${fH * 0.892} L ${fW / 2} ${fH * 0.922} L ${fW * 0.66} ${fH * 0.892}`}
              fill="none"
              stroke={theme.backCornerAccent}
              strokeWidth={0.15}
            />
          </g>
        )}

        {theme.backMotif === 'mens_aviator' && (
          <g>
            {/* Crisp golden compass-sunburst bar */}
            <line x1={fW * 0.22} y1={fH * 0.11} x2={fW * 0.43} y2={fH * 0.11} stroke={theme.backCornerAccent} strokeWidth={0.16} />
            <line x1={fW * 0.57} y1={fH * 0.11} x2={fW * 0.78} y2={fH * 0.11} stroke={theme.backCornerAccent} strokeWidth={0.16} />
            <circle cx={fW / 2} cy={fH * 0.11} r={0.34 * s} fill={theme.backCornerAccent} />
            {/* Sleek tuxedo twin horizon bars */}
            <line x1={fW * 0.26} y1={fH * 0.898} x2={fW * 0.74} y2={fH * 0.898} stroke={theme.backCornerAccent} strokeWidth={0.14} />
            <line x1={fW * 0.38} y1={fH * 0.916} x2={fW * 0.62} y2={fH * 0.916} stroke={theme.backCornerAccent} strokeWidth={0.12} opacity={0.75} />
          </g>
        )}

        {theme.backMotif === 'women_chic' && (
          <g>
            {drawSvgSparkle(fW * 0.18, fH * 0.13, 0.72 * s, '#C8808C')}
            {drawSvgSparkle(fW * 0.82, fH * 0.13, 0.72 * s, '#C8808C')}
            {drawSvgSparkle(fW * 0.24, fH * 0.905, 0.48 * s, '#D9A0AA')}
            {drawSvgSparkle(fW * 0.76, fH * 0.905, 0.48 * s, '#D9A0AA')}
            <path
              d={`M ${fW * 0.28} ${fH * 0.132} Q ${fW / 2} ${fH * 0.072} ${fW * 0.72} ${fH * 0.132}`}
              fill="none"
              stroke="#E7C1C8"
              strokeWidth={0.14}
            />
          </g>
        )}

        {theme.backMotif === 'kids_cars' && (
          <g>
            {drawSvgSparkle(fW * 0.19, fH * 0.12, 0.65 * s, '#F59E0B')}
            {drawSvgSparkle(fW * 0.81, fH * 0.12, 0.65 * s, '#F59E0B')}
            {drawSvgSparkle(fW * 0.5, fH * 0.1, 0.48 * s, '#38BDF8')}
            {drawSvgCar(fW * 0.27, fH * 0.905, 0.92 * s, '#0284C7', '#E0F2FE', '#0F172A')}
            {drawSvgCar(fW * 0.73, fH * 0.905, 0.92 * s, '#38BDF8', '#F0F9FF', '#0F172A')}
            <circle cx={fW * 0.5} cy={fH * 0.905} r={0.28 * s} fill="#F59E0B" />
          </g>
        )}

        {theme.backMotif === 'kids_flowers' && (
          <g>
            {drawSvgFlower(fW * 0.19, fH * 0.12, 0.82 * s, '#F472B6', '#FDE047')}
            {drawSvgFlower(fW * 0.81, fH * 0.12, 0.82 * s, '#F472B6', '#FDE047')}
            {drawSvgSparkle(fW * 0.5, fH * 0.1, 0.48 * s, '#EC4899')}
            {drawSvgFlower(fW * 0.25, fH * 0.905, 0.78 * s, '#EC4899', '#FEF08A')}
            {drawSvgFlower(fW * 0.5, fH * 0.908, 0.62 * s, '#F9A8D4', '#FACC15')}
            {drawSvgFlower(fW * 0.75, fH * 0.905, 0.78 * s, '#EC4899', '#FEF08A')}
          </g>
        )}

        {/* Bespoke category glasses emblem scaled cleanly to face width */}
        <g transform={`translate(${fW / 2}, ${fH * 0.255}) scale(${s})`}>
          {renderGlassesSilhouette()}
        </g>

        {/* Refined edition micro-label giving each category an authentic luxury identity */}
        {theme.editionLabel && (
          <text
            x={fW / 2}
            y={fH * 0.378}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={0.78 * s}
            fontWeight="700"
            letterSpacing="0.22"
            fill={theme.backCornerAccent}
            fontFamily="Cairo, Segoe UI, Arial, sans-serif"
          >
            {theme.editionLabel}
          </text>
        )}

        <text
          x={fW / 2}
          y={fH * 0.482}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={3.25 * s}
          fontWeight="700"
          fill={theme.wordmarkColor}
          fontFamily='Georgia, "Times New Roman", serif'
          letterSpacing="0.4"
        >
          MIDO
        </text>
        <text
          x={fW / 2}
          y={fH * 0.588}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={2.28 * s}
          fontWeight="600"
          fill={theme.wordmarkColor}
          fontFamily='Georgia, "Times New Roman", serif'
          letterSpacing="0.34"
        >
          OPTICS
        </text>

        {ornamentalDivider(
          fW * 0.2,
          fW * 0.8,
          fH * 0.678,
          theme.backDividerColor,
          theme.backCornerAccent,
          0.13,
          0.24
        )}

        <text
          x={fW / 2}
          y={fH * 0.752}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={0.96 * s}
          fontWeight="600"
          letterSpacing="0.02"
          fill={theme.taglineColor}
          fontFamily="Cairo, Segoe UI, Arial, sans-serif"
        >
          {EYEWEAR_TAG_TAGLINE_LINES[0]}
        </text>
        <text
          x={fW / 2}
          y={fH * 0.812}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={0.96 * s}
          fontWeight="600"
          letterSpacing="0.02"
          fill={theme.taglineColor}
          fontFamily="Cairo, Segoe UI, Arial, sans-serif"
        >
          {EYEWEAR_TAG_TAGLINE_LINES[1]}
        </text>
      </g>
    );
  };

  const isFrontBottom = config.orientation === 'front_bottom_upright';

  return (
    <svg
      viewBox={viewBox}
      className={`w-full h-auto block select-none ${className}`}
      role="img"
      aria-label={`Eyewear tag preview (${theme.nameEn}) for ${tag.brand} ${tag.colorName} (${codeText})`}
    >
      {showShadow && (
        <defs>
          <filter id={filterId} x="-20%" y="-8%" width="140%" height="120%">
            <feDropShadow dx="0" dy="0.5" stdDeviation="0.6" floodColor="#0f172a" floodOpacity="0.14" />
          </filter>
        </defs>
      )}

      {mode === 'front' ? (
        <g filter={showShadow ? `url(#${filterId})` : undefined}>
          {renderFrontSvg()}
        </g>
      ) : mode === 'back' ? (
        <g filter={showShadow ? `url(#${filterId})` : undefined}>
          {renderBackSvg()}
        </g>
      ) : (
        <g filter={showShadow ? `url(#${filterId})` : undefined}>
          {/* Connected outer silhouette */}
          <path d={connectedPath} fill={theme.bridgeBg} stroke="#CBD5E1" strokeWidth="0.16" />

          {/* Bridge vertical edge accents */}
          <line
            x1={bStartX + 0.55}
            y1={bStartY - 0.5}
            x2={bStartX + 0.55}
            y2={bEndY + 0.5}
            stroke={theme.bridgeBorder}
            strokeWidth={0.14}
          />
          <line
            x1={bEndX - 0.55}
            y1={bStartY - 0.5}
            x2={bEndX - 0.55}
            y2={bEndY + 0.5}
            stroke={theme.bridgeBorder}
            strokeWidth={0.14}
          />

          {/* Top face rotated 180° */}
          <g transform={`rotate(180 ${fW / 2} ${fH / 2})`}>
            {isFrontBottom ? renderBackSvg() : renderFrontSvg()}
          </g>

          {/* Bottom face upright */}
          <g transform={`translate(0 ${backY})`}>
            {isFrontBottom ? renderFrontSvg() : renderBackSvg()}
          </g>
        </g>
      )}

      {/* Bridge dashed fold line & optional FOLD label */}
      {mode === 'spread' && effectiveFoldLine && (
        <g>
          <line
            x1={bStartX + 0.25}
            y1={foldY}
            x2={bEndX - 0.25}
            y2={foldY}
            stroke={theme.foldLineColor}
            strokeWidth="0.18"
            strokeDasharray="0.75 0.55"
          />
          {config.showFoldLabel && bStartX >= 3.2 && (
            <text
              x={bStartX - 1.0}
              y={foldY - 0.55}
              textAnchor="end"
              fontSize="1.35"
              fontWeight="700"
              fill="#948256"
              fontFamily="Cairo, Segoe UI, Arial, sans-serif"
            >
              FOLD
            </text>
          )}
        </g>
      )}

      {/* Engineering-style dimension lines (extension ticks + arrowheads + clear labels) */}
      {showDimensions && (() => {
        const arrow = 0.72;
        const dimColor = '#64748B';
        const witnessColor = '#CBD5E1';
        const bridgeDimColor = theme.foldLineColor;
        const qrDimColor = '#0284C7';
        const maxDrawableQr = getMaxDrawableQrSizeMm(dims, hasModel);
        const drawQrSize = Math.min(qrSize, maxDrawableQr);
        const qrXPos = (fW - drawQrSize) / 2;

        const renderDimH = (
          x1: number,
          x2: number,
          yLine: number,
          yTarget: number,
          label: string,
          color = dimColor,
          labelOffset = -0.95,
          fontSize = 1.35
        ) => {
          const span = Math.abs(x2 - x1);
          const minX = Math.min(x1, x2);
          const maxX = Math.max(x1, x2);
          const showInnerArrows = span >= 2.8;
          return (
            <g>
              {/* Witness extension lines */}
              <line x1={minX} y1={yTarget} x2={minX} y2={yLine + (yLine < yTarget ? -0.6 : 0.6)} stroke={witnessColor} strokeWidth="0.14" strokeDasharray="0.45 0.35" />
              <line x1={maxX} y1={yTarget} x2={maxX} y2={yLine + (yLine < yTarget ? -0.6 : 0.6)} stroke={witnessColor} strokeWidth="0.14" strokeDasharray="0.45 0.35" />
              {/* Main dimension line */}
              <line x1={minX} y1={yLine} x2={maxX} y2={yLine} stroke={color} strokeWidth="0.2" />
              {showInnerArrows ? (
                <>
                  <path d={`M ${minX + arrow} ${yLine - arrow * 0.48} L ${minX} ${yLine} L ${minX + arrow} ${yLine + arrow * 0.48}`} fill="none" stroke={color} strokeWidth="0.2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d={`M ${maxX - arrow} ${yLine - arrow * 0.48} L ${maxX} ${yLine} L ${maxX - arrow} ${yLine + arrow * 0.48}`} fill="none" stroke={color} strokeWidth="0.2" strokeLinecap="round" strokeLinejoin="round" />
                </>
              ) : (
                <>
                  <line x1={minX} y1={yLine - 0.55} x2={minX} y2={yLine + 0.55} stroke={color} strokeWidth="0.2" />
                  <line x1={maxX} y1={yLine - 0.55} x2={maxX} y2={yLine + 0.55} stroke={color} strokeWidth="0.2" />
                </>
              )}
              <text
                x={(minX + maxX) / 2}
                y={yLine + labelOffset}
                fill={color}
                fontSize={fontSize}
                fontWeight="700"
                dominantBaseline="middle"
              >
                {label}
              </text>
            </g>
          );
        };

        const renderDimV = (
          y1: number,
          y2: number,
          xLine: number,
          xTarget: number,
          label: string,
          color = dimColor,
          textOnLeft = true,
          fontSize = 1.32
        ) => {
          const minY = Math.min(y1, y2);
          const maxY = Math.max(y1, y2);
          const midY = (minY + maxY) / 2;
          const xText = textOnLeft ? xLine - 1.35 : xLine + 1.45;
          const rot = textOnLeft ? -90 : 90;
          return (
            <g>
              {/* Witness extension lines */}
              <line x1={xTarget} y1={minY} x2={xLine + (xLine < xTarget ? -0.6 : 0.6)} y2={minY} stroke={witnessColor} strokeWidth="0.14" strokeDasharray="0.45 0.35" />
              <line x1={xTarget} y1={maxY} x2={xLine + (xLine < xTarget ? -0.6 : 0.6)} y2={maxY} stroke={witnessColor} strokeWidth="0.14" strokeDasharray="0.45 0.35" />
              {/* Main vertical line */}
              <line x1={xLine} y1={minY} x2={xLine} y2={maxY} stroke={color} strokeWidth="0.2" />
              <path d={`M ${xLine - arrow * 0.48} ${minY + arrow} L ${xLine} ${minY} L ${xLine + arrow * 0.48} ${minY + arrow}`} fill="none" stroke={color} strokeWidth="0.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d={`M ${xLine - arrow * 0.48} ${maxY - arrow} L ${xLine} ${maxY} L ${xLine + arrow * 0.48} ${maxY - arrow}`} fill="none" stroke={color} strokeWidth="0.2" strokeLinecap="round" strokeLinejoin="round" />
              <text
                x={xText}
                y={midY}
                fill={color}
                fontSize={fontSize}
                fontWeight="700"
                dominantBaseline="middle"
                transform={`rotate(${rot} ${xText} ${midY})`}
              >
                {label}
              </text>
            </g>
          );
        };

        return (
          <g fontFamily="JetBrains Mono, ui-monospace, monospace" textAnchor="middle">
            {mode === 'spread' && (
              <>
                {/* Top overall width */}
                {renderDimH(0, fW, -2.5, 0, `${fW} mm`, dimColor, -1.05, 1.4)}

                {/* Left segmented vertical heights: top face, bridge length, bottom face */}
                {renderDimV(0, fH, -2.8, 0, `${fH} mm`, dimColor, true)}
                {renderDimV(bStartY, bEndY, -2.8, bStartX, `${dims.bridgeHeightMm} mm`, bridgeDimColor, true)}
                {renderDimV(backY, totalH, -2.8, 0, `${fH} mm`, dimColor, true)}

                {/* Bridge width measurement line below fold */}
                {renderDimH(
                  bStartX,
                  bEndX,
                  Math.min(bEndY - 2.2, foldY + 2.8),
                  bStartY + 1,
                  `${dims.bridgeWidthMm} mm`,
                  bridgeDimColor,
                  1.45,
                  1.15
                )}

                {/* Right overall total height bracket */}
                {renderDimV(0, totalH, fW + 2.8, fW, `Total ${totalH} mm`, qrDimColor, false, 1.3)}

                {/* Subtle face labels on far right */}
                <text
                  x={fW + 7.6}
                  y={fH / 2}
                  fontSize="1.08"
                  fontWeight="700"
                  fill="#94A3B8"
                  dominantBaseline="middle"
                  transform={`rotate(90 ${fW + 7.6} ${fH / 2})`}
                >
                  {isFrontBottom ? '180° BACK' : '180° FRONT'}
                </text>
                <text
                  x={fW + 7.6}
                  y={backY + fH / 2}
                  fontSize="1.08"
                  fontWeight="700"
                  fill={qrDimColor}
                  dominantBaseline="middle"
                  transform={`rotate(90 ${fW + 7.6} ${backY + fH / 2})`}
                >
                  {isFrontBottom ? 'UPRIGHT FRONT' : 'FIXED BACK'}
                </text>

                {/* Bottom QR width dimension bar aligned to the actual QR code edges */}
                {renderDimH(
                  qrXPos,
                  qrXPos + drawQrSize,
                  totalH + 2.3,
                  totalH,
                  `QR ${drawQrSize}×${drawQrSize} mm`,
                  qrDimColor,
                  1.45,
                  1.22
                )}
              </>
            )}

            {mode === 'front' && (
              <>
                {renderDimH(0, fW, -2.5, 0, `${fW} mm`, dimColor, -1.05, 1.4)}
                {renderDimV(0, fH, -2.8, 0, `${fH} mm`, dimColor, true)}
                {renderDimH(
                  qrXPos,
                  qrXPos + drawQrSize,
                  fH + 2.2,
                  fH,
                  `QR ${drawQrSize}×${drawQrSize} mm`,
                  qrDimColor,
                  1.45,
                  1.25
                )}
              </>
            )}

            {mode === 'back' && (
              <>
                {renderDimH(0, fW, -2.5, 0, `${fW} mm`, dimColor, -1.05, 1.4)}
                {renderDimV(0, fH, -2.8, 0, `${fH} mm`, dimColor, true)}
                <text x={fW / 2} y={fH + 2.6} fontSize="1.2" fontWeight="700" fill={dimColor}>
                  {fW} × {fH} mm (Fixed Back)
                </text>
              </>
            )}
          </g>
        );
      })()}
    </svg>
  );
};
