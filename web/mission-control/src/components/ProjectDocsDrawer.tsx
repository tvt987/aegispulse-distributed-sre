import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookOpen,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  Layers,
  ListTree,
  X,
} from 'lucide-react';
import {
  extractMarkdownSections,
  parseMarkdownBlocks,
  PROJECT_DOCS_CATALOG,
  tokenizeInlineMarkdown,
  type MarkdownBlock,
  type ProjectDocEntry,
} from '../docs/docsCatalog';
import type { ThemeMode } from '../engine/types';
import type { LangMode } from '../i18n/translations';

interface Props {
  open: boolean;
  lang: LangMode;
  theme: ThemeMode;
  initialTab?: 0 | 1 | 2 | 3;
  onClose: () => void;
}

const TAB_ICONS = [Layers, BookOpen, Cpu, Award] as const;

function renderInlineNodes(text: string, keyPrefix: string): ReactNode[] {
  const tokens = tokenizeInlineMarkdown(text);
  return tokens.map((tok, idx) => {
    const k = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case 'bold':
        return (
          <strong key={k} className="font-bold text-heading">
            {tok.value}
          </strong>
        );
      case 'italic':
        return (
          <em key={k} className="italic text-body">
            {tok.value}
          </em>
        );
      case 'code':
        return (
          <code
            key={k}
            className="surface-inset rounded border px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-teal-700 dark:text-teal-200"
          >
            {tok.value}
          </code>
        );
      case 'link':
        return (
          <a
            key={k}
            href={tok.href}
            target={tok.href.startsWith('mailto:') ? undefined : '_blank'}
            rel={tok.href.startsWith('mailto:') ? undefined : 'noreferrer noopener'}
            className="inline-flex items-center gap-0.5 font-semibold text-teal-700 underline decoration-teal-500/50 underline-offset-2 transition hover:text-emerald-600 dark:text-teal-300 dark:hover:text-emerald-300"
          >
            <span>{tok.label}</span>
            {!tok.href.startsWith('mailto:') && <ExternalLink className="h-3 w-3 shrink-0" />}
          </a>
        );
      default:
        return <span key={k}>{tok.value}</span>;
    }
  });
}

