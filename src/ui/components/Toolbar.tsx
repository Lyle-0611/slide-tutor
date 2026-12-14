import React, { useEffect, useRef, useState } from 'react';
import type { CourseLibrarySummary, GlossaryStatusInfo } from '../../shared/types';
import {
  IconBolt,
  IconBook,
  IconBot,
  IconCheckCircle,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCrop,
  IconLink,
  IconMinus,
  IconMonitor,
  IconMoon,
  IconMoreHorizontal,
  IconPlus,
  IconRefresh,
  IconSidebar,
  IconSliders,
  IconSparkles,
  IconSpinner,
  IconSun,
  IconTranslate,
} from './Icons';

export type FitMode = 'width' | 'page' | 'custom';
export type ThemeMode = 'system' | 'light' | 'dark';

interface ToolbarProps {
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  fileName: string | null;
  hasCourseFiles: boolean;
  onCloseSlide: () => void;
  hasPrevFile: boolean;
  hasNextFile: boolean;
  onSwitchFile: (delta: -1 | 1) => void;
  page: number;
  numPages: number;
  onGoToPage: (page: number) => void;
  fitMode: FitMode;
  scalePercent: number;
  onSetFitMode: (mode: 'width' | 'page') => void;
  onZoomStep: (delta: number) => void;
  snipMode: boolean;
  onToggleSnipMode: () => void;
  clickToFlip: boolean;
  onToggleClickToFlip: () => void;
  onTranslatePage: () => void;
  onExplainPage: () => void;
  glossaryStatus: GlossaryStatusInfo | null;
  glossaryBusy: boolean;
  suggestedSharedLibrary: CourseLibrarySummary | null;
  onFastGenerateGlossary: (incrementalOnly: boolean) => void;
  onAgentGenerateGlossary: (incrementalOnly: boolean) => void;
  onUseSharedGlossary: (lib: CourseLibrarySummary) => void;
  onOpenGlossaryTab: () => void;
  onOpenFastSettings: () => void;
  onOpenSettings: () => void;
  canMessage: boolean;
  hasFastLlm: boolean;
  busyLabel: string | null;
  activePresetName?: string;
  themeMode: ThemeMode;
  onCycleThemeMode: () => void;
}

