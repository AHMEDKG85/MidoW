import React, { useMemo } from 'react';
import {
  DEFAULT_TAG_CONFIG,
  deriveTagDimensions,
  EyewearTagConfig,
  EyewearTagRecord,
  getEyewearTagTheme,
  getMaxDrawableQrSizeMm,
  normalizeEyewearTagConfig,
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
        ? `-6 -4.5 ${fW + 12} ${fH + 9.5}`
        : `0 0 ${fW} ${fH}`
      : mode === 'back'
      ? showDimensions
        ? `-6 -4.5 ${fW + 12} ${fH + 9}`
        : `0 0 ${fW} ${fH}`
      : showDimensions
      ? `-10.5 -4.5 ${fW + 21} ${totalH + 9.5}`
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
    const qrY = Math.max(isOversizedQr ? 0.95 : 1.2, Math.min(2.0, (fH - drawQrSize) * 0.095));
    const bracketPad = qrX < 1.1 ? Math.max(0.12, Math.min(0.28, qrX - 0.72)) : 0.35;
    const infoStartY = qrY + drawQrSize + (isOversizedQr ? 0.65 : 0.85);
    const infoEndY = fH - (isOversizedQr ? 0.9 : 1.15);
    const infoSpan = Math.max(6.5, infoEndY - infoStartY);
    const brandY = infoStartY + infoSpan * (hasModel ? 0.11 : 0.11);
    const modelY = infoStartY + infoSpan * 0.28;
    const colorY = infoStartY + infoSpan * (hasModel ? 0.44 : 0.32);
    const priceY = infoStartY + infoSpan * (hasModel ? 0.65 : 0.58);
    const codeY = infoStartY + infoSpan * (showSubSku ? 0.83 : 0.86);
    const subSkuY = infoStartY + infoSpan * 0.97;
    const priceBoxH = Math.max(2.3, Math.min(isOversizedQr ? 3.2 : 4.0, infoSpan * 0.24));
    const priceBoxW = fW - 3.2;

    return (
      <g>
        <rect
          x={0.35}
          y={0.35}
          width={fW - 0.7}
          height={fH - 0.7}
          rx={0.55}
          fill={theme.frontBg}
        />
        <rect
          x={0.55}
          y={0.55}
          width={fW - 1.1}
          height={fH - 1.1}
          rx={0.45}
          fill="none"
          stroke={theme.frontBorderOuter}
          strokeWidth={0.22}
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

        {cornerMarks(
          qrX - bracketPad,
          qrY - bracketPad,
          drawQrSize + bracketPad * 2,
          drawQrSize + bracketPad * 2,
          1.25 * s,
          theme.qrCornerColor,
          0.18
        )}

        <rect
          x={0.55}
          y={0.55}
          width={fW - 1.1}
          height={fH - 1.1}
          rx={0.45}
          fill="none"
          stroke={theme.frontBorderOuter}
          strokeWidth={0.22}
        />

        <line
          x1={2.1}
          y1={infoStartY - 0.35}
          x2={fW - 2.1}
          y2={infoStartY - 0.35}
          stroke={theme.frontBorderInner}
          strokeWidth={0.15}
        />

        <g fontFamily="Cairo, Segoe UI, Arial, sans-serif" textAnchor="middle">
          <text
            x={fW / 2}
            y={brandY}
            dominantBaseline="middle"
            fontSize={Math.min(2.3, 1.9 * s)}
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
              fill={theme.modelColor}
            >
              {tag.modelName}
            </text>
          )}

          <text
            x={fW / 2}
            y={colorY}
            dominantBaseline="middle"
            fontSize={Math.min(2.0, 1.65 * s)}
            fontWeight="700"
            fill={theme.colorTextColor}
            lengthAdjust="spacingAndGlyphs"
            textLength={tag.colorName.length > 13 ? fW - 3.6 : undefined}
          >
            {tag.colorName}
          </text>

          {theme.priceStyle === 'pill' ? (
            <rect
              x={(fW - priceBoxW) / 2}
              y={priceY - priceBoxH / 2}
              width={priceBoxW}
              height={priceBoxH}
              rx={0.85}
              fill={theme.priceBg}
              stroke={theme.priceBorder !== theme.priceBg ? theme.priceBorder : undefined}
              strokeWidth={theme.priceBorder !== theme.priceBg ? 0.14 : 0}
            />
          ) : (
            <>
              <rect
                x={(fW - priceBoxW) / 2}
                y={priceY - priceBoxH / 2}
                width={priceBoxW}
                height={priceBoxH}
                fill={theme.priceBg}
              />
              <line
                x1={(fW - priceBoxW) / 2}
                y1={priceY - priceBoxH / 2}
                x2={(fW + priceBoxW) / 2}
                y2={priceY - priceBoxH / 2}
                stroke={theme.priceBorder}
                strokeWidth={0.16}
              />
              <line
                x1={(fW - priceBoxW) / 2}
                y1={priceY + priceBoxH / 2}
                x2={(fW + priceBoxW) / 2}
                y2={priceY + priceBoxH / 2}
                stroke={theme.priceBorder}
                strokeWidth={0.16}
              />
            </>
          )}

          <text
            x={fW / 2}
            y={priceY + 0.05}
            dominantBaseline="middle"
            fontSize={Math.min(2.45, priceBoxH * 0.68)}
            fontWeight="900"
            fill={theme.priceTextColor}
          >
            {tag.priceFormatted}
          </text>

          <text
            x={fW / 2}
            y={codeY}
            dominantBaseline="middle"
            fontSize={Math.min(1.65, 1.42 * s)}
            fontWeight="700"
            fill={theme.codeColor}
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
              fill="#94A3B8"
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
        transform={`translate(${fW / 2}, ${fH * 0.275}) scale(${s})`}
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
        y={fH * 0.495}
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
        y={fH * 0.615}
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
        y1={fH * 0.70}
        x2={fW * 0.79}
        y2={fH * 0.70}
        stroke={theme.backDividerColor}
        strokeWidth={0.16}
      />

      <text
        x={fW / 2}
        y={fH * 0.775}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={1.08 * s}
        fontWeight="700"
        fill={theme.taglineColor}
        letterSpacing="0.2"
        fontFamily="Cairo, Segoe UI, Arial, sans-serif"
      >
        SEE THE DIFFERENCE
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

      {/* Dimension callouts */}
      {showDimensions && (
        <g fontFamily="JetBrains Mono, ui-monospace, monospace" fontSize="1.45" fill="#64748B" textAnchor="middle">
          {mode === 'spread' && (
            <>
              <line x1={0} y1={-1.5} x2={fW} y2={-1.5} stroke="#94A3B8" strokeWidth="0.15" />
              <text x={fW / 2} y={-2.3}>{fW} mm</text>

              <text x={-4.9} y={fH / 2} transform={`rotate(-90 -4.9 ${fH / 2})`}>{fH} mm</text>
              <text x={-4.9} y={foldY} fill={theme.foldLineColor} transform={`rotate(-90 -4.9 ${foldY})`}>
                {dims.bridgeWidthMm}×{dims.bridgeHeightMm}
              </text>
              <text x={-4.9} y={backY + fH / 2} transform={`rotate(-90 -4.9 ${backY + fH / 2})`}>{fH} mm</text>

              <text
                x={fW + 4.9}
                y={fH / 2}
                fontSize="1.15"
                fill="#64748B"
                transform={`rotate(90 ${fW + 4.9} ${fH / 2})`}
              >
                {isFrontBottom ? '180° BACK' : '180° FRONT'}
              </text>
              <text
                x={fW + 4.9}
                y={backY + fH / 2}
                fontSize="1.15"
                fill="#0EA5E9"
                transform={`rotate(90 ${fW + 4.9} ${backY + fH / 2})`}
              >
                {isFrontBottom ? 'UPRIGHT FRONT' : 'FIXED BACK'}
              </text>

              <text x={fW / 2} y={totalH + 2.8} fontSize="1.3">
                {fW}×{totalH} mm · QR {qrSize}×{qrSize}
              </text>
            </>
          )}
          {mode === 'front' && (
            <>
              <line x1={0} y1={-1.5} x2={fW} y2={-1.5} stroke="#94A3B8" strokeWidth="0.15" />
              <text x={fW / 2} y={-2.2}>{fW} × {fH} mm</text>
              <text x={fW / 2} y={fH + 2.7} fill="#0EA5E9" fontSize="1.3">
                QR {qrSize}×{qrSize} mm
              </text>
            </>
          )}
          {mode === 'back' && (
            <>
              <line x1={0} y1={-1.5} x2={fW} y2={-1.5} stroke="#94A3B8" strokeWidth="0.15" />
              <text x={fW / 2} y={-2.2}>{fW} × {fH} mm (Fixed)</text>
            </>
          )}
        </g>
      )}
    </svg>
  );
};
