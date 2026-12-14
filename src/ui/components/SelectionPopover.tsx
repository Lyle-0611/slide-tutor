import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GlossaryEntry, HighlightColor } from '../../shared/types';
import {
  IconBolt,
  IconBook,
  IconClose,
  IconMessage,
  IconPaperclip,
  IconSend,
  IconSparkles,
  IconTranslate,
  IconTrash,
} from './Icons';

export interface PopoverAnchor {
  x: number;
  y: number;
  mode: 'text' | 'region' | 'highlight';
  selectedText?: string;
  highlightId?: string;
}

interface SelectionPopoverProps {
  anchor: PopoverAnchor | null;
  canMessage: boolean;
  canContext: boolean;
  hasFastLlm: boolean;
  glossary: GlossaryEntry[];
  onFastTranslate: () => void;
  onFastExplain: () => void;
  onTranslate: () => void;
  onExplain: () => void;
  onAskCustomQuestion: (question: string) => void;
  onAttachContext: () => void;
  onHighlightColor: (color: HighlightColor) => void;
  onDeleteHighlight: () => void;
  onOpenFastSettings: () => void;
  onClose: () => void;
}

const COLORS: Array<{ key: HighlightColor; label: string; hex: string }> = [
  { key: 'yellow', label: '黄色荧光笔', hex: '#fde047' },
  { key: 'green', label: '绿色荧光笔', hex: '#86efac' },
  { key: 'pink', label: '粉色荧光笔', hex: '#f9a8d4' },
  { key: 'blue', label: '蓝色荧光笔', hex: '#93c5fd' },
];