export function Toolbar({
  drawerOpen,
  onToggleDrawer,
  fileName,
  hasCourseFiles,
  onCloseSlide,
  hasPrevFile,
  hasNextFile,
  onSwitchFile,
  page,
  numPages,
  onGoToPage,
  fitMode,
  scalePercent,
  onSetFitMode,
  onZoomStep,
  snipMode,
  onToggleSnipMode,
  clickToFlip,
  onToggleClickToFlip,
  onTranslatePage,
  onExplainPage,
  glossaryStatus,
  glossaryBusy,
  suggestedSharedLibrary,
  onFastGenerateGlossary,
  onAgentGenerateGlossary,
  onUseSharedGlossary,
  onOpenGlossaryTab,
  onOpenFastSettings,
  onOpenSettings,
  canMessage,
  hasFastLlm,
  busyLabel,
  activePresetName,
  themeMode,
  onCycleThemeMode,
}: ToolbarProps) {
  const [pageInput, setPageInput] = useState(String(page));
  const [moreOpen, setMoreOpen] = useState(false);
  const [glossaryMenuOpen, setGlossaryMenuOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const glossaryRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  useEffect(() => {
    if (!moreOpen && !glossaryMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreOpen && moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
      if (
        glossaryMenuOpen &&
        glossaryRef.current &&
        !glossaryRef.current.contains(e.target as Node)
      ) {
        setGlossaryMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [moreOpen, glossaryMenuOpen]);

  const gState = glossaryStatus?.status || 'not_generated';
  const termCount = glossaryStatus?.termCount ?? 0;
  const changedCount = glossaryStatus?.changedFileCount ?? 0;

  let glossaryBtnClass = 'st-glossary-btn';
  let glossaryIcon: React.ReactNode = <IconSparkles size={13} />;
  let glossaryLabel = '生成热词库';
  let glossaryTitle = '通读当前课程课件大纲，自动归类学科并生成专业术语热词库';

  if (glossaryBusy) {
    glossaryBtnClass += ' is-busy';
    glossaryIcon = <IconSpinner size={13} />;
    glossaryLabel = '生成中…';
    glossaryTitle = '正在通读课件大纲并生成热词库…';
  } else if (gState === 'stale') {
    glossaryBtnClass += ' is-stale';
    glossaryIcon = <IconRefresh size={13} />;
    glossaryLabel = `更新热词 (+${changedCount})`;
    glossaryTitle = `检测到 ${changedCount} 份新增或变动的课件，点击可增量补充热词库（当前 ${termCount} 词）`;
  } else if (gState === 'ready') {
    glossaryBtnClass += ' is-ready';
    glossaryIcon = <IconCheckCircle size={13} />;
    glossaryLabel = `热词库 (${termCount})`;
    glossaryTitle = `当前课程热词库已就绪（共 ${termCount} 条术语），点击查看或重新刷新`;
  } else {
    glossaryBtnClass += ' is-todo';
  }

  const handleGlossaryButtonClick = () => {
    if (glossaryBusy) return;
    // Direct 1-click generation when ungenerated, no shared suggestion, and exactly 1 clear engine exists
    if (
      gState === 'not_generated' &&
      !suggestedSharedLibrary &&
      ((hasFastLlm && !canMessage) || (!hasFastLlm && canMessage))
    ) {
      if (hasFastLlm) {
        onFastGenerateGlossary(false);
      } else {
        onAgentGenerateGlossary(false);
      }
      return;
    }
    setGlossaryMenuOpen((v) => !v);
  };

  const themeLabel =
    themeMode === 'light' ? '浅色' : themeMode === 'dark' ? '深色' : '跟随系统';
  const themeIcon =
    themeMode === 'light' ? (
      <IconSun size={14} />
    ) : themeMode === 'dark' ? (
      <IconMoon size={14} />
    ) : (
      <IconMonitor size={14} />
    );

  const compactGlossaryText = glossaryBusy
    ? '…'
    : gState === 'stale'
      ? `+${changedCount}`
      : gState === 'ready'
        ? `${termCount}`
        : '';

  return (
    <header className="st-toolbar">
      <div className="st-toolbar-left">
        <button
          className={`st-icon-btn ${drawerOpen ? 'is-active' : ''}`}
          onClick={onToggleDrawer}
          title="展开/折叠课件目录 (B)"
          aria-label="展开或折叠课件目录"
        >
          <IconSidebar size={15} />
        </button>

        <div className="st-file-pill">
          <span className="st-toolbar-filename" title={fileName || '课件学习助手'}>
            {fileName || '课件学习助手'}
          </span>
          {fileName && (
            <button
              className="st-close-slide-btn"
              onClick={onCloseSlide}
              title="仅关闭当前课件（返回目录，不关闭插件）"
              aria-label="关闭当前课件"
            >
              <IconClose size={12} />
            </button>
          )}
        </div>
      </div>

      {numPages > 0 && (
        <div className="st-toolbar-center">
          <div className="st-page-capsule">
            <button
              className="st-icon-btn"
              disabled={page <= 1}
              onClick={() => onGoToPage(page - 1)}
              title="上一页 (← / 右键单击)"
              aria-label="上一页"
            >
              <IconChevronLeft size={14} />
            </button>
            <form
              className="st-page-form"
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = parseInt(pageInput, 10);
                if (!Number.isNaN(parsed)) {
                  onGoToPage(Math.min(numPages, Math.max(1, parsed)));
                }
              }}
            >
              <input
                className="st-page-input"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                aria-label="当前页码"
              />
              <span className="st-page-total">/ {numPages}</span>
            </form>
            <button
              className="st-icon-btn"
              disabled={page >= numPages}
              onClick={() => onGoToPage(page + 1)}
              title="下一页 (→ / Space / 左键单击)"
              aria-label="下一页"
            >
              <IconChevronRight size={14} />
            </button>
          </div>

          <span className="st-divider st-hide-sm" />

          <div className="st-zoom-group st-hide-sm">
            <button
              className="st-icon-btn"
              onClick={() => onZoomStep(-0.15)}
              title="缩小 (Ctrl+滚轮)"
              aria-label="缩小"
            >
              <IconMinus size={13} />
            </button>
            <span className="st-zoom-label st-hide-md">{Math.round(scalePercent)}%</span>
            <button
              className="st-icon-btn"
              onClick={() => onZoomStep(0.15)}
              title="放大 (Ctrl+滚轮)"
              aria-label="放大"
            >
              <IconPlus size={13} />
            </button>
          </div>

          <div className="st-segmented st-hide-md" role="group" aria-label="视图缩放模式">
            <button
              className={`st-seg-item ${fitMode === 'width' ? 'is-active' : ''}`}
              onClick={() => onSetFitMode('width')}
              title="适应宽度"
            >
              适宽
            </button>
            <button
              className={`st-seg-item ${fitMode === 'page' ? 'is-active' : ''}`}
              onClick={() => onSetFitMode('page')}
              title="适应整页"
            >
              整页
            </button>
          </div>
        </div>
      )}

      <div className="st-toolbar-right">
        {busyLabel && (
          <span className="st-busy-pill st-hide-sm">
            <IconSpinner size={12} />
            <span>{busyLabel}</span>
          </span>
        )}

        {numPages > 0 && (canMessage || hasFastLlm) && (
          <button
            className={`st-chip-btn ${snipMode ? 'is-snip-active' : ''}`}
            onClick={onToggleSnipMode}
            title="框选公式/图表/表格进行多模态翻译或讲解（也可直接按住 Alt 拖拽）"
          >
            <IconCrop size={13.5} />
            <span className="st-btn-text-md">框选</span>
          </button>
        )}

        {numPages > 0 && canMessage && (
          <>
            <button
              className="st-chip-btn st-hide-lg"
              onClick={onTranslatePage}
              title="结合前后页语境与术语表精译当前整页"
            >
              <IconTranslate size={13.5} />
              <span>译本页</span>
            </button>
            <button
              className="st-chip-btn st-hide-lg"
              onClick={onExplainPage}
              title="让 Agent 讲解当前页核心推导与概念"
            >
              <IconSparkles size={13.5} />
              <span>讲本页</span>
            </button>
          </>
        )}

        {numPages > 0 && hasCourseFiles && <span className="st-divider st-hide-md" />}

        {/* Fixed Permanent Glossary Status & Generation Button (visible in both global & aux_pane) */}
        {hasCourseFiles && (
          <div className="st-more-wrap" ref={glossaryRef}>
            <button
              className={`st-chip-btn ${glossaryBtnClass}`}
              onClick={handleGlossaryButtonClick}
              disabled={glossaryBusy}
              title={glossaryTitle}
            >
              {glossaryIcon}
              <span className="st-glossary-btn-text">{glossaryLabel}</span>
              {compactGlossaryText && (
                <span className="st-glossary-btn-count-compact">{compactGlossaryText}</span>
              )}
            </button>

            {glossaryMenuOpen && (
              <div
                className="st-more-menu st-glossary-menu"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="st-menu-status">
                  {gState === 'ready'
                    ? `本课热词库已就绪（共 ${termCount} 条）`
                    : gState === 'stale'
                      ? `检测到 ${changedCount} 份新增/变动课件（现有 ${termCount} 条）`
                      : '当前课程尚未通读生成热词库'}
                </div>

                {suggestedSharedLibrary && gState !== 'ready' && (
                  <button
                    className="st-more-item is-accent"
                    onClick={() => {
                      onUseSharedGlossary(suggestedSharedLibrary);
                      setGlossaryMenuOpen(false);
                    }}
                  >
                    <span className="st-more-item-label">
                      <IconLink size={13.5} />
                      <span>
                        共用「{suggestedSharedLibrary.courseName}」(
                        {suggestedSharedLibrary.glossaryCount}词)
                      </span>
                    </span>
                  </button>
                )}

                {hasFastLlm && (
                  <button
                    className="st-more-item is-accent"
                    onClick={() => {
                      onFastGenerateGlossary(gState === 'stale');
                      setGlossaryMenuOpen(false);
                    }}
                  >
                    <span className="st-more-item-label">
                      <IconBolt size={13.5} />
                      <span>
                        {gState === 'stale'
                          ? `极速增量更新 (+${changedCount}讲)`
                          : gState === 'ready'
                            ? '极速重新扫描全课刷新'
                            : '极速通读生成热词库 (~3s)'}
                      </span>
                    </span>
                  </button>
                )}

                {canMessage && (
                  <button
                    className="st-more-item"
                    onClick={() => {
                      onAgentGenerateGlossary(gState === 'stale');
                      setGlossaryMenuOpen(false);
                    }}
                  >
                    <span className="st-more-item-label">
                      <IconBot size={13.5} />
                      <span>
                        {gState === 'stale'
                          ? `智能体增量更新 (+${changedCount}讲)`
                          : gState === 'ready'
                            ? '智能体重新通读并输出地图'
                            : '智能体通读大纲 & 生成热词库'}
                      </span>
                    </span>
                  </button>
                )}

                {!hasFastLlm && !canMessage && (
                  <button
                    className="st-more-item is-accent"
                    onClick={() => {
                      onOpenFastSettings();
                      setGlossaryMenuOpen(false);
                    }}
                  >
                    <span className="st-more-item-label">
                      <IconSliders size={13.5} />
                      <span>配置极速模型（全屏一键生成）</span>
                    </span>
                  </button>
                )}

                <div className="st-more-sep" />

                <button
                  className="st-more-item"
                  onClick={() => {
                    onOpenGlossaryTab();
                    setGlossaryMenuOpen(false);
                  }}
                >
                  <span className="st-more-item-label">
                    <IconBook size={13.5} />
                    <span>查看 / 管理热词库 ({termCount})</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        <button
          className="st-icon-btn st-theme-btn"
          onClick={onCycleThemeMode}
          title={`外观主题：${themeLabel}（点击切换 跟随系统 / 浅色 / 深色）`}
          aria-label={`切换主题，当前为${themeLabel}`}
        >
          {themeIcon}
        </button>

        <button
          className="st-chip-btn st-preset-btn"
          onClick={onOpenSettings}
          title="极速气泡翻译、提示词热编辑、学科预设与本课术语表"
        >
          {hasFastLlm ? (
            <IconBolt size={13} className="st-preset-bolt" />
          ) : (
            <IconSliders size={13} />
          )}
          <span className="st-preset-text">{activePresetName || '设置'}</span>
        </button>

        {numPages > 0 && (
          <div className="st-more-wrap" ref={moreRef}>
            <button
              className={`st-icon-btn ${moreOpen ? 'is-active' : ''}`}
              onClick={() => setMoreOpen((v) => !v)}
              title="更多阅读与课件操作"
              aria-label="更多操作"
            >
              <IconMoreHorizontal size={15} />
            </button>
            {moreOpen && (
              <div className="st-more-menu" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  className="st-more-item"
                  disabled={!hasPrevFile}
                  onClick={() => {
                    onSwitchFile(-1);
                    setMoreOpen(false);
                  }}
                >
                  <span>上一份课件</span>
                  <kbd>&lt;</kbd>
                </button>
                <button
                  className="st-more-item"
                  disabled={!hasNextFile}
                  onClick={() => {
                    onSwitchFile(1);
                    setMoreOpen(false);
                  }}
                >
                  <span>下一份课件</span>
                  <kbd>&gt;</kbd>
                </button>
                <div className="st-more-sep" />
                <button
                  className="st-more-item"
                  onClick={() => {
                    onSetFitMode(fitMode === 'width' ? 'page' : 'width');
                    setMoreOpen(false);
                  }}
                >
                  <span>切换视图：{fitMode === 'width' ? '适应整页' : '适应宽度'}</span>
                </button>
                <button
                  className="st-more-item"
                  onClick={() => {
                    onToggleClickToFlip();
                  }}
                >
                  <span>左右键单击翻页</span>
                  <span className={`st-toggle-pill ${clickToFlip ? 'is-on' : ''}`}>
                    {clickToFlip ? '开' : '关'}
                  </span>
                </button>
                <button
                  className="st-more-item"
                  onClick={() => {
                    onCycleThemeMode();
                  }}
                >
                  <span>外观主题</span>
                  <span className="st-toggle-pill">{themeLabel}</span>
                </button>
                {canMessage && (
                  <>
                    <div className="st-more-sep" />
                    <button
                      className="st-more-item"
                      onClick={() => {
                        onTranslatePage();
                        setMoreOpen(false);
                      }}
                    >
                      <span>精译当前整页</span>
                    </button>
                    <button
                      className="st-more-item"
                      onClick={() => {
                        onExplainPage();
                        setMoreOpen(false);
                      }}
                    >
                      <span>深度讲解本页</span>
                    </button>
                  </>
                )}
                <div className="st-more-sep" />
                <button
                  className="st-more-item is-danger"
                  onClick={() => {
                    onCloseSlide();
                    setMoreOpen(false);
                  }}
                >
                  <span>仅关闭当前课件</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
