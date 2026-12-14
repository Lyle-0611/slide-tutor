import React, { useMemo, useState } from 'react';
import type { GlossaryStatusInfo, SlideFileEntry } from '../../shared/types';

interface FileDrawerProps {
  open: boolean;
  floating: boolean;
  onClose: () => void;
  workspacePath: string;
  isInternalDefault: boolean;
  recentWorkspaces: string[];
  files: SlideFileEntry[];
  activeFilePath: string | null;
  loading: boolean;
  pickingFolder: boolean;
  glossaryStatus: GlossaryStatusInfo | null;
  glossaryBusy: boolean;
  onSelectFile: (file: SlideFileEntry) => void;
  onRefresh: () => void;
  onPickFolder: () => void;
  onChangeWorkspace: (newPath: string) => void;
  onRemoveRecentWorkspace: (ws: string) => void;
  onTriggerGlossary: () => void;
}

const COURSE_PALETTE = [
  { dot: '#2563eb', bg: 'rgba(37, 99, 235, 0.10)', border: 'rgba(37, 99, 235, 0.28)' },
  { dot: '#059669', bg: 'rgba(5, 150, 105, 0.10)', border: 'rgba(5, 150, 105, 0.28)' },
  { dot: '#d97706', bg: 'rgba(217, 119, 6, 0.10)', border: 'rgba(217, 119, 6, 0.28)' },
  { dot: '#7c3aed', bg: 'rgba(124, 58, 237, 0.10)', border: 'rgba(124, 58, 237, 0.28)' },
  { dot: '#db2777', bg: 'rgba(219, 39, 119, 0.10)', border: 'rgba(219, 39, 119, 0.28)' },
  { dot: '#0891b2', bg: 'rgba(8, 145, 178, 0.10)', border: 'rgba(8, 145, 178, 0.28)' },
  { dot: '#ea580c', bg: 'rgba(234, 88, 12, 0.10)', border: 'rgba(234, 88, 12, 0.28)' },
  { dot: '#4f46e5', bg: 'rgba(79, 70, 229, 0.10)', border: 'rgba(79, 70, 229, 0.28)' },
];

function getCourseAccent(fullPath: string) {
  const norm = fullPath.toLowerCase().replace(/[\\/]+$/, '');
  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return COURSE_PALETTE[hash % COURSE_PALETTE.length];
}

function getFolderDisplayParts(fullPath: string): { title: string; parentPath: string } {
  const clean = fullPath.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 1) {
    return { title: clean, parentPath: '' };
  }
  if (parts.length === 2) {
    return { title: parts[1], parentPath: `${parts[0]}\\` };
  }
  const leaf = parts[parts.length - 1];
  const parent = parts[parts.length - 2];
  const grandParent = parts.slice(0, -2).join('\\');
  return {
    title: `${parent} / ${leaf}`,
    parentPath: grandParent ? `${grandParent}\\${parent}` : parent,
  };
}

