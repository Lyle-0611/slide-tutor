import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { GlossaryEntry, HighlightColor, NormalizedRect, SlideHighlight } from '../../shared/types';
import { captureFullPagePng, captureRegionPng } from '../lib/pdfSnip';
import {
  extractStageSelection,
  extractTextInRegion,
  mountPdfTextLayer,
  type MountedTextLayerHandle,
} from '../lib/pdfTextLayer';
import { HighlightLayer, hitTestHighlight } from './HighlightLayer';
import { SelectionPopover, type PopoverAnchor } from './SelectionPopover';
import {
  IconBrandMark,
  IconChevronLeft,
  IconChevronRight,
  IconFolder,
  IconSpinner,
} from './Icons';
import type { FitMode } from './Toolbar';

// CSP-safe in-thread PDF.js worker (zero new Worker() / zero external script fetches)
(globalThis as unknown as Record<string, unknown>).pdfjsWorker = pdfjsWorker;

export interface SlideCanvasHandle {
  captureCurrentPagePng: () => Promise<string | undefined>;
}

interface SlideCanvasProps {
  pdfDoc: PDFDocumentProxy | null;
  page: number;
  numPages: number;
  onGoToPage: (page: number) => void;
  fitMode: FitMode;
  customScale: number;
  onComputedScaleChange: (scale: number) => void;
  snipMode: boolean;
  onExitSnipMode: () => void;
  clickToFlip: boolean;
  hasOpenBubble: boolean;
  highlights: SlideHighlight[];
  glossary: GlossaryEntry[];
  hasFastLlm: boolean;
  canMessage: boolean;
  canContext: boolean;
  onFastText: (mode: 'translate' | 'explain', text: string, pos: { x: number; y: number }) => void;
  onFastRegion: (
    mode: 'translate' | 'explain',
    rect: NormalizedRect,
    cropPng: string,
    fullPagePng: string,
    pos: { x: number; y: number },
    extractedText?: string
  ) => void;
  onOpenFastSettings: () => void;
  onActionText: (
    action: 'translate' | 'explain' | 'attach' | 'ask',
    text: string,
    fullPagePng?: string,
    customQuestion?: string
  ) => void;
  onActionRegion: (
    action: 'translate' | 'explain' | 'attach' | 'ask',
    rect: NormalizedRect,
    cropPng: string,
    fullPagePng: string,
    customQuestion?: string,
    extractedText?: string
  ) => void;
  onAddHighlight: (color: HighlightColor, text: string, rects: NormalizedRect[]) => void;
  onUpdateHighlightColor: (id: string, color: HighlightColor) => void;
  onDeleteHighlight: (id: string) => void;
  onZoomStep: (delta: number) => void;
  onPickFolder: () => void;
  pickingFolder: boolean;
  hasFiles: boolean;
  flashPageBadge?: boolean;
}

interface PendingSelection {
  text: string;
  rects: NormalizedRect[];
}

interface PendingRegion {
  rect: NormalizedRect;
  cropPng: string;
  fullPagePng: string;
  extractedText?: string;
}