function alignmentClass(align: 'left' | 'center' | 'right' | undefined): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function renderMarkdownBlock(
  block: MarkdownBlock,
  idx: number,
  registerHeadingRef: (id: string, el: HTMLElement | null) => void
): ReactNode {
  switch (block.type) {
    case 'heading': {
      if (block.level === 1) {
        return (
          <h1
            key={`h1-${idx}`}
            ref={(el) => registerHeadingRef(block.id, el)}
            className="border-hairline border-b pb-3 text-lg font-extrabold tracking-tight text-heading sm:text-xl"
          >
            {renderInlineNodes(block.text, `h1-${idx}`)}
          </h1>
        );
      }
      if (block.level === 2) {
        return (
          <h2
            key={`h2-${idx}`}
            ref={(el) => registerHeadingRef(block.id, el)}
            className="border-hairline mt-6 scroll-mt-4 border-b pb-1.5 text-sm font-extrabold tracking-tight text-heading sm:text-base"
          >
            <span className="mr-2 inline-block h-2 w-2 rounded-full bg-emerald-500 align-middle" />
            {renderInlineNodes(block.text, `h2-${idx}`)}
          </h2>
        );
      }
      if (block.level === 3) {
        return (
          <h3
            key={`h3-${idx}`}
            ref={(el) => registerHeadingRef(block.id, el)}
            className="mt-4 scroll-mt-4 text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300 sm:text-[13px]"
          >
            {renderInlineNodes(block.text, `h3-${idx}`)}
          </h3>
        );
      }
      return (
        <h4
          key={`h4-${idx}`}
          ref={(el) => registerHeadingRef(block.id, el)}
          className="mt-3 text-xs font-bold text-heading"
        >
          {renderInlineNodes(block.text, `h4-${idx}`)}
        </h4>
      );
    }

    case 'paragraph':
      return (
        <p key={`p-${idx}`} className="mt-2.5 text-[13px] leading-relaxed text-body">
          {renderInlineNodes(block.text, `p-${idx}`)}
        </p>
      );

    case 'blockquote':
      return (
        <blockquote
          key={`bq-${idx}`}
          className="surface-inset mt-3 space-y-1 rounded-xl border border-l-4 border-l-emerald-500 px-3.5 py-2.5 text-xs leading-relaxed text-dim"
        >
          {block.lines.map((line, li) => (
            <p key={`bq-${idx}-${li}`}>{renderInlineNodes(line, `bq-${idx}-${li}`)}</p>
          ))}
        </blockquote>
      );

    case 'code':
      return (
        <div key={`code-${idx}`} className="surface-code mt-3 overflow-hidden rounded-xl border">
          {block.lang && (
            <div className="flex items-center justify-between border-b border-slate-700/60 bg-slate-950/60 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-teal-300">
              <span>{block.lang}</span>
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-[11.5px] leading-relaxed text-emerald-100">
            <code>{block.code}</code>
          </pre>
        </div>
      );

    case 'ul':
      return (
        <ul key={`ul-${idx}`} className="mt-2.5 space-y-1.5 pl-4 text-[13px] leading-relaxed text-body">
          {block.items.map((item, li) => (
            <li key={`ul-${idx}-${li}`} className="list-disc marker:text-emerald-500">
              <span>{renderInlineNodes(item.text, `ul-${idx}-${li}`)}</span>
              {item.children.length > 0 && (
                <ul className="mt-1 space-y-1 pl-4 text-[12.5px] text-dim">
                  {item.children.map((child, ci) => (
                    <li key={`ul-${idx}-${li}-c-${ci}`} className="list-[circle] marker:text-teal-500">
                      {renderInlineNodes(child, `ul-${idx}-${li}-c-${ci}`)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      );

    case 'ol':
      return (
        <ol key={`ol-${idx}`} className="mt-2.5 space-y-2 pl-5 text-[13px] leading-relaxed text-body">
          {block.items.map((item, li) => (
            <li key={`ol-${idx}-${li}`} className="list-decimal marker:font-mono marker:font-bold marker:text-teal-500">
              <span>{renderInlineNodes(item.text, `ol-${idx}-${li}`)}</span>
              {item.children.length > 0 && (
                <ul className="mt-1 space-y-1 pl-4 text-[12.5px] text-dim">
                  {item.children.map((child, ci) => (
                    <li key={`ol-${idx}-${li}-c-${ci}`} className="list-disc marker:text-emerald-500">
                      {renderInlineNodes(child, `ol-${idx}-${li}-c-${ci}`)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      );

    case 'table':
      return (
        <div key={`tbl-${idx}`} className="surface-inset mt-3 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[520px] border-collapse text-xs">
            <thead>
              <tr className="border-hairline surface-panel-alt border-b">
                {block.headers.map((header, hi) => (
                  <th
                    key={`th-${idx}-${hi}`}
                    className={`px-3 py-2 font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-heading ${alignmentClass(block.alignments[hi])}`}
                  >
                    {renderInlineNodes(header, `th-${idx}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-teal-500/15">
              {block.rows.map((row, ri) => (
                <tr key={`tr-${idx}-${ri}`} className="transition hover:bg-teal-500/6">
                  {row.map((cell, ci) => (
                    <td
                      key={`td-${idx}-${ri}-${ci}`}
                      className={`px-3 py-2 align-top text-[12px] leading-snug text-body ${alignmentClass(block.alignments[ci])}`}
                    >
                      {renderInlineNodes(cell, `td-${idx}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'hr':
      return <hr key={`hr-${idx}`} className="border-hairline my-4 border-t" />;

    default:
      return null;
  }
}

export function ProjectDocsDrawer({
  open,
  lang,
  theme,
  initialTab = 0,
  onClose,
}: Props) {
  const [activeIndex, setActiveIndex] = useState<0 | 1 | 2 | 3>(initialTab);
  const [copied, setCopied] = useState<boolean>(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const headingRefs = useRef<Map<string, HTMLElement>>(new Map());

  const activeDoc: ProjectDocEntry = PROJECT_DOCS_CATALOG[activeIndex] ?? PROJECT_DOCS_CATALOG[0];

  const blocks = useMemo(() => parseMarkdownBlocks(activeDoc.content), [activeDoc.content]);
  const sections = useMemo(() => extractMarkdownSections(blocks), [blocks]);

  // Pause background Canvas/WebGL stage while reading (0% GPU tax) and resume cleanly on close/unmount
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('tvt:pause-bg-webgl', { detail: { paused: false } }));
    };
  }, [open]);

  // Escape key closes drawer cleanly
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Reset heading registry and scroll position on tab change
  useEffect(() => {
    headingRefs.current.clear();
    setActiveSectionId(sections[0]?.id ?? null);
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [activeIndex, sections]);

  const registerHeadingRef = useCallback((id: string, el: HTMLElement | null) => {
    if (el) {
      headingRefs.current.set(id, el);
    } else {
      headingRefs.current.delete(id);
    }
  }, []);

  const handleJumpToSection = useCallback((sectionId: string) => {
    setActiveSectionId(sectionId);
    const target = headingRefs.current.get(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleCopyMarkdown = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(activeDoc.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted headless context
    }
  }, [activeDoc.content]);

  if (!open || typeof document === 'undefined') return null;

  const isDark = theme === 'dark';

  return createPortal(
    <div
      data-testid="project-docs-backdrop"
      className={`fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 ${
        isDark ? 'bg-[#020a0d]/88' : 'bg-slate-950/65'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="project-docs-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === 'vi'
            ? 'Tài Liệu Kỹ Thuật & Hồ Sơ Kiến Trúc AegisPulse'
            : 'AegisPulse Project Documentation & Engineering Dossier'
        }
        className="surface-panel flex h-[90vh] max-h-[820px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="border-hairline surface-panel-alt flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              <span>{lang === 'vi' ? 'HỒ SƠ KỸ THUẬT AEGISPULSE' : 'AEGISPULSE ENGINEERING DOSSIER'}</span>
              <span className="surface-inset rounded border px-1.5 py-0.5 text-[9.5px] text-teal-700 dark:text-teal-300">
                docs/{activeDoc.filename}
              </span>
            </div>
            <h2 className="mt-0.5 text-sm font-extrabold text-heading sm:text-base">
              {lang === 'vi' ? activeDoc.titleVi : activeDoc.titleEn}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="project-docs-copy"
              onClick={() => void handleCopyMarkdown()}
              className="surface-chip inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold text-body transition hover:border-teal-500/60 hover:text-heading"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{lang === 'vi' ? 'Đã Sao Chép' : 'Copied MD'}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-teal-500" />
                  <span>{lang === 'vi' ? 'Sao Chép .md' : 'Copy Markdown'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="project-docs-close"
              onClick={onClose}
              aria-label={lang === 'vi' ? 'Đóng tài liệu' : 'Close documentation'}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-[11px] font-bold text-dim transition hover:border-rose-500/55 hover:text-heading"
            >
              <X className="h-4 w-4" />
              <span className="hidden sm:inline">ESC</span>
            </button>
          </div>
        </div>

        {/* 4 Standalone Markdown Document Tabs */}
        <div
          role="tablist"
          aria-label={lang === 'vi' ? 'Danh mục 4 tài liệu độc lập' : 'Four standalone documentation dossiers'}
          className="border-hairline surface-inset flex flex-wrap items-center gap-1.5 border-b px-4 py-2 sm:px-5"
        >
          {PROJECT_DOCS_CATALOG.map((doc) => {
            const Icon = TAB_ICONS[doc.index];
            const isActive = doc.index === activeIndex;
            return (
              <button
                key={doc.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`project-docs-tab-${doc.index}`}
                onClick={() => setActiveIndex(doc.index)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold transition ${
                  isActive
                    ? 'border-emerald-500/70 bg-emerald-500/18 text-emerald-800 ring-1 ring-emerald-500/35 dark:text-emerald-200'
                    : 'surface-panel text-dim hover:border-teal-500/55 hover:text-heading'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                <span>{lang === 'vi' ? doc.shortVi : doc.shortEn}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile / Tablet Quick Section Jump Strip */}
        {sections.length > 0 && (
          <div className="border-hairline surface-panel-alt flex items-center gap-1.5 overflow-x-auto border-b px-4 py-1.5 lg:hidden">
            <ListTree className="h-3.5 w-3.5 shrink-0 text-teal-500" />
            {sections
              .filter((s) => s.level === 2)
              .map((sec) => (
                <button
                  key={`m-${sec.id}`}
                  type="button"
                  onClick={() => handleJumpToSection(sec.id)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                    activeSectionId === sec.id
                      ? 'border-teal-500/60 bg-teal-500/18 text-heading'
                      : 'surface-chip text-dim hover:text-heading'
                  }`}
                >
                  {sec.text}
                </button>
              ))}
          </div>
        )}

        {/* Body: Left Quick Section Jump Sidebar + Right Pure JSX Markdown Viewport */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Desktop Section Outline */}
          <aside
            aria-label={lang === 'vi' ? 'Mục lục nhanh' : 'Quick section jump'}
            className="border-hairline surface-panel-alt scroll-contain hidden overflow-y-auto border-r p-4 lg:col-span-3 lg:block"
          >
            <div className="mb-2.5 flex items-center gap-1.5 font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-dim">
              <ListTree className="h-3.5 w-3.5 text-teal-500" />
              <span>{lang === 'vi' ? 'Chuyển Nhanh Mục' : 'Quick Section Jump'}</span>
            </div>

            <nav className="space-y-1">
              {sections.map((sec) => {
                const isSelected = activeSectionId === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => handleJumpToSection(sec.id)}
                    className={`block w-full rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] leading-snug transition ${
                      sec.level === 3 ? 'pl-5 text-[11px]' : 'font-semibold'
                    } ${
                      isSelected
                        ? 'border-emerald-500/55 bg-emerald-500/14 text-heading'
                        : 'border-transparent text-dim hover:border-teal-500/35 hover:bg-teal-500/8 hover:text-heading'
                    }`}
                  >
                    {sec.text}
                  </button>
                );
              })}
            </nav>

            <div className="border-hairline surface-inset mt-5 rounded-xl border p-3 font-mono text-[10.5px]">
              <div className="flex items-center gap-1.5 font-bold text-heading">
                <FileText className="h-3.5 w-3.5 text-emerald-500" />
                <span>{lang === 'vi' ? 'Trạng Thái Đồ Họa' : 'Stage GPU Guard'}</span>
              </div>
              <p className="mt-1 leading-relaxed text-dim">
                {lang === 'vi'
                  ? 'Sân khấu War-Room tạm dừng (0% GPU) trong khi đọc tài liệu và tự chạy lại ngay khi đóng.'
                  : 'War-Room canvas is paused (0% GPU) while reading and resumes automatically on close.'}
              </p>
            </div>
          </aside>

          {/* Scrollable Markdown Reading Viewport */}
          <article
            ref={contentScrollRef}
            data-testid="project-docs-content"
            className="scroll-contain min-w-0 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 lg:col-span-9"
          >
            <div className="mx-auto max-w-4xl pb-6">
              {blocks.map((block, idx) => renderMarkdownBlock(block, idx, registerHeadingRef))}
            </div>
          </article>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default ProjectDocsDrawer;
