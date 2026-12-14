import React from 'react';
import {
  IconCheckCircle,
  IconClose,
  IconPaperclip,
  IconSpinner,
} from './Icons';

export interface AgentProgressState {
  captureId: string;
  phase: 'sent' | 'waiting_context' | 'context_loaded' | 'overview_running' | 'done' | 'attached';
  label: string;
  detail?: string;
  elapsedMs: number;
}

interface AgentProgressBarProps {
  progress: AgentProgressState | null;
  onDismiss: () => void;
}

export function AgentProgressBar({ progress, onDismiss }: AgentProgressBarProps) {
  if (!progress) return null;

  const sec = (progress.elapsedMs / 1000).toFixed(1);

  let percent = 100;
  let title = progress.label;
  let sub = progress.detail || '';
  let isRunning = false;
  let icon: React.ReactNode = <IconCheckCircle size={14} className="st-progress-icon" />;

  if (progress.phase === 'sent') {
    percent = 100;
    title = `已发送${progress.label}`;
    sub =
      progress.detail ||
      '语境与术语表已随附，请在左侧 Antigravity 对话栏查看实时流式回复';
  } else if (progress.phase === 'waiting_context') {
    percent = 45;
    isRunning = true;
    icon = <IconSpinner size={14} className="st-progress-icon" />;
    title = `已发送${progress.label}`;
    sub = `${progress.detail || '等待智能体拉取高清截图与上下文…'} (${sec}s)`;
  } else if (progress.phase === 'context_loaded') {
    percent = 100;
    title = `智能体已取走高清截图（${sec}s）`;
    sub = `${progress.label} · 正在左侧 Antigravity 对话栏实时生成回答，请直接查看`;
  } else if (progress.phase === 'overview_running') {
    percent = 65;
    isRunning = true;
    icon = <IconSpinner size={14} className="st-progress-icon" />;
    title = progress.label;
    sub = `${progress.detail || '智能体正在通读课件大纲…'} (${sec}s)`;
  } else if (progress.phase === 'done') {
    percent = 100;
    title = `${progress.label}完成（${sec}s）`;
    sub = progress.detail || '课程热词库已同步更新';
  } else if (progress.phase === 'attached') {
    percent = 100;
    icon = <IconPaperclip size={14} className="st-progress-icon" />;
    title = '已挂入左侧对话输入栏';
    sub = '可随时切到左侧输入框补充具体问题并回车发送';
  }

  return (
    <div
      className={`st-progress-card ${isRunning ? 'is-running' : 'is-done'}`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="st-progress-head">
        <span className="st-progress-title">
          {icon}
          <span>{title}</span>
        </span>
        <button className="st-pop-close" onClick={onDismiss} title="关闭提示" aria-label="关闭提示">
          <IconClose size={13} />
        </button>
      </div>
      <div className="st-progress-sub">{sub}</div>
      {isRunning && (
        <div className="st-progress-track">
          <div
            className="st-progress-fill is-animated"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}
