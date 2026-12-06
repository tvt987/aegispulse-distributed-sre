import { describe, expect, it } from 'vitest';
import {
  extractMarkdownSections,
  parseMarkdownBlocks,
  PROJECT_DOCS_CATALOG,
  tokenizeInlineMarkdown,
} from '../../docs/docsCatalog';

const FORBIDDEN_EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const FORBIDDEN_HTML_INJECTION_RE =
  /<script\b|<iframe\b|<object\b|<embed\b|href\s*=\s*["']?\s*javascript:|\]\(\s*javascript:|onerror\s*=|onload\s*=/i;

describe('Wave 18 Project Documentation Dossier & Pure JSX Markdown Parser', () => {
  it('loads all 4 standalone bilingual markdown files non-empty with exact catalog metadata', () => {
    expect(PROJECT_DOCS_CATALOG).toHaveLength(4);
    expect(PROJECT_DOCS_CATALOG.map((d) => d.filename)).toEqual([
      '01-project-overview.md',
      '02-user-guide.md',
      '03-tech-architecture.md',
      '04-engineering-skills.md',
    ]);

    for (let i = 0; i < PROJECT_DOCS_CATALOG.length; i++) {
      const doc = PROJECT_DOCS_CATALOG[i];
      expect(doc.index).toBe(i);
      expect(doc.content.trim().length).toBeGreaterThan(2500);
      expect(doc.shortVi.length).toBeGreaterThan(4);
      expect(doc.shortEn.length).toBeGreaterThan(4);
      expect(doc.titleVi.length).toBeGreaterThan(8);
      expect(doc.titleEn.length).toBeGreaterThan(8);
    }
  });

  it('contains zero UI emojis, zero dingbats, and zero HTML injection sinks across all 4 docs and labels', () => {
    for (const doc of PROJECT_DOCS_CATALOG) {
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(doc.shortVi)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(doc.shortEn)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(doc.titleVi)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(doc.titleEn)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(doc.content)).toBe(false);
      expect(FORBIDDEN_HTML_INJECTION_RE.test(doc.content)).toBe(false);
    }
  });

  it('grounds all 4 standalone docs in factual AegisPulse codebase architecture and metrics', () => {
    const [overview, guide, arch, skills] = PROJECT_DOCS_CATALOG;

    // 01 Project Overview
    expect(overview.content).toContain('Con Cung');
    expect(overview.content).toContain('5,000+ RPS');
    expect(overview.content).toContain('ROWVERSION');
    expect(overview.content).toContain('Living World');
    expect(overview.content).toContain('DstChaosArenaCanvas.tsx');

    // 02 User Guide
    expect(guide.content).toContain('Nominal 50K');
    expect(guide.content).toContain('Retry Storm');
    expect(guide.content).toContain('Auto-Heal Bot');
    expect(guide.content).toContain('99.99% SLO');
    expect(guide.content).toContain('Jepsen');
    expect(guide.content).toContain('tvt:pause-bg-webgl');

    // 03 Tech Stack & Architecture
    expect(arch.content).toContain('^19.0.0');
    expect(arch.content).toContain('.NET 10');
    expect(arch.content).toContain('Python 3.12');
    expect(arch.content).toContain('2,560');
    expect(arch.content).toContain('SwiftShader');
    expect(arch.content).toContain('Content-Security-Policy');
    expect(arch.content).toContain('0 Dynamic PointLights');

    // 04 Engineering Skills Matrix
    expect(skills.content).toContain('Principal');
    expect(skills.content).toContain('Gil Tene');
    expect(skills.content).toContain('Little\'s Law');
    expect(skills.content).toContain('golden_vectors.json');
    expect(skills.content).toContain('ci-and-deploy.yml');
  });

  it('parses all 4 markdown docs into structured headings, tables, lists, code blocks, and section jump anchors', () => {
    for (const doc of PROJECT_DOCS_CATALOG) {
      const blocks = parseMarkdownBlocks(doc.content);
      const sections = extractMarkdownSections(blocks);
      expect(blocks.length).toBeGreaterThan(10);
      expect(blocks.some((b) => b.type === 'heading' && b.level === 1)).toBe(true);
      expect(blocks.some((b) => b.type === 'table')).toBe(true);
      expect(sections.length).toBeGreaterThanOrEqual(4);
    }

    const archBlocks = parseMarkdownBlocks(PROJECT_DOCS_CATALOG[2].content);
    expect(archBlocks.some((b) => b.type === 'code')).toBe(true);
    expect(archBlocks.some((b) => b.type === 'blockquote')).toBe(true);
  });

  it('sanitizes unsafe link protocols while preserving safe links and inline formatting tokens', () => {
    const safeTokens = tokenizeInlineMarkdown(
      'Check **AegisPulse** via `EVALSHA` at [GitHub](https://github.com/tvt987/aegispulse-distributed-sre).'
    );
    expect(safeTokens.some((t) => t.type === 'bold' && t.value === 'AegisPulse')).toBe(true);
    expect(safeTokens.some((t) => t.type === 'code' && t.value === 'EVALSHA')).toBe(true);
    expect(
      safeTokens.some(
        (t) =>
          t.type === 'link' &&
          t.label === 'GitHub' &&
          t.href === 'https://github.com/tvt987/aegispulse-distributed-sre'
      )
    ).toBe(true);

    const unsafeTokens = tokenizeInlineMarkdown('Blocked [Click](javascript:alert(1)) payload');
    expect(unsafeTokens.some((t) => t.type === 'link')).toBe(false);
    expect(unsafeTokens.some((t) => t.type === 'text' && t.value === 'Click')).toBe(true);
  });
});
