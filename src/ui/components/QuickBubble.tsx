import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cleanFastModelOutput, renderBubbleMarkdown } from '../lib/bubbleMarkdown';
import {
  IconArrowRight,
  IconBolt,
  IconCheck,
  IconClose,
  IconCode,
  IconCopy,
  IconEye,
  IconGrip,
  IconPin,
  IconSliders,
  IconSpinner,
} from './Icons';

export interface QuickBubbleState {
  x: number;
  y: number;
  title: string;
  loading: boolean;
  text: string;
  error?: string;
  errorCode?: 'vision_unsupported' | 'not_configured' | 'api_error';
  latencyMs?: number;
  modelUsed?: string;
  canEscalate: boolean;
}

interface QuickBubbleProps {
  bubble: QuickBubbleState | null;
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  onEscalateToAgent: () => void;
  onOpenFastSettings: () => void;
}

export function QuickBubble({
  bubble,
  pinned,
  onTogglePin,
  onClose,
  onEscalateToAgent,
  onOpenFastSettings,
}: QuickBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [size, setSize] = useState({ width: 446, height: 288 });
  const [fontSize, setFontSize] = useState(14);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const resizeRef = useRef<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const renderedHtml = useMemo(() => {
    if (!bubble || bubble.loading || bubble.error || !bubble.text) return '';
    return renderBubbleMarkdown(bubble.text);
  }, [bubble?.text, bubble?.loading, bubble?.error]);

  const cleanCopyText = useMemo(() => {
    if (!bubble?.text) return '';
    return cleanFastModelOutput(bubble.text);
  }, [bubble?.text]);

  // Initialize clamped position whenever a brand-new bubble spawns
  useEffect(() => {
    if (!bubble) {
      setPos(null);
      return;
    }
    setPos((prev) => {
      if (prev && pinned) return prev;
      const maxLeft = Math.max(12, window.innerWidth - size.width - 16);
      const maxTop = Math.max(50, window.innerHeight - size.height - 24);
      return {
        x: Math.max(12, Math.min(bubble.x, maxLeft)),
        y: Math.max(50, Math.min(bubble.y, maxTop)),
      };
    });
  }, [bubble?.x, bubble?.y, bubble?.title]);

  // Window-level drag & resize listeners
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (dragRef.current) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        const maxLeft = Math.max(8, window.innerWidth - 120);
        const maxTop = Math.max(44, window.innerHeight - 60);
        setPos({
          x: Math.max(8, Math.min(maxLeft, dragRef.current.origX + dx)),
          y: Math.max(44, Math.min(maxTop, dragRef.current.origY + dy)),
        });
      } else if (resizeRef.current) {
        const dx = e.clientX - resizeRef.current.startX;
        const dy = e.clientY - resizeRef.current.startY;
        const maxW = Math.max(320, Math.floor(window.innerWidth * 0.88));
        const maxH = Math.max(200, Math.floor(window.innerHeight * 0.82));
        setSize({
          width: Math.max(280, Math.min(maxW, resizeRef.current.origW + dx)),
          height: Math.max(170, Math.min(maxH, resizeRef.current.origH + dy)),
        });
      }
    };

    const onMouseUp = () => {
      if (dragRef.current || resizeRef.current) {
        dragRef.current = null;
        resizeRef.current = null;
        setDragging(false);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  if (!bubble || !pos) return null;

  return (
    <div
      className={`st-bubble ${dragging ? 'is-dragging' : ''}`}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.width}px`,
        height: `${size.height}px`,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="st-bubble-head"
        title="按住标题栏可随意拖动气泡位置"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          e.preventDefault();
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          };
          setDragging(true);
        }}
      >
        <span className="st-bubble-title">
          <IconGrip size={13} className="st-bubble-grip" />
          <IconBolt size={13.5} className="st-bubble-bolt" />
          <span>{bubble.title}</span>
        </span>
        <div className="st-bubble-meta">
          {!bubble.loading && bubble.latencyMs !== undefined && bubble.latencyMs > 0 && (
            <span className="st-bubble-badge">
              {(bubble.latencyMs / 1000).toFixed(1)}s · {bubble.modelUsed}
            </span>
          )}
          <button
            className="st-mini-tool"
            title="缩小字号"
            onClick={() => setFontSize((s) => Math.max(11, s - 1))}
          >
            A-
          </button>
          <button
            className="st-mini-tool"
            title="放大字号"
            onClick={() => setFontSize((s) => Math.min(20, s + 1))}
          >
            A+
          </button>
          <button
            className={`st-mini-tool ${pinned ? 'is-active' : ''}`}
            title={pinned ? '已固定（点击课件不关闭）' : '固定气泡（方便边对照边看课件）'}
            onClick={onTogglePin}
            aria-label={pinned ? '取消固定气泡' : '固定气泡'}
          >
            <IconPin size={13} />
          </button>
          <button className="st-pop-close" onClick={onClose} title="关闭 (Esc)" aria-label="关闭气泡">
            <IconClose size={13} />
          </button>
        </div>
      </div>

      <div className="st-bubble-body" style={{ fontSize: `${fontSize}px` }}>
        {bubble.loading ? (
          <div className="st-bubble-skeleton">
            <div className="st-skel-status">
              <IconSpinner size={13} />
              <span>正在结合课程语境极速生成…</span>
            </div>
            <div className="st-skel-line" style={{ width: '92%' }} />
            <div className="st-skel-line" style={{ width: '78%' }} />
            <div className="st-skel-line" style={{ width: '61%' }} />
          </div>
        ) : bubble.error ? (
          <div className="st-bubble-error">
            <div>{bubble.error}</div>
            <div className="st-bubble-error-actions">
              {bubble.errorCode === 'vision_unsupported' && bubble.canEscalate && (
                <button className="st-btn st-btn-primary" onClick={onEscalateToAgent}>
                  <span>转给左侧多模态智能体精译</span>
                  <IconArrowRight size={13} />
                </button>
              )}
              <button className="st-btn st-btn-accent" onClick={onOpenFastSettings}>
                <IconSliders size={13} />
                <span>
                  {bubble.errorCode === 'vision_unsupported'
                    ? '切换支持识图的模型'
                    : '去配置极速翻译通道'}
                </span>
              </button>
            </div>
          </div>
        ) : showRaw ? (
          <div className="st-bubble-text">{cleanCopyText}</div>
        ) : (
          <div
            className="st-bubble-md"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}
      </div>

      {!bubble.loading && !bubble.error && (
        <div className="st-bubble-foot">
          <button
            className={`st-pop-btn ${showRaw ? 'is-active' : ''}`}
            title={showRaw ? '切回美化排版与数学公式视图' : '查看原始 Markdown 文本'}
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? <IconEye size={13} /> : <IconCode size={13} />}
            <span>{showRaw ? '排版视图' : '源码'}</span>
          </button>
          <button
            className="st-pop-btn"
            onClick={() => {
              navigator.clipboard?.writeText(cleanCopyText).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
          >
            {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
          {bubble.canEscalate && (
            <button
              className="st-pop-btn st-pop-primary"
              onClick={onEscalateToAgent}
              title="将当前选区交给左侧 Antigravity 智能体进行深度公式推导或跨页讲解"
            >
              <span>转给智能体深挖</span>
              <IconArrowRight size={13} />
            </button>
          )}
        </div>
      )}

      {/* Corner resize handle */}
      <div
        className="st-bubble-resizer"
        title="拖拽右下角自由调整气泡宽高比例"
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          resizeRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origW: size.width,
            origH: size.height,
          };
          setDragging(true);
        }}
      />
    </div>
  );
}
