import React from 'react';

export interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

const baseProps = (size: number, strokeWidth: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className: className ? `st-svg ${className}` : 'st-svg',
  'aria-hidden': true as const,
});

export function IconSidebar({ size = 15, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <line x1="9" y1="4" x2="9" y2="20" />
    </svg>
  );
}

export function IconClose({ size = 14, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function IconChevronLeft({ size = 15, className, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

export function IconChevronRight({ size = 15, className, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

export function IconMinus({ size = 14, className, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

export function IconPlus({ size = 14, className, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

export function IconCrop({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M6 2v14a2 2 0 0 0 2 2h14" />
      <path d="M18 22V8a2 2 0 0 0-2-2H2" />
    </svg>
  );
}

export function IconBolt({ size = 14, className, strokeWidth = 1.85 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

export function IconSparkles({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z" />
    </svg>
  );
}

export function IconTranslate({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M5 8l6 6" />
      <path d="M4 14l6-6 2-3" />
      <path d="M2 5h12" />
      <path d="M7 2h1" />
      <path d="M22 22l-5-10-5 10" />
      <path d="M14 18h6" />
    </svg>
  );
}

export function IconCheck({ size = 14, className, strokeWidth = 2 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export function IconCheckCircle({ size = 14, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <circle cx="12" cy="12" r="9.5" />
      <polyline points="8.5 12.2 11 14.7 15.8 9.6" />
    </svg>
  );
}

export function IconRefresh({ size = 14, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  );
}

export function IconSpinner({ size = 14, className, strokeWidth = 2 }: IconProps) {
  return (
    <svg
      {...baseProps(
        size,
        strokeWidth,
        className ? `st-spin ${className}` : 'st-spin'
      )}
    >
      <path d="M21 12a9 9 0 1 1-6.22-8.56" />
    </svg>
  );
}

export function IconBook({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </svg>
  );
}

export function IconSliders({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="2" y1="14" x2="6" y2="14" />
      <line x1="10" y1="8" x2="14" y2="8" />
      <line x1="18" y1="16" x2="22" y2="16" />
    </svg>
  );
}

export function IconMoreHorizontal({ size = 15, className, strokeWidth = 2 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconFolder({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function IconFileText({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </svg>
  );
}

export function IconEdit({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

export function IconTrash({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

export function IconCopy({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function IconLink({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function IconMerge({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M8 6l4-4 4 4" />
      <path d="M12 2v10.3a4 4 0 0 1-1.17 2.83L4 22" />
      <path d="M20 22l-5-5" />
    </svg>
  );
}

export function IconBot({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <rect x="3" y="8" width="18" height="12" rx="3" />
      <path d="M12 8V4H9" />
      <circle cx="9" cy="14" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="14" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconPin({ size = 13, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76z" />
    </svg>
  );
}

export function IconGrip({ size = 13, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className ? `st-svg ${className}` : 'st-svg'}
      aria-hidden="true"
    >
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  );
}

export function IconCode({ size = 13, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  );
}

export function IconEye({ size = 13, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function IconArrowRight({ size = 13, className, strokeWidth = 1.9 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="12 5 19 12 12 19" />
    </svg>
  );
}

export function IconMessage({ size = 13, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function IconPaperclip({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

export function IconSend({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}

export function IconSearch({ size = 14, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <circle cx="11" cy="11" r="7.5" />
      <line x1="20.5" y1="20.5" x2="16.4" y2="16.4" />
    </svg>
  );
}

export function IconLayers({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}

export function IconTerminal({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </svg>
  );
}

export function IconAlert({ size = 14, className, strokeWidth = 1.8 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <circle cx="12" cy="12" r="9.5" />
      <line x1="12" y1="8" x2="12" y2="12.5" />
      <circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconSun({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <circle cx="12" cy="12" r="4.2" />
      <line x1="12" y1="2.5" x2="12" y2="4.8" />
      <line x1="12" y1="19.2" x2="12" y2="21.5" />
      <line x1="4.9" y1="4.9" x2="6.6" y2="6.6" />
      <line x1="17.4" y1="17.4" x2="19.1" y2="19.1" />
      <line x1="2.5" y1="12" x2="4.8" y2="12" />
      <line x1="19.2" y1="12" x2="21.5" y2="12" />
      <line x1="4.9" y1="19.1" x2="6.6" y2="17.4" />
      <line x1="17.4" y1="6.6" x2="19.1" y2="4.9" />
    </svg>
  );
}

export function IconMoon({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z" />
    </svg>
  );
}

export function IconMonitor({ size = 14, className, strokeWidth = 1.75 }: IconProps) {
  return (
    <svg {...baseProps(size, strokeWidth, className)}>
      <rect x="2.5" y="4" width="19" height="12.5" rx="2.2" />
      <line x1="8" y1="20" x2="16" y2="20" />
      <line x1="12" y1="16.5" x2="12" y2="20" />
    </svg>
  );
}

/** Solid geometric slide-deck brand mark (zero hollow neon feel) */
export function IconBrandMark({ size = 24, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className ? `st-svg ${className}` : 'st-svg'}
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="13" rx="2.5" fill="currentColor" fillOpacity="0.16" />
      <rect x="3" y="4" width="18" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
      <rect x="6.2" y="7.5" width="7.2" height="2" rx="1" fill="currentColor" />
      <rect x="6.2" y="11.2" width="11.6" height="1.6" rx="0.8" fill="currentColor" fillOpacity="0.55" />
      <path
        d="M8.5 20h7M12 17v3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
