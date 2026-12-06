import overviewDoc from '../../docs/01-project-overview.md?raw';
import userGuideDoc from '../../docs/02-user-guide.md?raw';
import techArchDoc from '../../docs/03-tech-architecture.md?raw';
import skillsDoc from '../../docs/04-engineering-skills.md?raw';

export interface ProjectDocEntry {
  readonly id: 'overview' | 'guide' | 'architecture' | 'skills';
  readonly index: 0 | 1 | 2 | 3;
  readonly code: '01' | '02' | '03' | '04';
  readonly filename: string;
  readonly shortVi: string;
  readonly shortEn: string;
  readonly titleVi: string;
  readonly titleEn: string;
  readonly content: string;
}

export const PROJECT_DOCS_CATALOG: readonly ProjectDocEntry[] = [
  {
    id: 'overview',
    index: 0,
    code: '01',
    filename: '01-project-overview.md',
    shortVi: '01 Tổng Quan',
    shortEn: '01 Overview',
    titleVi: 'Tổng Quan Dự Án & Bối Cảnh Con Cung',
    titleEn: 'Project Overview & Domain Problem',
    content: overviewDoc,
  },
  {
    id: 'guide',
    index: 1,
    code: '02',
    filename: '02-user-guide.md',
    shortVi: '02 Hướng Dẫn',
    shortEn: '02 User Guide',
    titleVi: 'Hướng Dẫn Sử Dụng & Kịch Bản Sống',
    titleEn: 'Interactive User Guide & Living Choreography',
    content: userGuideDoc,
  },
  {
    id: 'architecture',
    index: 2,
    code: '03',
    filename: '03-tech-architecture.md',
    shortVi: '03 Công Nghệ',
    shortEn: '03 Tech Stack',
    titleVi: 'Công Nghệ Bên Trong & Kiến Trúc 60 FPS',
    titleEn: 'Tech Stack, Architecture & 60 FPS Runtime',
    content: techArchDoc,
  },
  {
    id: 'skills',
    index: 3,
    code: '04',
    filename: '04-engineering-skills.md',
    shortVi: '04 Kỹ Năng',
    shortEn: '04 Skills Matrix',
    titleVi: 'Ma Trận Kỹ Năng Kỹ Thuật Principal',
    titleEn: 'Engineering Skills & Architecture Matrix',
    content: skillsDoc,
  },
] as const;

export interface MarkdownSectionAnchor {
  readonly id: string;
  readonly level: 2 | 3;
  readonly text: string;
}

export interface MarkdownListItem {
  readonly text: string;
  readonly children: readonly string[];
}

export type MarkdownBlock =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3 | 4; readonly id: string; readonly text: string }
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'blockquote'; readonly lines: readonly string[] }
  | { readonly type: 'code'; readonly lang: string; readonly code: string }
  | { readonly type: 'ul'; readonly items: readonly MarkdownListItem[] }
  | { readonly type: 'ol'; readonly items: readonly MarkdownListItem[] }
  | {
      readonly type: 'table';
      readonly headers: readonly string[];
      readonly alignments: readonly ('left' | 'center' | 'right')[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly type: 'hr' };

export type InlineToken =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'bold'; readonly value: string }
  | { readonly type: 'italic'; readonly value: string }
  | { readonly type: 'code'; readonly value: string }
  | { readonly type: 'link'; readonly label: string; readonly href: string };

export function slugifyHeading(raw: string, fallbackIndex: number): string {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized ? `sec-${normalized}` : `sec-${fallbackIndex}`;
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
    } else if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function parseTableAlignments(line: string): ('left' | 'center' | 'right')[] {
  return splitTableCells(line).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(':');
    const right = t.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function isSafeHref(rawHref: string): boolean {
  const trimmed = rawHref.trim().toLowerCase();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  );
}

/** Pure zero-HTML tokenizer for inline Markdown: bold, italic, inline code, and safe links. */
export function tokenizeInlineMarkdown(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|\*[^*\n]+\*)/g;

  let cursor = 0;
  let match: RegExpExecArray | null = pattern.exec(text);
  while (match !== null) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', value: text.slice(cursor, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const sep = raw.indexOf('](');
      if (sep > 0 && raw.endsWith(')')) {
        const label = raw.slice(1, sep);
        const href = raw.slice(sep + 2, -1).trim();
        if (isSafeHref(href)) {
          tokens.push({ type: 'link', label, href });
        } else {
          tokens.push({ type: 'text', value: label });
        }
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    } else {
      tokens.push({ type: 'text', value: raw });
    }
    cursor = match.index + raw.length;
    match = pattern.exec(text);
  }
  if (cursor < text.length) {
    tokens.push({ type: 'text', value: text.slice(cursor) });
  }
  return tokens;
}