export const SlideCanvas = React.forwardRef<SlideCanvasHandle, SlideCanvasProps>(function SlideCanvas(
  {
    pdfDoc,
    page,
    numPages,
    onGoToPage,
    fitMode,
    customScale,
    onComputedScaleChange,
    snipMode,
    onExitSnipMode,
    clickToFlip,
    hasOpenBubble,
    highlights,
    glossary,
    hasFastLlm,
    canMessage,
    canContext,
    onFastText,
    onFastRegion,
    onOpenFastSettings,
    onActionText,
    onActionRegion,
    onAddHighlight,
    onUpdateHighlightColor,
    onDeleteHighlight,
    onZoomStep,
    onPickFolder,
    pickingFolder,
    hasFiles,
    flashPageBadge,
  },
  ref
) {
  const viewportWrapRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const textLayerTaskRef = useRef<MountedTextLayerHandle | null>(null);
  const dragStartPtRef = useRef<{ x: number; y: number } | null>(null);
  const isSelectingRef = useRef(false);
  const hadOverlayOnDownRef = useRef(false);
  const clickToFlipRef = useRef(clickToFlip);
  clickToFlipRef.current = clickToFlip;
  const pageStateRef = useRef({ page, numPages });
  pageStateRef.current = { page, numPages };

  const [containerSize, setContainerSize] = useState({ width: 800, height: 600 });
  const [pageDims, setPageDims] = useState({ width: 0, height: 0 });
  const [popover, setPopover] = useState<PopoverAnchor | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [pendingRegion, setPendingRegion] = useState<PendingRegion | null>(null);
  const [activeHighlight, setActiveHighlight] = useState<SlideHighlight | null>(null);
  const [dragBox, setDragBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(
    null
  );
  const [altHeld, setAltHeld] = useState(false);

  const isSnipActive = snipMode || altHeld;
  const pageHighlights = highlights.filter((h) => h.page === page);
  const pageHighlightsRef = useRef(pageHighlights);
  pageHighlightsRef.current = pageHighlights;

  // Observe container resize so fit-width / fit-page stay razor-sharp
  useEffect(() => {
    const el = viewportWrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr && cr.width > 50 && cr.height > 50) {
        setContainerSize({ width: cr.width, height: cr.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track Alt key for quick region snip & Esc to dismiss
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(true);
      if (e.key === 'Escape') {
        setPopover(null);
        setDragBox(null);
        setPendingRegion(null);
        if (snipMode) onExitSnipMode();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false);
    };
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [snipMode, onExitSnipMode]);

  // Clear popovers & scroll back to top cleanly on page/document change
  useEffect(() => {
    setPopover(null);
    setPendingSelection(null);
    setPendingRegion(null);
    setActiveHighlight(null);
    setDragBox(null);
    if (viewportWrapRef.current) {
      viewportWrapRef.current.scrollTop = 0;
    }
  }, [page, pdfDoc]);

  const exportFullPagePng = useCallback(async () => captureFullPagePng(canvasRef.current), []);

  useImperativeHandle(
    ref,
    () => ({
      captureCurrentPagePng: exportFullPagePng,
    }),
    [exportFullPagePng]
  );

  // Render current page Canvas + official pdfjs-dist v4 TextLayer + 3-page pre-warm
  useEffect(() => {
    if (!pdfDoc || page < 1 || page > pdfDoc.numPages) return;
    let cancelled = false;

    (async () => {
      try {
        const pdfPage = await pdfDoc.getPage(page);
        if (cancelled) return;

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const availW = Math.max(240, containerSize.width - 36);
        const availH = Math.max(200, containerSize.height - 36);

        let scale = customScale;
        if (fitMode === 'width') {
          scale = availW / baseViewport.width;
        } else if (fitMode === 'page') {
          scale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
        }
        scale = Math.max(0.35, Math.min(3.5, scale));
        onComputedScaleChange(scale);

        const viewport = pdfPage.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

        const canvas = canvasRef.current;
        const textLayerDiv = textLayerRef.current;
        if (!canvas || !textLayerDiv) return;

        renderTaskRef.current?.cancel();
        textLayerTaskRef.current?.cancel();

        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${cssW}px`;
        canvas.style.height = `${cssH}px`;
        setPageDims({ width: cssW, height: cssH });

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const renderTask = pdfPage.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (cancelled) return;

        // Mount isolated TextLayer module (handles rotation, scale-factor & endOfContent sentinel)
        textLayerTaskRef.current = await mountPdfTextLayer(
          pdfPage,
          viewport,
          textLayerDiv,
          () => cancelled
        );

        // Pre-warm neighbor pages into pdf.js internal cache (3-page virtual window)
        if (!cancelled) {
          if (page + 1 <= pdfDoc.numPages) pdfDoc.getPage(page + 1).catch(() => {});
          if (page - 1 >= 1) pdfDoc.getPage(page - 1).catch(() => {});
        }
      } catch (err) {
        if (
          !cancelled &&
          !(
            err instanceof Error &&
            (err.name === 'RenderingCancelledException' || err.name === 'AbortException')
          )
        ) {
          console.error('[SlideCanvas] render error:', err);
        }
      }
    })();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      textLayerTaskRef.current?.cancel();
    };
  }, [pdfDoc, page, fitMode, customScale, containerSize, onComputedScaleChange]);

  // Global mouseup handler for rock-solid text selection (works even if released outside slide edge)
  useEffect(() => {
    const onWindowMouseUp = (e: MouseEvent) => {
      if (!isSelectingRef.current) return;
      isSelectingRef.current = false;
      textLayerRef.current?.classList.remove('selecting');

      const stageEl = stageRef.current;
      const textLayerEl = textLayerRef.current;
      if (!stageEl || !textLayerEl || isSnipActive) return;

      const extracted = extractStageSelection(stageEl, textLayerEl);
      if (extracted) {
        setPendingSelection({ text: extracted.text, rects: extracted.rects });
        setPendingRegion(null);
        setActiveHighlight(null);

        const r = extracted.anchorRect;
        const preferAbove = r.top > 96;
        const y = preferAbove ? r.top - 44 : Math.min(window.innerHeight - 52, r.bottom + 8);
        setPopover({
          x: r.left + r.width / 2 - 120,
          y,
          mode: 'text',
          selectedText: extracted.text,
        });
        return;
      }

      // If no text was selected and pointer barely moved, check if user clicked an existing highlight
      const startPt = dragStartPtRef.current;
      const moved = startPt
        ? Math.hypot(e.clientX - startPt.x, e.clientY - startPt.y)
        : 999;
      if (moved < 5) {
        const sr = stageEl.getBoundingClientRect();
        if (
          e.clientX >= sr.left &&
          e.clientX <= sr.right &&
          e.clientY >= sr.top &&
          e.clientY <= sr.bottom
        ) {
          const nx = (e.clientX - sr.left) / sr.width;
          const ny = (e.clientY - sr.top) / sr.height;
          const hit = hitTestHighlight(pageHighlightsRef.current, nx, ny);
          if (hit) {
            setActiveHighlight(hit);
            setPendingSelection(null);
            setPendingRegion(null);
            setPopover({
              x: e.clientX - 110,
              y: e.clientY > 96 ? e.clientY - 44 : e.clientY + 10,
              mode: 'highlight',
              highlightId: hit.id,
              selectedText: hit.text,
            });
            return;
          }

          // Click-Guard: Left-click advances to next page ONLY when no overlay/selection was active
          if (
            clickToFlipRef.current &&
            !hadOverlayOnDownRef.current &&
            pageStateRef.current.page < pageStateRef.current.numPages
          ) {
            onGoToPage(pageStateRef.current.page + 1);
          }
        }
      }
    };

    window.addEventListener('mouseup', onWindowMouseUp);
    return () => window.removeEventListener('mouseup', onWindowMouseUp);
  }, [isSnipActive, onGoToPage]);

  const handleStageMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !stageRef.current) return;

    const existingSel = window.getSelection();
    hadOverlayOnDownRef.current =
      Boolean(popover) ||
      Boolean(hasOpenBubble) ||
      Boolean(existingSel && !existingSel.isCollapsed && existingSel.toString().trim());

    if (isSnipActive) {
      e.preventDefault();
      const rect = stageRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      setPopover(null);
      setPendingSelection(null);
      setActiveHighlight(null);
      setDragBox({ x0: x, y0: y, x1: x, y1: y });
      return;
    }

    // Start text selection: activate PDF.js .selecting sentinel to prevent multi-line jumping
    dragStartPtRef.current = { x: e.clientX, y: e.clientY };
    isSelectingRef.current = true;
    textLayerRef.current?.classList.add('selecting');
  };

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!clickToFlip || isSnipActive) return;
    // If user has active text selected, preserve native right-click copy menu
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;

    e.preventDefault();
    setPopover(null);
    setActiveHighlight(null);
    if (page > 1) {
      onGoToPage(page - 1);
    }
  };

  const handleSnipMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragBox || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    setDragBox((prev) => (prev ? { ...prev, x1: x, y1: y } : null));
  };

  const handleSnipMouseUp = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragBox || !stageRef.current || !pdfDoc) return;
    const stageRect = stageRef.current.getBoundingClientRect();

    const left = Math.min(dragBox.x0, dragBox.x1);
    const top = Math.min(dragBox.y0, dragBox.y1);
    const width = Math.abs(dragBox.x1 - dragBox.x0);
    const height = Math.abs(dragBox.y1 - dragBox.y0);
    setDragBox(null);

    if (width < 16 || height < 16) return;

    const normRect: NormalizedRect = {
      x: left / stageRect.width,
      y: top / stageRect.height,
      w: width / stageRect.width,
      h: height / stageRect.height,
    };

    try {
      const cropPng = await captureRegionPng(pdfDoc, page, normRect);
      if (!cropPng) return;
      const fullPagePng = (await exportFullPagePng()) || cropPng;
      const extractedText =
        stageRef.current && textLayerRef.current
          ? extractTextInRegion(stageRef.current, textLayerRef.current, normRect)
          : '';

      setPendingRegion({
        rect: normRect,
        cropPng,
        fullPagePng,
        extractedText: extractedText || undefined,
      });
      setPendingSelection(null);
      setActiveHighlight(null);
      setPopover({
        x: e.clientX - 110,
        y: e.clientY > 96 ? e.clientY - 46 : e.clientY + 10,
        mode: 'region',
        selectedText: extractedText || undefined,
      });
    } catch (err) {
      console.error('[SlideCanvas] snip capture error:', err);
    }
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey) {
      e.preventDefault();
      onZoomStep(e.deltaY < 0 ? 0.12 : -0.12);
    }
  };

  return (
    <div className="st-viewport-shell">
      <div
        ref={viewportWrapRef}
        className="st-viewport"
        onWheel={handleViewportWheel}
        onMouseDown={() => {
          setPopover(null);
          setActiveHighlight(null);
        }}
      >
      {!pdfDoc ? (
        <div className="st-empty-stage">
          <div className="st-empty-logo">
            <IconBrandMark size={24} />
          </div>
          <div className="st-empty-title">多语言课件阅读助手</div>
          <p className="st-empty-desc">
            {hasFiles
              ? '请从左侧课件目录选择一份 PPTX / PPT / PDF 课件开始沉浸阅读。'
              : '选择本地课程目录，自动转换并高保真渲染 PPTX / PPT / PDF 课件。'}
          </p>
          {!hasFiles && (
            <button
              className="st-btn st-btn-primary st-empty-cta"
              onClick={onPickFolder}
              disabled={pickingFolder}
            >
              {pickingFolder ? <IconSpinner size={14} /> : <IconFolder size={14} />}
              <span>{pickingFolder ? '正在打开文件夹选择框…' : '选择课程课件文件夹'}</span>
            </button>
          )}
          <div className="st-empty-shortcuts">
            <div className="st-shortcut-chip">
              <span>翻页</span>
              <span>
                <kbd>←</kbd> <kbd>→</kbd> / 左右键单击
              </span>
            </div>
            <div className="st-shortcut-chip">
              <span>切换课件</span>
              <span>
                <kbd>&lt;</kbd> / <kbd>&gt;</kbd>
              </span>
            </div>
            <div className="st-shortcut-chip">
              <span>框选公式图表</span>
              <span>
                <kbd>Alt</kbd> + 拖拽
              </span>
            </div>
            <div className="st-shortcut-chip">
              <span>页面缩放</span>
              <span>
                <kbd>Ctrl</kbd> + 滚轮
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div
          ref={stageRef}
          className={`st-stage ${isSnipActive ? 'is-snip' : ''} ${flashPageBadge ? 'is-flash' : ''}`}
          style={{ width: pageDims.width || undefined, height: pageDims.height || undefined }}
          onMouseDown={handleStageMouseDown}
          onContextMenu={handleStageContextMenu}
          onMouseMove={isSnipActive ? handleSnipMouseMove : undefined}
          onMouseUp={isSnipActive ? handleSnipMouseUp : undefined}
        >
          <canvas ref={canvasRef} className="st-pdf-canvas" />

          {/* Visual Highlight Layer (z-index: 2, strictly below TextLayer so selection is never blocked) */}
          <HighlightLayer highlights={pageHighlights} />

          {/* Official PDF.js v4 TextLayer (z-index: 3, rotation & anti-jump compliant) */}
          <div
            ref={textLayerRef}
            className="textLayer"
            style={{ pointerEvents: isSnipActive ? 'none' : 'auto' }}
          />

          {/* Region Snip Visual Overlay */}
          {dragBox && (
            <div
              className="st-snip-box"
              style={{
                left: `${Math.min(dragBox.x0, dragBox.x1)}px`,
                top: `${Math.min(dragBox.y0, dragBox.y1)}px`,
                width: `${Math.abs(dragBox.x1 - dragBox.x0)}px`,
                height: `${Math.abs(dragBox.y1 - dragBox.y0)}px`,
              }}
            />
          )}

          {pendingRegion && popover?.mode === 'region' && (
            <div
              className="st-snip-box is-locked"
              style={{
                left: `${pendingRegion.rect.x * 100}%`,
                top: `${pendingRegion.rect.y * 100}%`,
                width: `${pendingRegion.rect.w * 100}%`,
                height: `${pendingRegion.rect.h * 100}%`,
              }}
            />
          )}
        </div>
      )}

      <SelectionPopover
        anchor={popover}
        canMessage={canMessage}
        canContext={canContext}
        hasFastLlm={hasFastLlm}
        glossary={glossary}
        onFastTranslate={() => {
          const pos = { x: popover?.x ?? 80, y: popover?.y ?? 80 };
          if (popover?.mode === 'region' && pendingRegion) {
            onFastRegion(
              'translate',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              pos,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            onFastText('translate', popover.selectedText, pos);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onFastExplain={() => {
          const pos = { x: popover?.x ?? 80, y: popover?.y ?? 80 };
          if (popover?.mode === 'region' && pendingRegion) {
            onFastRegion(
              'explain',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              pos,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            onFastText('explain', popover.selectedText, pos);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onOpenFastSettings={() => {
          setPopover(null);
          onOpenFastSettings();
        }}
        onTranslate={async () => {
          if (popover?.mode === 'region' && pendingRegion) {
            onActionRegion(
              'translate',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              undefined,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            // Single-turn zero-tool pure-text fast path: no full-page PNG upload needed!
            onActionText('translate', popover.selectedText, undefined);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onExplain={async () => {
          if (popover?.mode === 'region' && pendingRegion) {
            onActionRegion(
              'explain',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              undefined,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            // Single-turn pure-text fast path for text selection explanation
            onActionText('explain', popover.selectedText, undefined);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onAskCustomQuestion={async (question) => {
          if (popover?.mode === 'region' && pendingRegion) {
            onActionRegion(
              'ask',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              question,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            // Single-turn pure-text fast path for text follow-up questions
            onActionText('ask', popover.selectedText, undefined, question);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onAttachContext={async () => {
          const fullPng = await exportFullPagePng();
          if (popover?.mode === 'region' && pendingRegion) {
            onActionRegion(
              'attach',
              pendingRegion.rect,
              pendingRegion.cropPng,
              pendingRegion.fullPagePng,
              undefined,
              pendingRegion.extractedText
            );
            if (snipMode) onExitSnipMode();
          } else if (popover?.selectedText) {
            onActionText('attach', popover.selectedText, fullPng);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onHighlightColor={(color) => {
          if (popover?.mode === 'highlight' && activeHighlight) {
            onUpdateHighlightColor(activeHighlight.id, color);
          } else if (pendingSelection && pendingSelection.rects.length > 0) {
            onAddHighlight(color, pendingSelection.text, pendingSelection.rects);
          }
          setPopover(null);
          window.getSelection()?.removeAllRanges();
        }}
        onDeleteHighlight={() => {
          if (activeHighlight) {
            onDeleteHighlight(activeHighlight.id);
          }
          setPopover(null);
        }}
        onClose={() => {
          setPopover(null);
          setPendingRegion(null);
        }}
      />
      </div>

      {/* Hover-revealed left/right edge page flippers */}
      {pdfDoc && numPages > 1 && (
        <>
          <button
            className="st-edge-nav is-left"
            disabled={page <= 1}
            onClick={() => onGoToPage(page - 1)}
            title="上一页 (← / 右键单击)"
            aria-label="上一页"
          >
            <IconChevronLeft size={18} />
          </button>
          <button
            className="st-edge-nav is-right"
            disabled={page >= numPages}
            onClick={() => onGoToPage(page + 1)}
            title="下一页 (→ / Space / 左键单击)"
            aria-label="下一页"
          >
            <IconChevronRight size={18} />
          </button>

          {/* Precision bottom interactive page scrubber */}
          <div className="st-scrubber">
            <button
              className="st-icon-btn"
              disabled={page <= 1}
              onClick={() => onGoToPage(page - 1)}
              title="上一页"
              aria-label="上一页"
            >
              <IconChevronLeft size={14} />
            </button>
            <div className="st-scrubber-track-wrap">
              <input
                type="range"
                className="st-scrubber-range"
                min={1}
                max={numPages}
                value={page}
                style={
                  {
                    '--scrubber-pct': `${numPages > 1 ? ((page - 1) / (numPages - 1)) * 100 : 0}%`,
                  } as React.CSSProperties
                }
                onChange={(e) => onGoToPage(parseInt(e.target.value, 10))}
                aria-label="拖动快速切换页码"
              />
            </div>
            <span className="st-scrubber-label">
              {page} / {numPages}
            </span>
            <button
              className="st-icon-btn"
              disabled={page >= numPages}
              onClick={() => onGoToPage(page + 1)}
              title="下一页"
              aria-label="下一页"
            >
              <IconChevronRight size={14} />
            </button>
          </div>
        </>
      )}
    </div>
  );
});
