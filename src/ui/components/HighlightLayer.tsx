import React from 'react';
import type { SlideHighlight } from '../../shared/types';

interface HighlightLayerProps {
  highlights: SlideHighlight[];
}

/**
 * Pure visual highlight layer seated BELOW .textLayer (z-index: 2 vs 3)
 * with pointer-events: none so it NEVER blocks or interferes with dragging new text selections.
 * Clicking an existing highlight is hit-tested cleanly by SlideCanvas only on non-drag clicks.
 */
export function HighlightLayer({ highlights }: HighlightLayerProps) {
  if (highlights.length === 0) return null;

  return (
    <div className="st-highlight-layer" aria-hidden="true">
      {highlights.map((hl) => (
        <React.Fragment key={hl.id}>
          {hl.rects.map((r, idx) => (
            <div
              key={`${hl.id}_${idx}`}
              className={`st-hl-rect is-${hl.color}`}
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
              }}
            />
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

/**
 * Hit-tests whether a normalized click point (nx, ny) falls inside any highlight on the current page.
 */
export function hitTestHighlight(
  highlights: SlideHighlight[],
  nx: number,
  ny: number
): SlideHighlight | null {
  for (let i = highlights.length - 1; i >= 0; i--) {
    const hl = highlights[i];
    for (const r of hl.rects) {
      if (nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h) {
        return hl;
      }
    }
  }
  return null;
}