/** Pure React-friendly block parser for GitHub-Flavored Markdown (headings, tables, lists, code, quotes). */
export function parseMarkdownBlocks(rawMarkdown: string): MarkdownBlock[] {
  const clean = rawMarkdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = clean.split('\n');
  const blocks: MarkdownBlock[] = [];
  const usedIds = new Map<string, number>();

  let i = 0;
  let headingCounter = 0;

  while (i < lines.length) {
    const startIdx = i;
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i += 1;
      }
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading (# .. ####)
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      headingCounter += 1;
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      const text = headingMatch[2].trim();
      const baseId = slugifyHeading(text, headingCounter);
      const dupCount = usedIds.get(baseId) ?? 0;
      usedIds.set(baseId, dupCount + 1);
      const id = dupCount === 0 ? baseId : `${baseId}-${dupCount + 1}`;
      blocks.push({ type: 'heading', level, id, text });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorRow(lines[i + 1])
    ) {
      const headers = splitTableCells(trimmed);
      const alignments = parseTableAlignments(lines[i + 1]);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowTrim = lines[i].trim();
        if (!rowTrim || !rowTrim.includes('|')) break;
        rows.push(splitTableCells(rowTrim));
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: Array<{ text: string; children: string[] }> = [];
      const baseIndent = line.length - line.trimStart().length;
      while (i < lines.length) {
        const rawLine = lines[i];
        const lTrim = rawLine.trim();
        const indent = rawLine.length - rawLine.trimStart().length;
        if (items.length > 0 && indent >= baseIndent + 2 && /^[-*]\s+/.test(lTrim)) {
          items[items.length - 1].children.push(lTrim.replace(/^[-*]\s+/, ''));
          i += 1;
        } else if (/^[-*]\s+/.test(lTrim)) {
          items.push({ text: lTrim.replace(/^[-*]\s+/, ''), children: [] });
          i += 1;
        } else {
          break;
        }
      }
      if (items.length > 0) {
        blocks.push({ type: 'ul', items });
      }
      if (i === startIdx) i += 1;
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: Array<{ text: string; children: string[] }> = [];
      const baseIndent = line.length - line.trimStart().length;
      while (i < lines.length) {
        const rawLine = lines[i];
        const lTrim = rawLine.trim();
        const indent = rawLine.length - rawLine.trimStart().length;
        if (items.length > 0 && indent >= baseIndent + 2 && /^[-*]\s+/.test(lTrim)) {
          items[items.length - 1].children.push(lTrim.replace(/^[-*]\s+/, ''));
          i += 1;
        } else if (/^\d+\.\s+/.test(lTrim)) {
          items.push({ text: lTrim.replace(/^\d+\.\s+/, ''), children: [] });
          i += 1;
        } else {
          break;
        }
      }
      if (items.length > 0) {
        blocks.push({ type: 'ol', items });
      }
      if (i === startIdx) i += 1;
      continue;
    }

    // Paragraph (coalesce contiguous non-special lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const pTrim = lines[i].trim();
      if (
        !pTrim ||
        pTrim.startsWith('```') ||
        pTrim.startsWith('>') ||
        /^(#{1,4})\s+/.test(pTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(pTrim) ||
        /^[-*]\s+/.test(pTrim) ||
        /^\d+\.\s+/.test(pTrim) ||
        (pTrim.includes('|') && i + 1 < lines.length && isTableSeparatorRow(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(pTrim);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
    }
    if (i === startIdx) {
      i += 1;
    }
  }

  return blocks;
}

export function extractMarkdownSections(blocks: readonly MarkdownBlock[]): MarkdownSectionAnchor[] {
  const sections: MarkdownSectionAnchor[] = [];
  for (const b of blocks) {
    if (b.type === 'heading' && (b.level === 2 || b.level === 3)) {
      const cleanLabel = b.text
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1');
      sections.push({ id: b.id, level: b.level, text: cleanLabel });
    }
  }
  return sections;
}
