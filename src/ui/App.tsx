import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  FastLlmConfig,
  GlossaryEntry,
  HighlightColor,
  NormalizedRect,
  OpenSlideReaderPayload,
  PreparedDocumentInfo,
  PromptTemplateKey,
  ReadingState,
  SlideFileEntry,
  SlideHighlight,
  SlideTutorConfigPayload,
  SubjectPreset,
} from '../shared/types';
import { AgentProgressBar, type AgentProgressState } from './components/AgentProgressBar';
import { IconAlert, IconClose, IconCrop } from './components/Icons';
import { FileDrawer } from './components/FileDrawer';
import { QuickBubble, type QuickBubbleState } from './components/QuickBubble';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { SlideCanvas, type SlideCanvasHandle } from './components/SlideCanvas';
import { Toolbar, type FitMode, type ThemeMode } from './components/Toolbar';
import { useMcpApp } from './hooks/useMcpApp';

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function getFolderShortName(fullPath: string): string {
  const clean = fullPath.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (parts.length >= 3) {
    return `${parts[parts.length - 2]} / ${parts[parts.length - 1]}`;
  }
  return parts[parts.length - 1] || fullPath;
}

interface EscalationTarget {
  kind: 'selection' | 'region';
  mode?: 'translate' | 'explain';
  selectedText?: string;
  rect?: NormalizedRect;
  cropPng?: string;
  fullPagePng?: string;
}

