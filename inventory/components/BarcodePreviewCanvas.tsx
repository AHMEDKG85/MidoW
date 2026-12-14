import React, { useEffect, useRef } from 'react';
import { renderQrCodeToCanvas } from '../lib/barcode';

interface BarcodePreviewCanvasProps {
  value: string;
  height?: number;
  width?: number;
  displayValue?: boolean;
  className?: string;
}

/** Preview of the QR label code. The QR contains the unchanged legacy product code. */
export const BarcodePreviewCanvas: React.FC<BarcodePreviewCanvasProps> = ({
  value,
  height = 72,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!canvasRef.current || !value) return;
    try {
      renderQrCodeToCanvas(canvasRef.current, value, { size: Math.max(96, height * 2), margin: 4 });
    } catch {
      // Ignore invalid or empty values in the preview; printing reports real errors.
    }
  }, [value, height]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="QR code preview"
      className={`max-w-full bg-white rounded-lg border border-slate-200 dark:border-slate-700 ${className}`}
      style={{ width: height, height }}
    />
  );
};
