import React, { useMemo } from 'react';
import { EyewearTagRecord, TAG_DIMS } from '../lib/eyewearTag';
import { renderQrPayloadDataUrl } from '../lib/eyewearTagPdf';

export type EyewearTagPreviewMode = 'spread' | 'front' | 'back';

interface EyewearTagPreviewProps {
  tag: EyewearTagRecord;
  mode?: EyewearTagPreviewMode;
  showDimensions?: boolean;
  showFoldLine?: boolean;
  className?: string;
}

/**
 * Scalable SVG preview matching the exact 30×20 mm front + 25×7 mm bridge + 30×20 mm back
 * single-piece horizontal geometry and luxury MIDO OPTICS styling.
 */
export const EyewearTagPreview: React.FC<EyewearTagPreviewProps> = ({
  tag,
  mode = 'spread',
  showDimensions = true,
  showFoldLine = true,
  className = '',
}) => {
  const qrDataUrl = useMemo(() => renderQrPayloadDataUrl(tag.qrPayload, 340), [tag.qrPayload]);

  const fW = TAG_DIMS.frontWidthMm;
  const fH = TAG_DIMS.frontHeightMm;
  const bStartX = TAG_DIMS.bridgeXStartMm;
  const bEndX = TAG_DIMS.bridgeXEndMm;
  const bTopY = TAG_DIMS.bridgeYStartMm;
  const bBotY = TAG_DIMS.bridgeYEndMm;
  const totalW = TAG_DIMS.totalWidthMm;
  const foldX = TAG_DIMS.foldXMm;

  const connectedPath = [
    `M 0 0`,
    `H ${fW}`,
    `V ${bTopY}`,
    `H ${bEndX}`,
    `V 0`,
    `H ${totalW}`,
    `V ${fH}`,
    `H ${bEndX}`,
    `V ${bBotY}`,
    `H ${bStartX}`,
    `V ${fH}`,
    `H 0`,
    `Z`,
  ].join(' ');

  const innerInset = 0.55;
  const innerConnectedPath = [
    `M ${innerInset} ${innerInset}`,
    `H ${fW - innerInset}`,
    `V ${bTopY + innerInset}`,
    `H ${bEndX + innerInset}`,
    `V ${innerInset}`,
    `H ${totalW - innerInset}`,
    `V ${fH - innerInset}`,
    `H ${bEndX + innerInset}`,
    `V ${bBotY - innerInset}`,
    `H ${bStartX - innerInset}`,
    `V ${fH - innerInset}`,
    `H ${innerInset}`,
    `Z`,
  ].join(' ');

  const viewBox =
    mode === 'front'
      ? showDimensions
        ? `-2 -4.5 ${fW + 4} ${fH + 9}`
        : `0 0 ${fW} ${fH}`
      : mode === 'back'
      ? showDimensions
        ? `${bEndX - 2} -4.5 ${fW + 4} ${fH + 9}`
        : `${bEndX} 0 ${fW} ${fH}`
      : showDimensions
      ? `-3 -5.5 ${totalW + 6} ${fH + 11.5}`
      : `0 0 ${totalW} ${fH}`;

  const modelLines = useMemo(() => {
    const clean = (tag.modelName || '').trim();
    if (clean.length <= 12) return [clean];
    const parts = clean.split(/\s+/);
    if (parts.length === 1) return [clean.slice(0, 14)];
    const mid = Math.ceil(parts.length / 2);
    return [parts.slice(0, mid).join(' '), parts.slice(mid).join(' ')];
  }, [tag.modelName]);

  const cornerMarks = (ox: number, oy: number, w: number, h: number, len: number, color: string, sw: number) => (
    <g stroke={color} strokeWidth={sw} fill="none">
      <path d={`M ${ox} ${oy + len} V ${oy} H ${ox + len}`} />
      <path d={`M ${ox + w - len} ${oy} H ${ox + w} V ${oy + len}`} />
      <path d={`M ${ox + w} ${oy + h - len} V ${oy + h} H ${ox + w - len}`} />
      <path d={`M ${ox + len} ${oy + h} H ${ox} V ${oy + h - len}`} />
    </g>
  );

  return (
    <svg
      viewBox={viewBox}
      className={`w-full h-auto block select-none ${className}`}
      role="img"
      aria-label={`Eyewear tag preview for ${tag.brand} ${tag.modelName} (${tag.sku})`}
    >
      <defs>
        <filter id={`tag-shadow-${tag.variantId}`} x="-4%" y="-10%" width="108%" height="130%">
          <feDropShadow dx="0" dy="0.45" stdDeviation="0.55" floodColor="#0f172a" floodOpacity="0.16" />
        </filter>
      </defs>

      {/* Main connected horizontal tag piece */}
      <g filter={`url(#tag-shadow-${tag.variantId})`}>
        <path d={connectedPath} fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.16" />
        <path d={innerConnectedPath} fill="none" stroke="#C9A24B" strokeWidth="0.28" />
      </g>

      {/* FRONT FACE (0..30 × 0..20 mm) */}
      <g>
        {cornerMarks(1.05, 1.05, fW - 2.1, fH - 2.1, 1.8, '#E6CD8B', 0.18)}

        {qrDataUrl ? (
          <image
            href={qrDataUrl}
            x={1.2}
            y={1.45}
            width={14.4}
            height={14.4}
            style={{ imageRendering: 'pixelated' }}
          />
        ) : (
          <rect
            x={1.6}
            y={1.85}
            width={13.6}
            height={13.6}
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth={0.2}
          />
        )}

        <text
          x={8.4}
          y={17.55}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="2.0"
          fontWeight="800"
          fill="#0F172A"
          letterSpacing="0.22"
          fontFamily="Cairo, Segoe UI, Arial, sans-serif"
        >
          SCAN
        </text>

        {/* Gold vertical separator */}
        <line x1={16.0} y1={2.2} x2={16.0} y2={17.8} stroke="#E6CD8B" strokeWidth="0.2" />

        {/* Details column (x: 16.7..28.7 mm) */}
        <g fontFamily="Cairo, Segoe UI, Arial, sans-serif" textAnchor="middle">
          <text
            x={22.7}
            y={2.9}
            dominantBaseline="middle"
            fontSize="1.75"
            fontWeight="800"
            fill="#B88F32"
            lengthAdjust="spacingAndGlyphs"
            textLength={tag.brand.length > 9 ? 11.4 : undefined}
          >
            {(tag.brand || 'MIDO').toUpperCase()}
          </text>

          {modelLines.length >= 2 ? (
            <>
              <text
                x={22.7}
                y={5.15}
                dominantBaseline="middle"
                fontSize="1.45"
                fontWeight="800"
                fill="#0F172A"
              >
                {modelLines[0]}
              </text>
              <text
                x={22.7}
                y={7.05}
                dominantBaseline="middle"
                fontSize="1.45"
                fontWeight="800"
                fill="#0F172A"
              >
                {modelLines[1]}
              </text>
            </>
          ) : (
            <text
              x={22.7}
              y={6.1}
              dominantBaseline="middle"
              fontSize="1.75"
              fontWeight="800"
              fill="#0F172A"
            >
              {modelLines[0]}
            </text>
          )}

          <text
            x={22.7}
            y={9.85}
            dominantBaseline="middle"
            fontSize="1.5"
            fontWeight="700"
            fill="#334155"
          >
            {tag.colorName}
          </text>

          <rect x={16.7} y={11.8} width={12.0} height={3.6} fill="#FBF6EA" />
          <line x1={16.7} y1={11.8} x2={28.7} y2={11.8} stroke="#E6CD8B" strokeWidth="0.18" />
          <line x1={16.7} y1={15.4} x2={28.7} y2={15.4} stroke="#E6CD8B" strokeWidth="0.18" />
          <text
            x={22.7}
            y={13.65}
            dominantBaseline="middle"
            fontSize="1.95"
            fontWeight="900"
            fill="#0F172A"
          >
            {tag.priceFormatted}
          </text>

          <text
            x={22.7}
            y={17.35}
            dominantBaseline="middle"
            fontSize="1.35"
            fontWeight="700"
            fill="#475569"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {tag.sku}
          </text>
        </g>
      </g>

      {/* CONNECTING BRIDGE FOLD LINE */}
      {showFoldLine && (
        <g>
          <line
            x1={foldX}
            y1={bTopY + 0.35}
            x2={foldX}
            y2={bBotY - 0.35}
            stroke="#B88F32"
            strokeWidth="0.24"
            strokeDasharray="0.9 0.6"
          />
          {showDimensions && (
            <>
              <path d={`M ${foldX - 0.6} ${bTopY - 1.1} L ${foldX} ${bTopY - 0.35} L ${foldX + 0.6} ${bTopY - 1.1}`} fill="none" stroke="#B88F32" strokeWidth="0.2" />
              <path d={`M ${foldX - 0.6} ${bBotY + 1.1} L ${foldX} ${bBotY + 0.35} L ${foldX + 0.6} ${bBotY + 1.1}`} fill="none" stroke="#B88F32" strokeWidth="0.2" />
            </>
          )}
        </g>
      )}

      {/* BACK FACE (55..85 × 0..20 mm) — UNIFORM FIXED DESIGN */}
      <g>
        <rect
          x={bEndX + 1.35}
          y={1.35}
          width={fW - 2.7}
          height={fH - 2.7}
          fill="none"
          stroke="#E6CD8B"
          strokeWidth="0.18"
        />
        {cornerMarks(bEndX + 1.85, 1.85, fW - 3.7, fH - 3.7, 1.8, '#C9A24B', 0.22)}

        {/* Light-blue (لبني) eyeglasses icon */}
        <g transform={`translate(${bEndX + 15}, 6.85)`} strokeLinecap="round" strokeLinejoin="round">
          <rect
            x={-7.3}
            y={-2.05}
            width={6.2}
            height={4.1}
            rx={1.5}
            fill="rgba(56, 189, 248, 0.22)"
            stroke="#38BDF8"
            strokeWidth="0.56"
          />
          <rect
            x={1.1}
            y={-2.05}
            width={6.2}
            height={4.1}
            rx={1.5}
            fill="rgba(56, 189, 248, 0.22)"
            stroke="#38BDF8"
            strokeWidth="0.56"
          />
          <path d="M -1.15 -0.85 Q 0 -1.9 1.15 -0.85" fill="none" stroke="#0EA5E9" strokeWidth="0.5" />
          <line x1={-7.3} y1={-1.05} x2={-9.05} y2={-1.5} stroke="#0EA5E9" strokeWidth="0.48" />
          <line x1={7.3} y1={-1.05} x2={9.05} y2={-1.5} stroke="#0EA5E9" strokeWidth="0.48" />
          <line x1={-6.0} y1={0.45} x2={-5.0} y2={-0.95} stroke="#FFFFFF" strokeWidth="0.26" opacity="0.9" />
          <line x1={2.4} y1={0.45} x2={3.4} y2={-0.95} stroke="#FFFFFF" strokeWidth="0.26" opacity="0.9" />
        </g>

        <text
          x={bEndX + 15}
          y={12.65}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="2.75"
          fontWeight="700"
          fill="#B88F32"
          fontFamily='Georgia, "Times New Roman", serif'
          letterSpacing="0.18"
        >
          MIDO OPTICS
        </text>
        <line x1={bEndX + 6.5} y1={14.35} x2={bEndX + 23.5} y2={14.35} stroke="#E6CD8B" strokeWidth="0.16" />
        <text
          x={bEndX + 15}
          y={15.95}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="1.15"
          fontWeight="700"
          fill="#8B6B22"
          letterSpacing="0.34"
          fontFamily="Cairo, Segoe UI, Arial, sans-serif"
        >
          SEE THE DIFFERENCE
        </text>
      </g>

      {/* Dimension callouts */}
      {showDimensions && (
        <g fontFamily="JetBrains Mono, ui-monospace, monospace" fontSize="1.55" fill="#64748B" textAnchor="middle">
          {mode !== 'back' && (
            <>
              <line x1={0} y1={-1.6} x2={fW} y2={-1.6} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={0} y1={-2.3} x2={0} y2={-0.9} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={fW} y1={-2.3} x2={fW} y2={-0.9} stroke="#94A3B8" strokeWidth="0.16" />
              <text x={fW / 2} y={-2.45}>30 × 20 mm</text>
            </>
          )}
          {mode === 'spread' && (
            <>
              <line x1={bStartX} y1={-1.6} x2={bEndX} y2={-1.6} stroke="#B88F32" strokeWidth="0.16" />
              <text x={foldX} y={-2.45} fill="#B88F32">25 × 7 mm (FOLD)</text>
              <line x1={0} y1={fH + 2.1} x2={totalW} y2={fH + 2.1} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={0} y1={fH + 1.3} x2={0} y2={fH + 2.8} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={totalW} y1={fH + 1.3} x2={totalW} y2={fH + 2.8} stroke="#94A3B8" strokeWidth="0.16" />
              <text x={totalW / 2} y={fH + 4.05}>Total 85 × 20 mm · Fold @ 42.5 mm</text>
            </>
          )}
          {mode !== 'front' && (
            <>
              <line x1={bEndX} y1={-1.6} x2={totalW} y2={-1.6} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={bEndX} y1={-2.3} x2={bEndX} y2={-0.9} stroke="#94A3B8" strokeWidth="0.16" />
              <line x1={totalW} y1={-2.3} x2={totalW} y2={-0.9} stroke="#94A3B8" strokeWidth="0.16" />
              <text x={bEndX + fW / 2} y={-2.45}>30 × 20 mm</text>
            </>
          )}
        </g>
      )}
    </svg>
  );
};
