import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { NormalizedRect } from '../../shared/types';

/**
 * Exports a clean full-page PNG preview from the visible canvas,
 * downscaling large edges to <= 1600px for fast multimodal transfer.
 */
export function captureFullPagePng(canvas: HTMLCanvasElement | null): string | undefined {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return undefined;
  const maxEdge = 1600;
  const ratio = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height));
  if (ratio >= 0.99) {
    return canvas.toDataURL('image/png');
  }
  const off = document.createElement('canvas');
  off.width = Math.round(canvas.width * ratio);
  off.height = Math.round(canvas.height * ratio);
  const ctx = off.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/png');
  ctx.drawImage(canvas, 0, 0, off.width, off.height);
  return off.toDataURL('image/png');
}

/**
 * Renders the target PDF page offscreen at high DPI (2.6x) and crops the normalized region
 * so tiny math subscripts, symbols, and diagram labels stay razor-sharp for VLM inspection.
 */
export async function captureRegionPng(
  pdfDoc: PDFDocumentProxy,
  page: number,
  normRect: NormalizedRect
): Promise<string | null> {
  const pdfPage = await pdfDoc.getPage(page);
  const hiVp = pdfPage.getViewport({ scale: 2.6 });

  const fullHi = document.createElement('canvas');
  fullHi.width = Math.floor(hiVp.width);
  fullHi.height = Math.floor(hiVp.height);
  const fullCtx = fullHi.getContext('2d');
  if (!fullCtx) return null;

  await pdfPage.render({ canvasContext: fullCtx, viewport: hiVp }).promise;

  const sx = Math.max(0, Math.floor(normRect.x * fullHi.width));
  const sy = Math.max(0, Math.floor(normRect.y * fullHi.height));
  const sw = Math.max(10, Math.min(fullHi.width - sx, Math.ceil(normRect.w * fullHi.width)));
  const sh = Math.max(10, Math.min(fullHi.height - sy, Math.ceil(normRect.h * fullHi.height)));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = sw;
  cropCanvas.height = sh;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) return null;

  cropCtx.drawImage(fullHi, sx, sy, sw, sh, 0, 0, sw, sh);
  return cropCanvas.toDataURL('image/png');
}