export function FileDrawer({
  open,
  floating,
  onClose,
  workspacePath,
  isInternalDefault,
  recentWorkspaces,
  files,
  activeFilePath,
  loading,
  pickingFolder,
  glossaryStatus,
  glossaryBusy,
  onSelectFile,
  onRefresh,
  onPickFolder,
  onChangeWorkspace,
  onRemoveRecentWorkspace,
  onTriggerGlossary,
}: FileDrawerProps) {
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(workspacePath);
  const [filter, setFilter] = useState('');

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? files.filter(
          (f) => f.name.toLowerCase().includes(q) || f.relativePath.toLowerCase().includes(q)
        )
      : files;

    const map = new Map<string, SlideFileEntry[]>();
    for (const f of filtered) {
      const key = f.folder || '根目录';
      const arr = map.get(key) || [];
      arr.push(f);
      map.set(key, arr);
    }
    return Array.from(map.entries());
  }, [files, filter]);

  const recentColors = useMemo(() => {
    const used = new Set<number>();
    const map = new Map<string, (typeof COURSE_PALETTE)[number]>();
    for (const ws of recentWorkspaces) {
      const norm = ws.toLowerCase().replace(/[\\/]+$/, '');
      let hash = 0;
      for (let i = 0; i < norm.length; i++) {
        hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
      }
      let idx = hash % COURSE_PALETTE.length;
      while (used.has(idx) && used.size < COURSE_PALETTE.length) {
        idx = (idx + 1) % COURSE_PALETTE.length;
      }
      used.add(idx);
      map.set(ws, COURSE_PALETTE[idx]);
    }
    return map;
  }, [recentWorkspaces]);

  if (!open) return null;

  return (
    <>
      {floating && <div className="st-drawer-scrim" onMouseDown={onClose} />}
      <aside className={`st-drawer ${floating ? 'is-floating' : ''}`}>
      <div className="st-drawer-header">
        <span className="st-drawer-title">课程课件 ({files.length})</span>
        <div className="st-drawer-actions">
          <button
            className="st-icon-btn"
            title="刷新当前文件夹"
            onClick={onRefresh}
            disabled={loading}
          >
            ↻
          </button>
          <button
            className="st-icon-btn"
            title="手动输入文件夹路径"
            onClick={() => {
              setPathDraft(isInternalDefault ? '' : workspacePath);
              setEditingPath((v) => !v);
            }}
          >
            ✎
          </button>
        </div>
      </div>

      <div className="st-drawer-folder-bar">
        <button
          className="st-btn st-btn-primary st-full-btn"
          onClick={onPickFolder}
          disabled={pickingFolder}
          title="打开系统资源管理器直接选择课件文件夹"
        >
          {pickingFolder ? '正在打开文件夹选择框…' : '📁 选择课件文件夹'}
        </button>
      </div>

      {editingPath ? (
        <form
          className="st-ws-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (pathDraft.trim()) {
              onChangeWorkspace(pathDraft.trim());
              setEditingPath(false);
            }
          }}
        >
          <input
            className="st-input"
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            placeholder="也可粘贴目录路径，回车确认..."
          />
          <button className="st-btn st-btn-primary" type="submit">
            确定
          </button>
        </form>
      ) : (
        <div className="st-ws-path" title={workspacePath}>
          {isInternalDefault ? '尚未选择课程文件夹' : workspacePath}
        </div>
      )}

      {recentWorkspaces.length > 0 && (
        <div className="st-recent-section">
          <div className="st-section-label">最近打开的课程</div>
          <div className="st-recent-list">
            {recentWorkspaces.map((ws) => {
              const isCurrent =
                ws.toLowerCase().replace(/[\\/]+$/, '') ===
                workspacePath.toLowerCase().replace(/[\\/]+$/, '');
              const accent = recentColors.get(ws) || getCourseAccent(ws);
              const { title, parentPath } = getFolderDisplayParts(ws);
              return (
                <div
                  key={ws}
                  className={`st-recent-item ${isCurrent ? 'is-current' : ''}`}
                  style={{
                    backgroundColor: isCurrent ? accent.bg : undefined,
                    borderColor: isCurrent ? accent.border : 'transparent',
                    borderLeftColor: accent.dot,
                    borderLeftWidth: '3px',
                  }}
                >
                  <button
                    className="st-recent-btn"
                    title={ws}
                    onClick={() => onChangeWorkspace(ws)}
                  >
                    <span
                      className="st-recent-dot"
                      style={{ backgroundColor: accent.dot }}
                      aria-hidden="true"
                    />
                    <span className="st-recent-meta">
                      <span className="st-recent-name">{title}</span>
                      {parentPath && <span className="st-recent-parent">{parentPath}</span>}
                    </span>
                  </button>
                  <button
                    className="st-recent-del"
                    title="从最近记录移除"
                    onClick={() => onRemoveRecentWorkspace(ws)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {files.length > 0 && (
        <div className="st-drawer-controls">
          <input
            className="st-input"
            placeholder="筛选课件名称..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button
            className={`st-btn st-full-btn ${
              glossaryStatus?.status === 'ready'
                ? 'st-glossary-btn is-ready'
                : glossaryStatus?.status === 'stale'
                  ? 'st-glossary-btn is-stale'
                  : 'st-btn-accent'
            }`}
            onClick={onTriggerGlossary}
            disabled={glossaryBusy}
            title="通读课件大纲，自动归类学科并生成/更新本课热词库"
          >
            {glossaryBusy
              ? '⏳ 正在生成热词库…'
              : glossaryStatus?.status === 'stale'
                ? `↻ 增量更新热词库 (+${glossaryStatus.changedFileCount}讲)`
                : glossaryStatus?.status === 'ready'
                  ? `✓ 热词库已生成 (${glossaryStatus.termCount}词)`
                  : '✦ 通读全课 & 生成热词库'}
          </button>
        </div>
      )}

      <div className="st-file-list">
        {loading && files.length === 0 ? (
          <div className="st-empty-hint">正在扫描课程课件…</div>
        ) : grouped.length === 0 ? (
          <div className="st-empty-hint">
            当前目录未发现 PPTX / PPT / PDF 课件。
            <br />
            点击上方「选择课件文件夹」自由浏览并切换目录。
          </div>
        ) : (
          grouped.map(([folder, items]) => (
            <div key={folder} className="st-folder-group">
              {grouped.length > 1 && <div className="st-folder-name">{folder}</div>}
              {items.map((file) => {
                const isActive = activeFilePath === file.relativePath;
                return (
                  <button
                    key={file.fileHash}
                    className={`st-file-item ${isActive ? 'is-active' : ''}`}
                    onClick={() => onSelectFile(file)}
                    title={file.relativePath}
                  >
                    <span className={`st-kind-tag is-${file.kind}`}>
                      {file.kind.toUpperCase()}
                    </span>
                    <span className="st-file-name">{file.name}</span>
                    {typeof file.pageCount === 'number' && file.pageCount > 0 && (
                      <span className="st-page-count">{file.pageCount}p</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </aside>
    </>
  );
}