export function AppRoot() {
  const [workspacePath, setWorkspacePath] = useState<string>('');
  const [isInternalDefault, setIsInternalDefault] = useState(false);
  const [recentWorkspaces, setRecentWorkspaces] = useState<string[]>([]);
  const [pickingFolder, setPickingFolder] = useState(false);
  const [files, setFiles] = useState<SlideFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [activeFile, setActiveFile] = useState<SlideFileEntry | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [customScale, setCustomScale] = useState(1.2);
  const [computedScale, setComputedScale] = useState(1.0);
  const [snipMode, setSnipMode] = useState(false);
  const [clickToFlip, setClickToFlip] = useState(true);
  const [flashPageBadge, setFlashPageBadge] = useState(false);
  const [switchToast, setSwitchToast] = useState<string | null>(null);

  const [highlights, setHighlights] = useState<SlideHighlight[]>([]);
  const [config, setConfig] = useState<SlideTutorConfigPayload | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('fast-llm');

  const [quickBubble, setQuickBubble] = useState<QuickBubbleState | null>(null);
  const [bubblePinned, setBubblePinned] = useState(false);
  const [agentProgress, setAgentProgress] = useState<AgentProgressState | null>(null);
  const escalationRef = useRef<EscalationTarget | null>(null);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [glossaryBusy, setGlossaryBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem('slide-tutor-theme-mode');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore storage restriction
    }
    return 'system';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', themeMode);
    }
    try {
      window.localStorage.setItem('slide-tutor-theme-mode', themeMode);
    } catch {
      // ignore storage restriction
    }
  }, [themeMode]);

  const canvasRef = useRef<SlideCanvasHandle | null>(null);
  const pendingNavRef = useRef<OpenSlideReaderPayload | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const openSeqRef = useRef(0);

  const handleHostNavigate = useCallback((payload: OpenSlideReaderPayload) => {
    pendingNavRef.current = payload;
    if (payload.workspacePath) {
      setWorkspacePath(payload.workspacePath);
    }
  }, []);

  const { connected, caps, connectError, callTool, sendMessage, updateModelContext } =
    useMcpApp(handleHostNavigate);

  const hasFastLlm = Boolean(config?.fastLlm && config.fastLlm.provider !== 'disabled');

  const activeFileIndex = useMemo(() => {
    if (!activeFile) return -1;
    return files.findIndex((f) => f.fileHash === activeFile.fileHash);
  }, [files, activeFile]);

  const showToast = useCallback((msg: string) => {
    setSwitchToast(msg);
    setTimeout(() => {
      setSwitchToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const cycleThemeMode = useCallback(() => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'system' ? 'light' : prev === 'light' ? 'dark' : 'system';
      const label = next === 'light' ? '浅色模式' : next === 'dark' ? '深色模式' : '跟随系统';
      showToast(`外观已切换为：${label}`);
      return next;
    });
  }, [showToast]);

  const loadConfig = useCallback(
    async (ws?: string, lite = false) => {
      try {
        const res = await callTool<SlideTutorConfigPayload>('app_get_config', {
          workspacePath: ws || workspacePath || undefined,
          lite,
        });
        setConfig((prev) => {
          if (lite && prev && prev.workspacePath === res.workspacePath) {
            return {
              ...res,
              prompts: res.prompts.length > 0 ? res.prompts : prev.prompts,
              allLibraries: res.allLibraries.length > 0 ? res.allLibraries : prev.allLibraries,
              availableLibraries:
                res.availableLibraries.length > 0 ? res.availableLibraries : prev.availableLibraries,
            };
          }
          return res;
        });
        if (!workspacePath && res.workspacePath) {
          setWorkspacePath(res.workspacePath);
        }
      } catch (e) {
        console.error('[SlideTutor] failed to load config:', e);
      }
    },
    [callTool, workspacePath]
  );

  const loadFiles = useCallback(
    async (
      ws?: string,
      refresh = false
    ): Promise<{ files: SlideFileEntry[]; readingState?: ReadingState | null }> => {
      setFilesLoading(true);
      setErrorBanner(null);
      try {
        const res = await callTool<{
          workspacePath: string;
          isInternalDefault?: boolean;
          recentWorkspaces?: string[];
          readingState?: ReadingState | null;
          files: SlideFileEntry[];
        }>('app_list_files', {
          workspacePath: ws || workspacePath || undefined,
          refresh,
        });
        if (res.workspacePath) setWorkspacePath(res.workspacePath);
        setIsInternalDefault(Boolean(res.isInternalDefault));
        if (Array.isArray(res.recentWorkspaces)) {
          setRecentWorkspaces(res.recentWorkspaces);
        }
        const list = res.files || [];
        setFiles(list);
        return { files: list, readingState: res.readingState };
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
        return { files: [] };
      } finally {
        setFilesLoading(false);
      }
    },
    [callTool, workspacePath]
  );

  const openFile = useCallback(
    async (file: SlideFileEntry, targetPage = 1, wsOverride?: string) => {
      const seq = ++openSeqRef.current;
      setErrorBanner(null);
      setQuickBubble(null);
      setActiveFile(file);
      setBusyLabel(file.kind === 'pdf' ? '正在极速加载 PDF…' : 'WPS 正在生成高保真视图…');

      try {
        const ws = wsOverride || workspacePath || undefined;

        // Fetch highlights concurrently while preparing PDF + chunk 0
        const hlPromise = callTool<{ highlights: SlideHighlight[] }>('app_get_highlights', {
          workspacePath: ws,
          fileHash: file.fileHash,
        }).catch(() => ({ highlights: [] as SlideHighlight[] }));

        const prep = await callTool<PreparedDocumentInfo>('app_prepare_document', {
          workspacePath: ws,
          filePath: file.relativePath,
          fileHash: file.fileHash,
        });
        if (seq !== openSeqRef.current) return;

        const chunks: Uint8Array[] = new Array(prep.totalChunks);
        const pendingIndices: number[] = [];

        if (prep.firstChunkBase64) {
          chunks[0] = base64ToUint8Array(prep.firstChunkBase64);
          for (let i = 1; i < prep.totalChunks; i++) pendingIndices.push(i);
        } else {
          for (let i = 0; i < prep.totalChunks; i++) pendingIndices.push(i);
        }

        if (pendingIndices.length > 0) {
          setBusyLabel(`并发加载课件 (${prep.totalChunks} 分片)…`);
          const CONCURRENCY = Math.min(6, pendingIndices.length);
          let cursor = 0;
          const worker = async () => {
            while (cursor < pendingIndices.length) {
              if (seq !== openSeqRef.current) return;
              const idx = pendingIndices[cursor++];
              const chunk = await callTool<{ base64: string }>('app_get_pdf_chunk', {
                workspacePath: ws,
                filePath: file.relativePath,
                fileHash: file.fileHash,
                chunkIndex: idx,
                chunkSize: prep.chunkSize,
              });
              chunks[idx] = base64ToUint8Array(chunk.base64);
            }
          };
          await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
        }
        if (seq !== openSeqRef.current) return;

        let totalLen = 0;
        for (const c of chunks) totalLen += c.length;
        const merged = new Uint8Array(totalLen);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.length;
        }

        if (pdfDocRef.current) {
          try {
            await pdfDocRef.current.destroy();
          } catch {
            // ignore
          }
        }

        const doc = await pdfjsLib.getDocument({ data: merged }).promise;
        if (seq !== openSeqRef.current) {
          doc.destroy().catch(() => {});
          return;
        }
        pdfDocRef.current = doc;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        const clamped = Math.max(1, Math.min(doc.numPages, targetPage));
        setPage(clamped);

        // Auto-collapse drawer once a slide is open so the slide stays dead-center
        setDrawerOpen(false);

        const hlRes = await hlPromise;
        if (seq === openSeqRef.current) {
          setHighlights(hlRes.highlights || []);
        }
      } catch (e) {
        if (seq === openSeqRef.current) {
          setErrorBanner(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (seq === openSeqRef.current) {
          setBusyLabel(null);
        }
      }
    },
    [callTool, workspacePath]
  );

  const handleCloseSlide = useCallback(async () => {
    openSeqRef.current++;
    if (pdfDocRef.current) {
      try {
        await pdfDocRef.current.destroy();
      } catch {
        // ignore
      }
      pdfDocRef.current = null;
    }
    setPdfDoc(null);
    setActiveFile(null);
    setNumPages(0);
    setPage(1);
    setHighlights([]);
    setQuickBubble(null);
    setSnipMode(false);
    setDrawerOpen(true);

    if (workspacePath) {
      callTool('app_clear_reading_state', { workspacePath }).catch(() => {});
    }
  }, [workspacePath, callTool]);

  const handleSwitchFile = useCallback(
    async (delta: -1 | 1) => {
      if (files.length === 0) return;
      const nextIdx = activeFileIndex === -1 ? 0 : activeFileIndex + delta;
      if (nextIdx < 0 || nextIdx >= files.length) {
        showToast(delta < 0 ? '已经是第一份课件' : '已经是最后一份课件');
        return;
      }
      const nextFile = files[nextIdx];
      showToast(`切换至：${nextFile.name}`);
      await openFile(nextFile, 1);
    },
    [files, activeFileIndex, openFile, showToast]
  );

  // Persist current reading position whenever file/page changes (syncs global <-> aux_pane)
  useEffect(() => {
    if (!connected || !activeFile || !workspacePath || page < 1) return;
    const t = setTimeout(() => {
      callTool('app_save_reading_state', {
        workspacePath,
        relativePath: activeFile.relativePath,
        page,
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [connected, activeFile, workspacePath, page, callTool]);

  const handlePickFolder = useCallback(async () => {
    setPickingFolder(true);
    setErrorBanner(null);
    try {
      const res = await callTool<{
        cancelled?: boolean;
        folderPath?: string;
        recentWorkspaces?: string[];
      }>('app_pick_folder', {
        initialDirectory: !isInternalDefault && workspacePath ? workspacePath : undefined,
      });

      if (Array.isArray(res.recentWorkspaces)) {
        setRecentWorkspaces(res.recentWorkspaces);
      }
      if (!res.cancelled && res.folderPath) {
        // Reset current slide when switching to a different course folder
        if (pdfDocRef.current) {
          try {
            await pdfDocRef.current.destroy();
          } catch {
            // ignore
          }
          pdfDocRef.current = null;
        }
        setPdfDoc(null);
        setActiveFile(null);
        setNumPages(0);
        setHighlights([]);
        setQuickBubble(null);

        setWorkspacePath(res.folderPath);
        setIsInternalDefault(false);
        const [{ files: list }] = await Promise.all([
          loadFiles(res.folderPath, true),
          loadConfig(res.folderPath, true),
        ]);
        if (list.length > 0) {
          setDrawerOpen(true);
        }
      }
    } catch (e) {
      setErrorBanner(e instanceof Error ? e.message : String(e));
    } finally {
      setPickingFolder(false);
    }
  }, [callTool, isInternalDefault, workspacePath, loadFiles, loadConfig]);

  const handleRemoveRecentWorkspace = useCallback(
    async (ws: string) => {
      try {
        const res = await callTool<{ recentWorkspaces?: string[] }>(
          'app_remove_recent_workspace',
          { workspacePath: ws }
        );
        if (Array.isArray(res.recentWorkspaces)) {
          setRecentWorkspaces(res.recentWorkspaces);
        }
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      }
    },
    [callTool]
  );

  // Initial load on connect: parallelize file scan + lite config, and start opening slide immediately
  useEffect(() => {
    if (!connected) return;
    (async () => {
      const pending = pendingNavRef.current;
      const ws = pending?.workspacePath;
      const filesPromise = loadFiles(ws);
      void loadConfig(ws, true);
      const { files: list, readingState } = await filesPromise;

      if (pending?.filePath) {
        const normTarget = pending.filePath.replace(/\\/g, '/').toLowerCase();
        const match =
          list.find((f) => f.relativePath.toLowerCase() === normTarget) ||
          list.find((f) => f.name.toLowerCase() === normTarget.split('/').pop());
        if (match) {
          await openFile(match, pending.page || 1, ws);
        }
        pendingNavRef.current = null;
      } else if (readingState?.relativePath) {
        const match = list.find((f) => f.relativePath === readingState.relativePath);
        if (match) {
          await openFile(match, readingState.page || 1, ws);
        }
      } else if (list.length === 1) {
        await openFile(list[0], 1, ws);
      }
    })();
  }, [connected]);

  // React to subsequent Agent-driven navigation calls (open_slide_reader)
  useEffect(() => {
    const timer = setInterval(() => {
      const pending = pendingNavRef.current;
      if (!pending || !connected) return;
      pendingNavRef.current = null;

      (async () => {
        const ws = pending.workspacePath || workspacePath;
        const list =
          pending.workspacePath && pending.workspacePath !== workspacePath
            ? (await loadFiles(pending.workspacePath)).files
            : files;

        if (pending.workspacePath && pending.workspacePath !== workspacePath) {
          await loadConfig(pending.workspacePath);
        }

        if (pending.filePath) {
          const norm = pending.filePath.replace(/\\/g, '/').toLowerCase();
          const target =
            list.find((f) => f.relativePath.toLowerCase() === norm) ||
            list.find((f) => f.name.toLowerCase() === norm.split('/').pop());

          if (target) {
            if (activeFile?.fileHash === target.fileHash && pdfDoc) {
              const clamped = Math.max(1, Math.min(pdfDoc.numPages, pending.page || 1));
              setPage(clamped);
              setFlashPageBadge(true);
              setTimeout(() => setFlashPageBadge(false), 900);
            } else {
              await openFile(target, pending.page || 1, ws);
              setFlashPageBadge(true);
              setTimeout(() => setFlashPageBadge(false), 900);
            }
          }
        } else if (pending.page && pdfDoc) {
          const clamped = Math.max(1, Math.min(pdfDoc.numPages, pending.page));
          setPage(clamped);
          setFlashPageBadge(true);
          setTimeout(() => setFlashPageBadge(false), 900);
        }
      })();
    }, 250);

    return () => clearInterval(timer);
  }, [connected, workspacePath, files, activeFile, pdfDoc, loadFiles, loadConfig, openFile]);

  // Keyboard shortcuts: pages (←/→/Space/PgUp/PgDn) + decks (</>/[/]) + drawer (B)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && quickBubble) {
        setQuickBubble(null);
        return;
      }
      if (settingsOpen) return;

      if (e.key === '<' || (e.key === '[' && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        handleSwitchFile(-1);
        return;
      }
      if (e.key === '>' || (e.key === ']' && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        handleSwitchFile(1);
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
        if (numPages > 0) {
          e.preventDefault();
          setPage((p) => Math.min(numPages, p + 1));
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        if (numPages > 0) {
          e.preventDefault();
          setPage((p) => Math.max(1, p - 1));
        }
      } else if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey) {
        setDrawerOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [numPages, settingsOpen, quickBubble, handleSwitchFile]);

  // Poll real backend tool-callback progress ONLY for multimodal captures & course overviews
  const shouldPollAgent = Boolean(
    agentProgress &&
      agentProgress.captureId &&
      (agentProgress.phase === 'waiting_context' || agentProgress.phase === 'overview_running')
  );

  useEffect(() => {
    if (!shouldPollAgent || !agentProgress?.captureId) return;

    let cancelled = false;
    const captureId = agentProgress.captureId;
    const isOverview = agentProgress.phase === 'overview_running';
    const maxWaitMs = isOverview ? 5 * 60 * 1000 : 45_000;

    const timer = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await callTool<{
          phase: 'waiting_context' | 'context_loaded' | 'overview_running' | 'done';
          elapsedMs: number;
          label?: string;
          detail?: string;
        }>('app_get_agent_progress', { captureId });
        if (cancelled) return;

        // Safety ceiling so a cancelled Agent turn never leaves a spinning bar forever
        if (
          (res.phase === 'waiting_context' || res.phase === 'overview_running') &&
          res.elapsedMs > maxWaitMs
        ) {
          clearInterval(timer);
          setAgentProgress((prev) =>
            prev && prev.captureId === captureId
              ? {
                  ...prev,
                  phase: 'sent',
                  detail: '请求已投递至左侧对话栏，请直接在左侧查看状态',
                  elapsedMs: res.elapsedMs,
                }
              : prev
          );
          return;
        }

        setAgentProgress((prev) => {
          if (!prev || prev.captureId !== captureId) return prev;
          return {
            ...prev,
            phase: res.phase,
            detail: res.detail || prev.detail,
            elapsedMs: res.elapsedMs,
          };
        });

        if (res.phase === 'context_loaded' || res.phase === 'done') {
          clearInterval(timer);
          if (res.phase === 'done') {
            loadConfig().catch(() => {});
            try {
              const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              if (AudioCtx) {
                const ctx = new AudioCtx();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(660, ctx.currentTime);
                osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
                gain.gain.setValueAtTime(0.05, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.23);
                setTimeout(() => ctx.close().catch(() => {}), 350);
              }
            } catch {
              // Audio optional
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, isOverview ? 1000 : 700);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [shouldPollAgent, agentProgress?.captureId, callTool, loadConfig]);

  // Auto-dismiss completed/confirmed receipt cards cleanly after a few seconds
  useEffect(() => {
    if (!agentProgress) return;
    const isTerminal =
      agentProgress.phase === 'sent' ||
      agentProgress.phase === 'context_loaded' ||
      agentProgress.phase === 'done' ||
      agentProgress.phase === 'attached';
    if (!isTerminal) return;

    const delayMs =
      agentProgress.phase === 'sent' || agentProgress.phase === 'attached' ? 4500 : 6000;
    const targetId = agentProgress.captureId;
    const targetPhase = agentProgress.phase;
    const t = setTimeout(() => {
      setAgentProgress((prev) =>
        prev && prev.captureId === targetId && prev.phase === targetPhase ? null : prev
      );
    }, delayMs);
    return () => clearTimeout(t);
  }, [agentProgress?.captureId, agentProgress?.phase]);

  const dispatchCaptureAction = useCallback(
    async (opts: {
      kind: 'selection' | 'region' | 'page';
      templateKey: PromptTemplateKey;
      sendMode: 'send' | 'attach';
      selectedText?: string;
      customQuestion?: string;
      rect?: NormalizedRect;
      cropPngBase64?: string;
      fullPagePngBase64?: string;
    }) => {
      if (!activeFile) return;
      setBusyLabel('正在发送给智能体…');
      setErrorBanner(null);
      try {
        const res = await callTool<{
          captureId: string;
          captureUri: string;
          renderedPrompt: string;
          shortContext: string;
          expectsToolCallback?: boolean;
          actionLabel?: string;
        }>('app_save_capture', {
          workspacePath: workspacePath || undefined,
          filePath: activeFile.relativePath,
          page,
          kind: opts.kind,
          templateKey: opts.templateKey,
          selectedText: opts.selectedText,
          customQuestion: opts.customQuestion,
          rect: opts.rect,
          cropPngBase64: opts.cropPngBase64,
          fullPagePngBase64: opts.fullPagePngBase64,
        });

        if (opts.sendMode === 'send' && caps.message) {
          const actionLabel =
            res.actionLabel || (opts.customQuestion ? `追问（P.${page}）` : `深度讲解（P.${page}）`);
          const qPreview = opts.customQuestion?.trim()
            ? `「${opts.customQuestion.trim().slice(0, 34)}${opts.customQuestion.trim().length > 34 ? '…' : ''}」· `
            : '';

          if (res.expectsToolCallback) {
            setAgentProgress({
              captureId: res.captureId,
              phase: 'waiting_context',
              label: actionLabel,
              detail: `${qPreview}等待智能体拉取高清截图与上下文…`,
              elapsedMs: 0,
            });
          } else {
            // Pure-text fast path: single-turn direct answer with zero tool callback
            setAgentProgress({
              captureId: res.captureId,
              phase: 'sent',
              label: actionLabel,
              detail: `${qPreview}语境与术语表已随附，请在左侧对话栏查看实时回复`,
              elapsedMs: 0,
            });
          }
          await sendMessage(res.renderedPrompt);
        } else if (caps.updateModelContext) {
          await updateModelContext(res.shortContext, {
            uri: res.captureUri,
            name: `${activeFile.name} P.${page}`,
            description: `Slide Tutor capture (${opts.kind})`,
          });
          setAgentProgress({
            captureId: `attach_${Date.now().toString(36)}`,
            phase: 'attached',
            label: '已挂入左侧输入框',
            elapsedMs: 0,
          });
        }
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      } finally {
        setBusyLabel(null);
      }
    },
    [activeFile, page, workspacePath, callTool, caps, sendMessage, updateModelContext]
  );

  const runInReaderFastAction = useCallback(
    async (opts: {
      mode: 'translate' | 'explain';
      kind: 'selection' | 'region';
      pos: { x: number; y: number };
      selectedText?: string;
      rect?: NormalizedRect;
      cropPng?: string;
      fullPagePng?: string;
    }) => {
      if (!activeFile) return;
      escalationRef.current = {
        kind: opts.kind,
        mode: opts.mode,
        selectedText: opts.selectedText,
        rect: opts.rect,
        cropPng: opts.cropPng,
        fullPagePng: opts.fullPagePng,
      };
      setQuickBubble({
        x: opts.pos.x,
        y: opts.pos.y,
        title: opts.mode === 'translate' ? '极速翻译' : '快速解读',
        loading: true,
        text: '',
        canEscalate: caps.message,
      });

      try {
        const res = await callTool<{
          ok: boolean;
          text: string;
          latencyMs: number;
          modelUsed: string;
          error?: string;
          errorCode?: 'vision_unsupported' | 'not_configured' | 'api_error';
        }>('app_fast_translate', {
          workspacePath: workspacePath || undefined,
          filePath: activeFile.relativePath,
          page,
          mode: opts.mode,
          kind: opts.kind,
          selectedText: opts.selectedText,
          cropPngBase64: opts.cropPng,
        });

        setQuickBubble((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                text: res.text || '',
                error: res.ok ? undefined : res.error || '极速翻译失败',
                errorCode: res.ok ? undefined : res.errorCode,
                latencyMs: res.latencyMs,
                modelUsed: res.modelUsed,
              }
            : null
        );
      } catch (e) {
        setQuickBubble((prev) =>
          prev
            ? {
                ...prev,
                loading: false,
                error: e instanceof Error ? e.message : String(e),
              }
            : null
        );
      }
    },
    [activeFile, workspacePath, page, caps.message, callTool]
  );

  const handleCourseOverview = useCallback(
    async (incrementalOnly = false) => {
      if (!caps.message) return;
      setGlossaryBusy(true);
      setBusyLabel(incrementalOnly ? '正在增量更新热词库…' : '正在启动全课通读…');
      try {
        const res = await callTool<{ renderedPrompt: string; taskId?: string }>(
          'app_render_course_overview',
          {
            workspacePath: workspacePath || undefined,
            incrementalOnly,
          }
        );
        await loadConfig();
        setAgentProgress({
          captureId: res.taskId || `overview_${Date.now().toString(36)}`,
          phase: 'overview_running',
          label: incrementalOnly
            ? '增量通读新增课件并更新热词库'
            : '通读全课大纲并生成热词库',
          detail: '已发送给左侧智能体，等待开始读取课件大纲…',
          elapsedMs: 0,
        });
        await sendMessage(res.renderedPrompt);
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      } finally {
        setBusyLabel(null);
        setGlossaryBusy(false);
      }
    },
    [caps.message, callTool, sendMessage, workspacePath, loadConfig]
  );

  const handleFastGenerateGlossary = useCallback(
    async (incrementalOnly = false) => {
      setGlossaryBusy(true);
      setErrorBanner(null);
      setBusyLabel(incrementalOnly ? '极速增量更新热词库…' : '极速通读大纲生成热词库…');
      try {
        const res = await callTool<{
          ok: boolean;
          addedCount?: number;
          totalCount?: number;
          latencyMs?: number;
          error?: string;
        }>('app_fast_generate_glossary', {
          workspacePath: workspacePath || undefined,
          incrementalOnly,
        });
        if (!res.ok) {
          setErrorBanner(res.error || '极速生成热词库失败');
        } else {
          await loadConfig();
          const sec = res.latencyMs ? ` (${(res.latencyMs / 1000).toFixed(1)}s)` : '';
          showToast(
            `✓ 热词库已更新：本次提取 ${res.addedCount ?? 0} 词，共 ${res.totalCount ?? 0} 词${sec}`
          );
        }
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      } finally {
        setBusyLabel(null);
        setGlossaryBusy(false);
      }
    },
    [callTool, workspacePath, loadConfig, showToast]
  );

  const handleAddHighlight = useCallback(
    async (color: HighlightColor, text: string, rects: NormalizedRect[]) => {
      if (!activeFile) return;
      try {
        const res = await callTool<{ highlight: SlideHighlight }>('app_add_highlight', {
          workspacePath: workspacePath || undefined,
          fileHash: activeFile.fileHash,
          relativePath: activeFile.relativePath,
          page,
          color,
          text,
          rects,
        });
        if (res.highlight) {
          setHighlights((prev) => [...prev, res.highlight]);
        }
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      }
    },
    [activeFile, page, workspacePath, callTool]
  );

  const handleUpdateHighlightColor = useCallback(
    async (id: string, color: HighlightColor) => {
      if (!activeFile) return;
      setHighlights((prev) => prev.map((h) => (h.id === id ? { ...h, color } : h)));
      try {
        await callTool('app_update_highlight_color', {
          workspacePath: workspacePath || undefined,
          fileHash: activeFile.fileHash,
          id,
          color,
        });
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      }
    },
    [activeFile, workspacePath, callTool]
  );

  const handleDeleteHighlight = useCallback(
    async (id: string) => {
      if (!activeFile) return;
      setHighlights((prev) => prev.filter((h) => h.id !== id));
      try {
        await callTool('app_delete_highlight', {
          workspacePath: workspacePath || undefined,
          fileHash: activeFile.fileHash,
          id,
        });
      } catch (e) {
        setErrorBanner(e instanceof Error ? e.message : String(e));
      }
    },
    [activeFile, workspacePath, callTool]
  );

  const openSettingsAt = useCallback(
    async (tab: SettingsTab) => {
      await loadConfig();
      setSettingsTab(tab);
      setSettingsOpen(true);
    },
    [loadConfig]
  );

  const activePresetName = config?.presets.find((p) => p.id === config.activePresetId)?.name;

  const isGlossaryGenerating =
    glossaryBusy || Boolean(agentProgress && agentProgress.phase === 'overview_running');

  return (
    <div
      className="st-root"
      onMouseDown={() => {
        if (!bubblePinned) setQuickBubble(null);
      }}
    >
      <Toolbar
        drawerOpen={drawerOpen}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        fileName={activeFile?.name || null}
        hasCourseFiles={!isInternalDefault && files.length > 0}
        onCloseSlide={handleCloseSlide}
        hasPrevFile={activeFileIndex > 0}
        hasNextFile={activeFileIndex >= 0 && activeFileIndex < files.length - 1}
        onSwitchFile={handleSwitchFile}
        page={page}
        numPages={numPages}
        onGoToPage={(p) => setPage(p)}
        fitMode={fitMode}
        scalePercent={computedScale * 100}
        onSetFitMode={(m) => setFitMode(m)}
        onZoomStep={(delta) => {
          setFitMode('custom');
          setCustomScale((prev) => Math.max(0.4, Math.min(3.0, Number((prev + delta).toFixed(2)))));
        }}
        snipMode={snipMode}
        onToggleSnipMode={() => setSnipMode((v) => !v)}
        clickToFlip={clickToFlip}
        onToggleClickToFlip={() => setClickToFlip((v) => !v)}
        onTranslatePage={async () => {
          const fullPng = await canvasRef.current?.captureCurrentPagePng();
          await dispatchCaptureAction({
            kind: 'page',
            templateKey: 'translate-page',
            sendMode: 'send',
            fullPagePngBase64: fullPng,
          });
        }}
        onExplainPage={async () => {
          const fullPng = await canvasRef.current?.captureCurrentPagePng();
          await dispatchCaptureAction({
            kind: 'page',
            templateKey: 'explain-region',
            sendMode: 'send',
            fullPagePngBase64: fullPng,
          });
        }}
        glossaryStatus={config?.glossaryStatus || null}
        glossaryBusy={isGlossaryGenerating}
        suggestedSharedLibrary={config?.suggestedSharedLibrary || null}
        onFastGenerateGlossary={(inc) => handleFastGenerateGlossary(inc)}
        onAgentGenerateGlossary={(inc) => handleCourseOverview(inc)}
        onUseSharedGlossary={async (lib) => {
          await callTool('app_set_glossary_source', {
            workspacePath: workspacePath || undefined,
            sourceLibId: lib.libId,
            alsoCopyPreset: true,
          });
          await loadConfig();
          showToast(`已共用「${lib.courseName}」热词库与学科预设`);
        }}
        onOpenGlossaryTab={() => openSettingsAt('glossary')}
        onOpenFastSettings={() => openSettingsAt('fast-llm')}
        onOpenSettings={() => openSettingsAt(hasFastLlm ? 'prompts' : 'fast-llm')}
        canMessage={caps.message}
        hasFastLlm={hasFastLlm}
        busyLabel={busyLabel}
        activePresetName={activePresetName}
        themeMode={themeMode}
        onCycleThemeMode={cycleThemeMode}
      />

      {(connectError || errorBanner) && (
        <div className="st-error-banner">
          <span className="st-error-banner-msg">
            <IconAlert size={14} />
            <span>{connectError || errorBanner}</span>
          </span>
          <button
            className="st-icon-btn"
            onClick={() => setErrorBanner(null)}
            aria-label="关闭错误提示"
          >
            <IconClose size={14} />
          </button>
        </div>
      )}

      {snipMode && (
        <div className="st-snip-banner">
          <IconCrop size={14} />
          <span>框选模式已开启：请在页面上拖拽框选公式、图表或表格（按 Esc 退出）</span>
        </div>
      )}

      {switchToast && <div className="st-floating-toast">{switchToast}</div>}

      <div className="st-main">
        <FileDrawer
          open={drawerOpen}
          floating={Boolean(pdfDoc)}
          onClose={() => setDrawerOpen(false)}
          workspacePath={workspacePath}
          isInternalDefault={isInternalDefault}
          recentWorkspaces={recentWorkspaces}
          files={files}
          activeFilePath={activeFile?.relativePath || null}
          loading={filesLoading}
          pickingFolder={pickingFolder}
          glossaryStatus={config?.glossaryStatus || null}
          glossaryBusy={isGlossaryGenerating}
          onSelectFile={(f) => openFile(f, 1)}
          onRefresh={() => loadFiles(undefined, true)}
          onPickFolder={handlePickFolder}
          onChangeWorkspace={async (newWs) => {
            if (pdfDocRef.current) {
              try {
                await pdfDocRef.current.destroy();
              } catch {
                // ignore
              }
              pdfDocRef.current = null;
            }
            setPdfDoc(null);
            setActiveFile(null);
            setNumPages(0);
            setHighlights([]);
            setQuickBubble(null);
            setWorkspacePath(newWs);
            setIsInternalDefault(false);
            await Promise.all([loadFiles(newWs, true), loadConfig(newWs, true)]);
          }}
          onRemoveRecentWorkspace={handleRemoveRecentWorkspace}
          onTriggerGlossary={() => {
            const st = config?.glossaryStatus?.status;
            if (st === 'ready') {
              openSettingsAt('glossary');
              return;
            }
            const inc = st === 'stale';
            if (hasFastLlm) {
              handleFastGenerateGlossary(inc);
            } else if (caps.message) {
              handleCourseOverview(inc);
            } else {
              openSettingsAt('fast-llm');
              showToast('请配置极速模型，或在右侧分屏中使用智能体生成热词库');
            }
          }}
        />

        <SlideCanvas
          ref={canvasRef}
          pdfDoc={pdfDoc}
          page={page}
          numPages={numPages}
          onGoToPage={(p) => setPage(p)}
          fitMode={fitMode}
          customScale={customScale}
          onComputedScaleChange={(s) => {
            setComputedScale(s);
            if (fitMode !== 'custom') setCustomScale(s);
          }}
          snipMode={snipMode}
          onExitSnipMode={() => setSnipMode(false)}
          clickToFlip={clickToFlip}
          hasOpenBubble={Boolean(quickBubble && !bubblePinned)}
          highlights={highlights}
          glossary={config?.glossary || []}
          hasFastLlm={hasFastLlm}
          canMessage={caps.message}
          canContext={caps.updateModelContext}
          onFastText={(mode, text, pos) => {
            runInReaderFastAction({ mode, kind: 'selection', selectedText: text, pos });
          }}
          onFastRegion={(mode, rect, cropPng, fullPagePng, pos, extractedText) => {
            runInReaderFastAction({
              mode,
              kind: 'region',
              rect,
              cropPng,
              fullPagePng,
              pos,
              selectedText: extractedText,
            });
          }}
          onOpenFastSettings={() => openSettingsAt('fast-llm')}
          onActionText={(action, text, fullPng, customQuestion) => {
            dispatchCaptureAction({
              kind: 'selection',
              templateKey:
                action === 'explain' || action === 'ask'
                  ? 'explain-selection'
                  : 'translate-selection',
              sendMode: action === 'attach' ? 'attach' : 'send',
              selectedText: text,
              customQuestion,
              fullPagePngBase64: fullPng,
            });
          }}
          onActionRegion={(action, rect, cropPng, fullPagePng, customQuestion, extractedText) => {
            dispatchCaptureAction({
              kind: 'region',
              templateKey:
                action === 'explain' || action === 'ask' ? 'explain-region' : 'translate-region',
              sendMode: action === 'attach' ? 'attach' : 'send',
              selectedText: extractedText,
              rect,
              cropPngBase64: cropPng,
              fullPagePngBase64: fullPagePng,
              customQuestion,
            });
          }}
          onAddHighlight={handleAddHighlight}
          onUpdateHighlightColor={handleUpdateHighlightColor}
          onDeleteHighlight={handleDeleteHighlight}
          onZoomStep={(delta) => {
            setFitMode('custom');
            setCustomScale((prev) => Math.max(0.4, Math.min(3.0, Number((prev + delta).toFixed(2)))));
          }}
          onPickFolder={handlePickFolder}
          pickingFolder={pickingFolder}
          hasFiles={files.length > 0}
          flashPageBadge={flashPageBadge}
        />
      </div>

      <QuickBubble
        bubble={quickBubble}
        pinned={bubblePinned}
        onTogglePin={() => setBubblePinned((v) => !v)}
        onClose={() => setQuickBubble(null)}
        onOpenFastSettings={() => {
          setQuickBubble(null);
          openSettingsAt('fast-llm');
        }}
        onEscalateToAgent={async () => {
          const target = escalationRef.current;
          setQuickBubble(null);
          if (!target) return;
          if (target.kind === 'region') {
            const fullPng = target.fullPagePng || (await canvasRef.current?.captureCurrentPagePng());
            const isVisionFallbackTranslate =
              quickBubble?.errorCode === 'vision_unsupported' && target.mode === 'translate';
            await dispatchCaptureAction({
              kind: 'region',
              templateKey: isVisionFallbackTranslate ? 'translate-region' : 'explain-region',
              sendMode: 'send',
              selectedText: target.selectedText,
              rect: target.rect,
              cropPngBase64: target.cropPng,
              fullPagePngBase64: fullPng,
            });
          } else {
            await dispatchCaptureAction({
              kind: 'selection',
              templateKey: 'explain-selection',
              sendMode: 'send',
              selectedText: target.selectedText,
            });
          }
        }}
      />

      <AgentProgressBar progress={agentProgress} onDismiss={() => setAgentProgress(null)} />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        config={config}
        canMessage={caps.message}
        hasFastLlm={hasFastLlm}
        onClose={() => setSettingsOpen(false)}
        onSavePrompt={async (key, content) => {
          await callTool('app_save_prompt', { key, content });
          await loadConfig();
        }}
        onResetPrompt={async (key) => {
          await callTool('app_reset_prompt', { key });
          await loadConfig();
        }}
        onSavePresets={async (activePresetId: string, presets: SubjectPreset[]) => {
          await callTool('app_save_presets', {
            workspacePath: workspacePath || undefined,
            activePresetId,
            presets,
          });
          await loadConfig();
        }}
        onSaveGlossary={async (entries: GlossaryEntry[]) => {
          await callTool('app_save_glossary', {
            workspacePath: workspacePath || undefined,
            entries,
          });
          await loadConfig();
        }}
        onSetGlossarySource={async (sourceLibId: string | null) => {
          await callTool('app_set_glossary_source', {
            workspacePath: workspacePath || undefined,
            sourceLibId,
            alsoCopyPreset: false,
          });
          await loadConfig();
        }}
        onPickStorageRoot={async () => {
          await callTool('app_pick_storage_root', {});
          await loadConfig();
        }}
        onRevealInExplorer={async (targetPath: string) => {
          await callTool('app_reveal_in_explorer', { targetPath });
        }}
        onLoadLibraryGlossary={async (libId: string) => {
          return callTool<{ entries: GlossaryEntry[]; filePath: string }>(
            'app_get_library_glossary',
            { libId }
          );
        }}
        onSaveLibraryGlossary={async (libId: string, entries: GlossaryEntry[]) => {
          await callTool('app_save_library_glossary', { libId, entries });
          await loadConfig();
        }}
        onMergeLibraryGlossary={async (sourceLibId: string) => {
          const res = await callTool<{ added: number; total: number }>(
            'app_merge_library_glossary',
            { workspacePath: workspacePath || undefined, sourceLibId }
          );
          await loadConfig();
          return res;
        }}
        onDeleteLibraryGlossary={async (libId: string) => {
          await callTool('app_delete_library_glossary', { libId });
          await loadConfig();
        }}
        onSaveFastLlm={async (fastCfg: FastLlmConfig) => {
          await callTool('app_save_fast_llm', fastCfg as unknown as Record<string, unknown>);
          await loadConfig();
        }}
        onTestFastLlm={async (fastCfg: FastLlmConfig) => {
          return callTool<{ ok: boolean; text: string; latencyMs: number; error?: string }>(
            'app_test_fast_llm',
            fastCfg as unknown as Record<string, unknown>
          );
        }}
        onAutoGenerateGlossary={(inc) => handleCourseOverview(inc)}
        onFastGenerateGlossary={(inc) => handleFastGenerateGlossary(inc)}
        themeMode={themeMode}
        onChangeThemeMode={(mode) => setThemeMode(mode)}
      />
    </div>
  );
}