export function SelectionPopover({
  anchor,
  canMessage,
  canContext,
  hasFastLlm,
  glossary,
  onFastTranslate,
  onFastExplain,
  onTranslate,
  onExplain,
  onAskCustomQuestion,
  onAttachContext,
  onHighlightColor,
  onDeleteHighlight,
  onOpenFastSettings,
  onClose,
}: SelectionPopoverProps) {
  const [askOpen, setAskOpen] = useState(false);
  const [questionDraft, setQuestionDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAskOpen(false);
    setQuestionDraft('');
  }, [anchor]);

  useEffect(() => {
    if (askOpen) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [askOpen]);

  // 0ms local glossary match (exact or contained technical terms)
  const matchedTerms = useMemo(() => {
    const raw = anchor?.selectedText?.trim();
    if (!raw || glossary.length === 0) return [];
    const lower = raw.toLowerCase();

    const exact = glossary.filter((g) => g.term.toLowerCase() === lower);
    if (exact.length > 0) return exact.slice(0, 2);

    const contained = glossary.filter((g) => {
      const t = g.term.toLowerCase();
      return t.length >= 3 && (lower.includes(t) || (lower.length >= 3 && t.includes(lower)));
    });
    contained.sort((a, b) => b.term.length - a.term.length);
    return contained.slice(0, 3);
  }, [anchor?.selectedText, glossary]);

  if (!anchor) return null;

  const maxLeft = Math.max(12, window.innerWidth - (askOpen ? 420 : 395));
  const clampedLeft = Math.max(12, Math.min(anchor.x, maxLeft));
  const clampedTop = Math.max(50, Math.min(anchor.y, window.innerHeight - (askOpen ? 152 : 96)));

  return (
    <div
      className="st-popover-wrap"
      style={{
        left: `${clampedLeft}px`,
        top: `${clampedTop}px`,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {matchedTerms.length > 0 && (
        <div className="st-glossary-instant" title="0ms 本地课程术语表匹配">
          <span className="st-gi-badge">
            <IconBook size={11} />
            <span>术语</span>
          </span>
          <div className="st-gi-items">
            {matchedTerms.map((m) => (
              <span key={m.term} className="st-gi-item">
                <strong>{m.translation}</strong>
                <span className="st-gi-en"> ({m.term})</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="st-popover">
        {hasFastLlm ? (
          <>
            <button
              className="st-pop-btn st-pop-primary"
              onClick={onFastTranslate}
              title="阅读器内 1 秒就地气泡翻译，不刷屏左侧对话"
            >
              <IconBolt size={13} />
              <span>{anchor.mode === 'region' ? '秒译图' : '秒译'}</span>
            </button>
            <button className="st-pop-btn" onClick={onFastExplain} title="阅读器内快速简明解读">
              <IconSparkles size={13} />
              <span>快解</span>
            </button>
            {canMessage && (
              <button
                className="st-pop-btn"
                onClick={onExplain}
                title="发送给左侧 Antigravity 智能体做深度推导/跨页讲解（带可视进度提示）"
              >
                <span>深度讲</span>
              </button>
            )}
          </>
        ) : canMessage ? (
          <>
            <button
              className="st-pop-btn st-pop-primary"
              onClick={onTranslate}
              title={
                anchor.mode === 'region'
                  ? '发送高清截图给智能体按视觉结构精译'
                  : '单回合极速纯文本精译（也可在设置中配置秒译气泡）'
              }
            >
              <IconTranslate size={13} />
              <span>{anchor.mode === 'region' ? '视觉精译' : '译'}</span>
            </button>
            <button className="st-pop-btn" onClick={onExplain}>
              <IconSparkles size={13} />
              <span>{anchor.mode === 'region' ? '解公式/图' : '深度讲'}</span>
            </button>
          </>
        ) : (
          <button
            className="st-pop-btn st-pop-primary"
            onClick={onOpenFastSettings}
            title="全屏居中模式下，配置极速翻译通道即可实现 1 秒就地气泡翻译"
          >
            <IconBolt size={13} />
            <span>配置秒译气泡</span>
          </button>
        )}

        {(canMessage || canContext) && (
          <button
            className={`st-pop-btn ${askOpen ? 'is-active' : ''}`}
            onClick={() => {
              if (canMessage) {
                setAskOpen((v) => !v);
              } else {
                onAttachContext();
              }
            }}
            title="就地输入追问直接发给 Antigravity 智能体，或挂入左侧输入框"
          >
            <IconMessage size={13} />
            <span>追问</span>
          </button>
        )}

        {(anchor.mode === 'text' || anchor.mode === 'highlight') && (
          <>
            <span className="st-pop-sep" />
            <div className="st-hl-dots">
              {COLORS.map((c) => (
                <button
                  key={c.key}
                  className="st-hl-dot"
                  style={{ backgroundColor: c.hex }}
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => onHighlightColor(c.key)}
                />
              ))}
            </div>
          </>
        )}

        {anchor.mode === 'highlight' && (
          <button
            className="st-pop-btn st-pop-danger"
            onClick={onDeleteHighlight}
            title="删除荧光笔标记"
          >
            <IconTrash size={13} />
          </button>
        )}

        <button className="st-pop-close" onClick={onClose} title="关闭" aria-label="关闭操作栏">
          <IconClose size={13} />
        </button>
      </div>

      {askOpen && (
        <form
          className="st-inline-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (!questionDraft.trim()) return;
            onAskCustomQuestion(questionDraft.trim());
          }}
        >
          <input
            ref={inputRef}
            className="st-input"
            value={questionDraft}
            onChange={(e) => setQuestionDraft(e.target.value)}
            placeholder="输入追问（如：这步怎么推的？），Enter 发送…"
          />
          <button className="st-btn st-btn-primary" type="submit" disabled={!questionDraft.trim()}>
            <IconSend size={12.5} />
            <span>发送</span>
          </button>
          {canContext && (
            <button
              type="button"
              className="st-btn"
              onClick={onAttachContext}
              title="仅把选区挂到左侧对话输入框"
            >
              <IconPaperclip size={12.5} />
              <span>挂左栏</span>
            </button>
          )}
        </form>
      )}
    </div>
  );
}
