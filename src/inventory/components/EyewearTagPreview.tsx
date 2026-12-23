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
    const inkBlack = '#111827';
    const frameInset = isEdgeToEdgeQr ? 0.16 : 0.5;
    const frameStroke = isEdgeToEdgeQr ? 0.18 : 0.28;
    const frameRadius = isEdgeToEdgeQr ? 0.35 : 0.55;
    const qrY = isEdgeToEdgeQr
      ? Math.max(0.32, Math.min(0.65, (fH - drawQrSize) * 0.045))
      : Math.max(isOversizedQr ? 0.95 : 1.25, Math.min(2.05, (fH - drawQrSize) * 0.095));
    const bracketPad = 0.32;
    const dividerY = qrY + drawQrSize + (isEdgeToEdgeQr ? 0.3 : 0.68);
    const infoStartY = dividerY + (isEdgeToEdgeQr ? 0.3 : 0.35);
    const infoEndY = fH - (isOversizedQr ? 0.78 : 1.08);
    const infoSpan = Math.max(6.5, infoEndY - infoStartY);
    const brandY = infoStartY + infoSpan * (hasModel ? 0.11 : 0.122);
    const modelY = infoStartY + infoSpan * 0.275;
    const colorY = infoStartY + infoSpan * (hasModel ? 0.43 : 0.308);
    const priceY = infoStartY + infoSpan * (hasModel ? 0.65 : 0.568);
    const codeY = infoStartY + infoSpan * (showSubSku ? 0.825 : 0.855);
    const subSkuY = infoStartY + infoSpan * 0.948;
    const priceBoxH = Math.max(2.6, Math.min(isOversizedQr ? 3.35 : 4.15, infoSpan * 0.275));
    const priceBoxW = Math.max(1, fW - 4);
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
        gradTop: '#FFFDF5',
        gradBottom: '#F5E3B3',
        outerStroke: '#B88F32',
        innerStroke: '#DFC075',
        accent: '#C9A24B',
        amountColor: '#0F172A',
        currencyColor: '#8B651E',
        radiusMm: 0.72,
        ornament: 'diamond',
      },
      modern_navy: {
        gradTop: '#1A3152',
        gradBottom: '#0D1A2D',
        outerStroke: '#0F1E33',
        innerStroke: '#D4AF5A',
        accent: '#E5C36D',
        amountColor: '#FFFFFF',
        currencyColor: '#E5C36D',
        radiusMm: priceBoxH * 0.48,
        ornament: 'dot',
      },
      minimal_black: {
        gradTop: '#242C3A',
        gradBottom: '#0B0F17',
        outerStroke: '#111827',
        innerStroke: '#E2C275',
        accent: '#E2C275',
        amountColor: '#FFFFFF',
        currencyColor: '#F3DC9B',
        radiusMm: priceBoxH * 0.48,
        ornament: 'diamond',
      },
      sky_pearl: {
        gradTop: '#F0F9FF',
        gradBottom: '#BAE6FD',
        outerStroke: '#0284C7',
        innerStroke: '#FFFFFF',
        accent: '#0284C7',
        amountColor: '#0C4A6E',
        currencyColor: '#0369A1',
        radiusMm: priceBoxH * 0.46,
        ornament: 'dot',
      },
      ivory_editorial: {
        gradTop: '#FFFDF8',
        gradBottom: '#EFE0BA',
        outerStroke: '#A67C2E',
        innerStroke: '#D6B772',
        accent: '#A67C2E',
        amountColor: '#3B2809',
        currencyColor: '#8B651E',
        radiusMm: 0.45,
        ornament: 'diamond',
      },
    };
    const b = badgeMap[theme.id];
    const px = (fW - priceBoxW) / 2;
    const py = priceY - priceBoxH / 2;

    return (
      <g>
        <rect
          x={0.16}
          y={0.16}
          width={fW - 0.32}
          height={fH - 0.32}
          rx={0.55}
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
            strokeWidth={0.2}
          />
        )}

        {!isEdgeToEdgeQr &&
          cornerMarks(
            qrX - bracketPad,
            qrY - bracketPad,
            drawQrSize + bracketPad * 2,
            drawQrSize + bracketPad * 2,
            1.25 * s,
            inkBlack,
            0.2
          )}

        {/* Full-width crisp black divider splitting QR box (top) and Info box (bottom) */}
        <line
          x1={frameInset}
          y1={dividerY}
          x2={fW - frameInset}
          y2={dividerY}
          stroke={inkBlack}
          strokeWidth={isEdgeToEdgeQr ? 0.18 : 0.24}
        />

        {/* Crisp outer black frame enclosing BOTH QR and info boxes */}
        <rect
          x={frameInset}
          y={frameInset}
          width={fW - frameInset * 2}
          height={fH - frameInset * 2}
          rx={frameRadius}
          fill="none"
          stroke={inkBlack}
          strokeWidth={frameStroke}
        />

        <g fontFamily="Cairo, Segoe UI, Arial, sans-serif" textAnchor="middle">
          <text
            x={fW / 2}
            y={brandY}
            dominantBaseline="middle"
            fontSize={Math.min(2.25, 1.9 * s)}
            fontWeight="800"
            fill={theme.brandColor}
            lengthAdjust="spacingAndGlyphs"
            textLength={brandText.length > 10 ? fW - 3.6 : undefined}
          >
            {brandText}
          </text>

          {hasModel && (
            <text
              x={fW / 2}
              y={modelY}
              dominantBaseline="middle"
              fontSize={Math.min(1.65, 1.35 * s)}
              fontWeight="700"
              fill={inkBlack}
            >
              {tag.modelName}
            </text>
          )}

          <text
            x={fW / 2}
            y={colorY}
            dominantBaseline="middle"
            fontSize={Math.min(1.95, 1.65 * s)}
            fontWeight="700"
            fill={inkBlack}
            lengthAdjust="spacingAndGlyphs"
            textLength={tag.colorName.length > 13 ? fW - 3.6 : undefined}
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
            strokeWidth={0.2}
          />
          <rect
            x={px + 0.32}
            y={py + 0.32}
            width={priceBoxW - 0.64}
            height={priceBoxH - 0.64}
            rx={Math.max(0.2, b.radiusMm - 0.24)}
            fill="none"
            stroke={b.innerStroke}
            strokeWidth={0.11}
          />
          {[px + 1.3, px + priceBoxW - 1.3].map((ox) =>
            b.ornament === 'diamond' ? (
              <polygon
                key={ox}
                points={`${ox},${priceY - 0.28} ${ox + 0.28},${priceY} ${ox},${priceY + 0.28} ${ox - 0.28},${priceY}`}
                fill={b.accent}
              />
            ) : (
              <circle key={ox} cx={ox} cy={priceY} r={0.24} fill={b.accent} />
            )
          )}

          <text
            x={fW / 2}
            y={priceY + 0.08}
            dominantBaseline="middle"
            fontWeight="900"
          >
            <tspan fontSize={Math.min(2.55, priceBoxH * 0.65)} fill={b.amountColor}>
              {priceAmount}
            </tspan>
            {priceCurrency && (
              <tspan
                dx="0.4"
                dy="0.18"
                fontSize={Math.min(1.58, priceBoxH * 0.4)}
                fontWeight="800"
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
            fontSize={Math.min(1.65, 1.42 * s)}
            fontWeight="700"
            fill={inkBlack}
            fontFamily="JetBrains Mono, ui-monospace, monospace"
            lengthAdjust="spacingAndGlyphs"
            textLength={codeText.length > 13 ? fW - 3.6 : undefined}
          >
            {codeText}
          </text>

          {showSubSku && (
            <text
              x={fW / 2}
              y={subSkuY}
              dominantBaseline="middle"
              fontSize={Math.min(1.15, 0.98 * s)}
              fontWeight="600"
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

  // Render fixed Back Face in local box (0..fW × 0..fH)
  const renderBackSvg = () => (
    <g>
      <rect
        x={0.35}
        y={0.35}
        width={fW - 0.7}
        height={fH - 0.7}
        rx={0.6}
        fill={theme.backBg}
      />
      <rect
        x={0.55}
        y={0.55}
        width={fW - 1.1}
        height={fH - 1.1}
        rx={0.5}
        fill="none"
        stroke={theme.backBorderOuter}
        strokeWidth={0.28}
      />
      <rect
        x={1.15}
        y={1.15}
        width={fW - 2.3}
        height={fH - 2.3}
        rx={0.35}
        fill="none"
        stroke={theme.backBorderInner}
        strokeWidth={0.16}
      />

      {theme.backCornerStyle === 'dots'
        ? cornerDots(1.15, 1.15, fW - 2.3, fH - 2.3, 0.3, theme.backCornerAccent)
        : cornerMarks(1.6, 1.6, fW - 3.2, fH - 3.2, 1.55 * s, theme.backCornerAccent, 0.22)}

      {/* Light-blue eyeglasses icon scaled to face width */}
      <g
        transform={`translate(${fW / 2}, ${fH * 0.26}) scale(${s})`}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect
          x={-6.2}
          y={-1.82}
          width={5.3}
          height={3.65}
          rx={1.35}
          fill={theme.glassesFill}
          stroke={theme.glassesStroke}
          strokeWidth={0.52}
        />
        <rect
          x={0.9}
          y={-1.82}
          width={5.3}
          height={3.65}
          rx={1.35}
          fill={theme.glassesFill}
          stroke={theme.glassesStroke}
          strokeWidth={0.52}
        />
        <path
          d="M -0.95 -0.75 Q 0 -1.75 0.95 -0.75"
          fill="none"
          stroke={theme.glassesBridge}
          strokeWidth={0.46}
        />
        <line x1={-6.2} y1={-0.95} x2={-7.55} y2={-1.35} stroke={theme.glassesBridge} strokeWidth={0.44} />
        <line x1={6.2} y1={-0.95} x2={7.55} y2={-1.35} stroke={theme.glassesBridge} strokeWidth={0.44} />
        <line x1={-5.2} y1={0.4} x2={-4.3} y2={-0.85} stroke="#FFFFFF" strokeWidth={0.24} opacity="0.88" />
        <line x1={1.9} y1={0.4} x2={2.8} y2={-0.85} stroke="#FFFFFF" strokeWidth={0.24} opacity="0.88" />
      </g>

      <text
        x={fW / 2}
        y={fH * 0.475}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={3.45 * s}
        fontWeight="700"
        fill={theme.wordmarkColor}
        fontFamily='Georgia, "Times New Roman", serif'
        letterSpacing="0.18"
      >
        MIDO
      </text>
      <text
        x={fW / 2}
        y={fH * 0.595}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={2.75 * s}
        fontWeight="700"
        fill={theme.wordmarkColor}
        fontFamily='Georgia, "Times New Roman", serif'
        letterSpacing="0.15"
      >
        OPTICS
      </text>

      <line
        x1={fW * 0.21}
        y1={fH * 0.685}
        x2={fW * 0.79}
        y2={fH * 0.685}
        stroke={theme.backDividerColor}
        strokeWidth={0.16}
      />

      <text
        x={fW / 2}
        y={fH * 0.758}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={1.04 * s}
        fontWeight="700"
        fill={theme.taglineColor}
        fontFamily="Cairo, Segoe UI, Arial, sans-serif"
      >
        {EYEWEAR_TAG_TAGLINE_LINES[0]}
      </text>
      <text
        x={fW / 2}
        y={fH * 0.822}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={1.04 * s}
        fontWeight="700"
        fill={theme.taglineColor}
        fontFamily="Cairo, Segoe UI, Arial, sans-serif"
      >
        {EYEWEAR_TAG_TAGLINE_LINES[1]}
      </text>
    </g>
  );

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
            strokeWidth={0.22}
          />
          <line
            x1={bEndX - 0.55}
            y1={bStartY - 0.5}
            x2={bEndX - 0.55}
            y2={bEndY + 0.5}
            stroke={theme.bridgeBorder}
            strokeWidth={0.22}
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
            strokeWidth="0.24"
            strokeDasharray="0.85 0.6"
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
