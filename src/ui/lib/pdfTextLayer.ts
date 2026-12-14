import * as pdfjsLib from 'pdfjs-dist';
import type { PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { NormalizedRect } from '../../shared/types';

export interface MountedTextLayerHandle {
  cancel: () => void;
}

export interface ExtractedSelection {
  text: string;
  rects: NormalizedRect[];
  anchorRect: DOMRect;
}

/**
 * Mounts pdfjs-dist v4 TextLayer following its exact CSS contract:
 * - sets --scale-factor & rounding variables
 * - delegates dimensions and data-main-rotation strictly to pdfjs TextLayer
 * - appends official .endOfContent anti-jump sentinel for smooth multi-line selection
 */
export async function mountPdfTextLayer(
  pdfPage: PDFPageProxy,
  viewport: PageViewport,
  container: HTMLDivElement,
  isCancelled: () => boolean
): Promise<MountedTextLayerHandle> {
  container.innerHTML = '';
  container.classList.remove('selecting');
  container.removeAttribute('data-main-rotation');
  container.style.removeProperty('width');
  container.style.removeProperty('height');
  container.style.setProperty('--scale-factor', String(viewport.scale));
  container.style.setProperty('--scale-round-x', '1px');
  container.style.setProperty('--scale-round-y', '1px');

  const textContent = await pdfPage.getTextContent();
  if (isCancelled()) {
    return { cancel: () => {} };
  }

  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: textContent,
    container,
    viewport,
  });

  await textLayer.render();
  if (isCancelled()) {
    return { cancel: () => {} };
  }

  // Official PDF.js sentinel div that prevents selection jumping across whitespace gaps
  const endOfContent = document.createElement('div');
  endOfContent.className = 'endOfContent';
  container.appendChild(endOfContent);

  return {
    cancel: () => {
      try {
        textLayer.cancel();
      } catch {
        // ignore cancel after completion
      }
    },
  };
}

/**
 * Merges fragmented per-glyph / per-word client rects on the same visual line.
 */
export function mergeMicroRects(rects: NormalizedRect[]): NormalizedRect[] {
  if (rects.length <= 1) return rects;
  const sorted = [...rects].sort((a, b) => a.y - b.y || a.x - b.x);
  const merged: NormalizedRect[] = [];

  for (const r of sorted) {
    if (r.w <= 0.001 || r.h <= 0.001) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - r.y) < Math.max(prev.h, r.h) * 0.45 &&
      Math.abs(prev.h - r.h) < Math.max(prev.h, r.h) * 0.5 &&
      r.x <= prev.x + prev.w + 0.015
    ) {
      const right = Math.max(prev.x + prev.w, r.x + r.w);
      const bottom = Math.max(prev.y + prev.h, r.y + r.h);
      prev.y = Math.min(prev.y, r.y);
      prev.w = right - prev.x;
      prev.h = bottom - prev.y;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

/**
 * Extracts normalized selection text & visual bounding boxes relative to stageEl.
 * Filters out degenerate zero-area rects and handles selections released outside stage bounds.
 */
export function extractStageSelection(
  stageEl: HTMLElement,
  textLayerEl: HTMLElement
): ExtractedSelection | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;

  const range = sel.getRangeAt(0);
  const insideTextLayer =
    textLayerEl.contains(range.commonAncestorContainer) ||
    textLayerEl.contains(range.startContainer) ||
    textLayerEl.contains(range.endContainer);

  if (!insideTextLayer) return null;

  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const stageRect = stageEl.getBoundingClientRect();
  if (stageRect.width < 10 || stageRect.height < 10) return null;

  const clientRects = Array.from(range.getClientRects()).filter(
    (r) =>
      r.width > 1.5 &&
      r.height > 1.5 &&
      r.right > stageRect.left &&
      r.left < stageRect.right &&
      r.bottom > stageRect.top &&
      r.top < stageRect.bottom
  );

  if (clientRects.length === 0) return null;

  const rawNorm: NormalizedRect[] = clientRects.map((r) => {
    const left = Math.max(stageRect.left, r.left);
    const top = Math.max(stageRect.top, r.top);
    const right = Math.min(stageRect.right, r.right);
    const bottom = Math.min(stageRect.bottom, r.bottom);
    return {
      x: (left - stageRect.left) / stageRect.width,
      y: (top - stageRect.top) / stageRect.height,
      w: Math.max(0, (right - left) / stageRect.width),
      h: Math.max(0, (bottom - top) / stageRect.height),
    };
  });

  const rects = mergeMicroRects(rawNorm);
  const anchorRect = range.getBoundingClientRect();

  return { text, rects, anchorRect };
}

function rectOverlapRatio(
  r: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  box: { x0: number; y0: number; x1: number; y1: number }
): number {
  const area = r.width * r.height;
  if (area <= 0) return 0;
  const ix = Math.max(0, Math.min(r.right, box.x1) - Math.max(r.left, box.x0));
  const iy = Math.max(0, Math.min(r.bottom, box.y1) - Math.max(r.top, box.y0));
  return (ix * iy) / area;
}

