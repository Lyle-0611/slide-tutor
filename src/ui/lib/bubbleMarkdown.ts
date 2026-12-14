import katex from 'katex';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Strip thinking blocks and accidental outer ```markdown fences from fast LLM output.
 */
export function cleanFastModelOutput(raw: string): string {
  let out = raw.replace(/\r\n?/g, '\n');
  // Remove reasoning tags like <think>...</think> (and unclosed trailing <think>)
  out = out.replace(/<think>[\s\S]*?<\/think>/gi, '');
  out = out.replace(/<think>[\s\S]*$/gi, '');
  out = out.trim();

  // Unwrap if the entire answer was wrapped in ```markdown ... ``` or ```text ... ```
  const outerFence = out.match(/^```(?:markdown|md|text|txt)?\s*\n([\s\S]*?)\n```$/i);
  if (outerFence) {
    out = outerFence[1].trim();
  }
  return out;
}

function renderKatexSafe(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'html',
    });
  } catch {
    return `<code class="st-md-code">${escapeHtml(expr.trim())}</code>`;
  }
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  if (!line.includes('|')) return false;
  const cells = splitTableCells(line);
  return (
    cells.length >= 2 &&
    cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, '')) || c === '')
  );
}

/**
 * Ultra-fast (<3ms) XSS-safe Markdown + KaTeX renderer tailored for QuickBubble.
 */
export function renderBubbleMarkdown(raw: string): string {
  const cleaned = cleanFastModelOutput(raw);
  if (!cleaned) return '';

  const slots: string[] = [];
  const makeSlot = (html: string): string => {
    const idx = slots.length;
    slots.push(html);
    return `\u0000SLOT${idx}\u0000`;
  };

  let src = cleaned;

  // 1. Protect fenced code blocks first so $ inside code is never parsed as math
  src = src.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_m, _lang, code) => {
    return makeSlot(
      `<pre class="st-md-pre"><code>${escapeHtml(String(code).replace(/\n$/, ''))}</code></pre>`
    );
  });

  // 2. Protect inline code
  src = src.replace(/`([^`\n]+)`/g, (_m, code) => {
    return makeSlot(`<code class="st-md-code">${escapeHtml(String(code))}</code>`);
  });

  // 3. Render display math: $$...$$ and \[...\]
  src = src.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr) => {
    return `\n${makeSlot(`<div class="st-md-math-block">${renderKatexSafe(String(expr), true)}</div>`)}\n`;
  });
  src = src.replace(/\\\[([\s\S]+?)\\\]/g, (_m, expr) => {
    return `\n${makeSlot(`<div class="st-md-math-block">${renderKatexSafe(String(expr), true)}</div>`)}\n`;
  });

  // 4. Render inline math: \(...\) and $...$
  src = src.replace(/\\\(([\s\S]+?)\\\)/g, (_m, expr) => {
    return makeSlot(`<span class="st-md-math-inline">${renderKatexSafe(String(expr), false)}</span>`);
  });
  src = src.replace(
    /(?<!\\)\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$/g,
    (_m, expr) => {
      return makeSlot(
        `<span class="st-md-math-inline">${renderKatexSafe(String(expr), false)}</span>`
      );
    }
  );

  // Unescape literal \$ in prose
  src = src.replace(/\\\$/g, '$');

  // Escape remaining raw HTML before applying Markdown rules
  const escaped = escapeHtml(src);

  const renderInline = (line: string): string => {
    let out = line;
    out = out.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_\n]+?)__/g, '<strong>$1</strong>');
    out = out.replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, '<em>$1</em>');
    return out;
  };

  const lines = escaped.split('\n');
  const htmlBlocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Standalone block slot (display math or fenced code)
    if (/^\u0000SLOT\d+\u0000$/.test(trimmed)) {
      htmlBlocks.push(trimmed);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      htmlBlocks.push('<hr class="st-md-hr" />');
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      htmlBlocks.push(
        `<div class="st-md-h st-md-h${level}">${renderInline(headingMatch[2])}</div>`
      );
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        rows.push(splitTableCells(lines[i]));
        i++;
      }
      const ths = headers.map((h) => `<th>${renderInline(h)}</th>`).join('');
      const trs = rows
        .map(
          (r) =>
            `<tr>${headers.map((_h, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`
        )
        .join('');
      htmlBlocks.push(
        `<div class="st-md-table-wrap"><table class="st-md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`
      );
      continue;
    }

    // Blockquote
    if (/^&gt;\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i].trim())) {
        quoteLines.push(renderInline(lines[i].trim().replace(/^&gt;\s?/, '')));
        i++;
      }
      htmlBlocks.push(`<blockquote class="st-md-quote">${quoteLines.join('<br />')}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*•]\s+(.+)$/);
        if (m) {
          const nested = m[1].length >= 2 ? ' class="st-md-li-sub"' : '';
          items.push(`<li${nested}>${renderInline(m[2])}</li>`);
        }
        i++;
      }
      htmlBlocks.push(`<ul class="st-md-ul">${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(rawLine)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*\d+[.)]\s+(.+)$/);
        if (m) {
          items.push(`<li>${renderInline(m[1])}</li>`);
        }
        i++;
      }
      htmlBlocks.push(`<ol class="st-md-ol">${items.join('')}</ol>`);
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        /^\u0000SLOT\d+\u0000$/.test(t) ||
        /^#{1,4}\s+/.test(t) ||
        /^&gt;\s?/.test(t) ||
        /^\s*[-*•]\s+/.test(lines[i]) ||
        /^\s*\d+[.)]\s+/.test(lines[i]) ||
        (t.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(renderInline(t));
      i++;
    }
    if (paraLines.length > 0) {
      htmlBlocks.push(`<p class="st-md-p">${paraLines.join('<br />')}</p>`);
    }
  }

  // Restore all protected slots (KaTeX & code)
  return htmlBlocks
    .join('\n')
    .replace(/\u0000SLOT(\d+)\u0000/g, (_m, idx) => slots[Number(idx)] || '');
}