function isRectInsideRegion(
  r: DOMRect,
  box: { x0: number; y0: number; x1: number; y1: number }
): boolean {
  if (r.width <= 0.5 || r.height <= 0.5) return false;
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  if (cx >= box.x0 - 1 && cx <= box.x1 + 1 && cy >= box.y0 - 1 && cy <= box.y1 + 1) {
    return true;
  }
  return rectOverlapRatio(r, box) >= 0.5;
}

/**
 * Extracts ONLY the PDF text characters geometrically falling inside a snipped NormalizedRect.
 * Uses character-level range geometry when a span partially intersects the box so snipping
 * a single word inside a multi-word PDF span never drags in neighboring words.
 */
export function extractTextInRegion(
  stageEl: HTMLElement,
  textLayerEl: HTMLElement,
  normRect: NormalizedRect
): string {
  const stageRect = stageEl.getBoundingClientRect();
  if (stageRect.width < 10 || stageRect.height < 10) return '';

  const box = {
    x0: stageRect.left + normRect.x * stageRect.width,
    y0: stageRect.top + normRect.y * stageRect.height,
    x1: stageRect.left + (normRect.x + normRect.w) * stageRect.width,
    y1: stageRect.top + (normRect.y + normRect.h) * stageRect.height,
  };

  interface Fragment {
    text: string;
    x: number;
    y: number;
    h: number;
  }

  const fragments: Fragment[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(textLayerEl, NodeFilter.SHOW_TEXT);

  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parentEl = node.parentElement;
    if (!parentEl || parentEl.classList.contains('endOfContent')) continue;
    const raw = node.nodeValue || '';
    if (!raw.trim()) continue;

    // Fast coarse reject using parent span bounding box
    const spanRect = parentEl.getBoundingClientRect();
    if (
      spanRect.width <= 0.5 ||
      spanRect.height <= 0.5 ||
      spanRect.right < box.x0 ||
      spanRect.left > box.x1 ||
      spanRect.bottom < box.y0 ||
      spanRect.top > box.y1
    ) {
      continue;
    }

    // Fast accept if the entire span sits cleanly inside the snipped box
    if (
      spanRect.left >= box.x0 - 1 &&
      spanRect.right <= box.x1 + 1 &&
      spanRect.top >= box.y0 - 1 &&
      spanRect.bottom <= box.y1 + 1
    ) {
      fragments.push({
        text: raw,
        x: spanRect.left,
        y: spanRect.top,
        h: spanRect.height,
      });
      continue;
    }

    // Partial intersection: measure individual character rects and group contiguous hits
    let runStart = -1;
    let runLeft = 0;
    let runTop = 0;
    let runHeight = spanRect.height;

    const flushRun = (endIdx: number) => {
      if (runStart < 0) return;
      const slice = raw.slice(runStart, endIdx);
      if (slice.trim()) {
        fragments.push({ text: slice, x: runLeft, y: runTop, h: runHeight });
      }
      runStart = -1;
    };

    for (let i = 0; i < raw.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const cr = range.getBoundingClientRect();
      const hit = isRectInsideRegion(cr, box);
      if (hit) {
        if (runStart < 0) {
          runStart = i;
          runLeft = cr.left;
          runTop = cr.top;
          runHeight = cr.height || spanRect.height;
        }
      } else {
        flushRun(i);
      }
    }
    flushRun(raw.length);
  }

  if (fragments.length === 0) return '';

  // Sort in visual reading order (top-to-bottom lines, left-to-right within a line)
  fragments.sort((a, b) => {
    const lineTol = Math.max(5, Math.min(a.h, b.h) * 0.55);
    if (Math.abs(a.y - b.y) <= lineTol) {
      return a.x - b.x;
    }
    return a.y - b.y;
  });

  const lines: string[] = [];
  let curLine = fragments[0].text;
  let curY = fragments[0].y;
  let curH = fragments[0].h;

  for (let i = 1; i < fragments.length; i++) {
    const f = fragments[i];
    const lineTol = Math.max(5, Math.min(curH, f.h) * 0.55);
    if (Math.abs(f.y - curY) <= lineTol) {
      const needsSpace =
        curLine.length > 0 &&
        !/\s$/.test(curLine) &&
        !/^\s/.test(f.text) &&
        /[A-Za-z0-9]$/.test(curLine) &&
        /^[A-Za-z0-9]/.test(f.text);
      curLine += (needsSpace ? ' ' : '') + f.text;
    } else {
      lines.push(curLine.replace(/\s+/g, ' ').trim());
      curLine = f.text;
      curY = f.y;
      curH = f.h;
    }
  }
  lines.push(curLine.replace(/\s+/g, ' ').trim());

  return lines.filter(Boolean).join('\n').trim();
}
