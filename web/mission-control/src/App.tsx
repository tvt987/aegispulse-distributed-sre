import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Banknote,
  BookOpen,
  Command,
  Database,
  ExternalLink,
  FileText,
  Flame,
  GitBranch,
  Keyboard,
  Languages,
  Moon,
  QrCode,
  ShieldCheck,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import {
  DstChaosArenaCanvas,
  type WorkbenchDrawerModule,
} from './components/DstChaosArenaCanvas';
import type { PaletteCommand } from './components/CommandPalette';
import type { ThemeMode } from './engine/types';
import { isEditableKeyboardTarget } from './engine/wave9Smoothness';
import { UI_COPY, type LangMode } from './i18n/translations';

// Rule 5: Single deferred below-the-fold workbench chunk (+200ms) + strictly on-demand modals
const WorkbenchDeepSuite = lazy(() =>
  import('./components/WorkbenchDeepSuite').then((m) => ({ default: m.WorkbenchDeepSuite }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const EnterpriseLicenseModal = lazy(() =>
  import('./components/EnterpriseLicenseModal').then((m) => ({ default: m.EnterpriseLicenseModal }))
);
const ProjectDocsDrawer = lazy(() =>
  import('./components/ProjectDocsDrawer').then((m) => ({ default: m.ProjectDocsDrawer }))
);

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = window.localStorage.getItem('aegispulse-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore storage failures
  }
  return 'dark';
}

function readInitialLang(): LangMode {
  if (typeof window === 'undefined') return 'en';
  try {
    const stored = window.localStorage.getItem('aegispulse-lang');
    if (stored === 'vi' || stored === 'en') return stored;
  } catch {
    // Ignore storage failures
  }
  return 'en';
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [lang, setLang] = useState<LangMode>(readInitialLang);
  const [activeModule, setActiveModule] = useState<WorkbenchDrawerModule>('voucher');
  const [mountWorkbench, setMountWorkbench] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [licenseModalOpen, setLicenseModalOpen] = useState<boolean>(false);
  const [docsOpen, setDocsOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);

  const uiCopy = UI_COPY[lang];
  const runtimeModeBadge = 'DETERMINISTIC TWIN';

  // Defer below-the-fold deep workbench chunk by +200ms inside startTransition so T=0 stays ultra-lean & <16ms INP
  useEffect(() => {
    const timer = window.setTimeout(() => {
      startTransition(() => setMountWorkbench(true));
    }, 200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('aegispulse-theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('lang', lang);
    try {
      window.localStorage.setItem('aegispulse-lang', lang);
    } catch {
      // Ignore storage failures
    }
  }, [lang]);

  const handleSelectModule = useCallback((mod: WorkbenchDrawerModule) => {
    startTransition(() => {
      setActiveModule(mod);
      setMountWorkbench(true);
    });
  }, []);

  const toggleTheme = useCallback(() => {
    startTransition(() => {
      setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
    });
  }, []);

  const toggleLang = useCallback(() => {
    startTransition(() => {
      setLang((prev) => (prev === 'en' ? 'vi' : 'en'));
    });
  }, []);

  // Global Studio Keyboard Shortcuts (Cmd/Ctrl+K, 1-6 modules, Space, R, L, ?, Esc)
  useEffect(() => {
    const MOD_KEYS: readonly WorkbenchDrawerModule[] = [
      'voucher',
      'quorum',
      'ratelimit-sql',
      'traces-rag',
      'flame-arena',
      'k6-pdf',
    ];
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        setShortcutsOpen(false);
        setPaletteOpen(false);
        setLicenseModalOpen(false);
        setDocsOpen(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableKeyboardTarget(e.target)) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.key >= '1' && e.key <= '6') {
        const mod = MOD_KEYS[Number(e.key) - 1];
        if (mod) {
          e.preventDefault();
          handleSelectModule(mod);
        }
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'l') {
        e.preventDefault();
        startTransition(() => setLang((prev) => (prev === 'en' ? 'vi' : 'en')));
      } else if (lower === 'r') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('aegispulse:reset-view'));
      } else if (e.code === 'Space' || e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName?.toUpperCase();
        if (tag !== 'BUTTON' && tag !== 'A') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('aegispulse:toggle-play'));
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSelectModule]);

  const paletteCommands = useMemo<PaletteCommand[]>(
    () => [
      {
        id: 'mod-voucher',
        group: 'Navigation',
        title: '1. Voucher 500x Race & SHA-256 Idempotency Inspector',
        subtitle: 'Compare Naive TOCTOU vs UPDLOCK vs Con Cung Redis Lua + ROWVERSION',
        keywords: 'voucher race 500 concung redis lua rowversion sha256 idempotency',
        icon: Banknote,
        active: activeModule === 'voucher',
        onExecute: () => handleSelectModule('voucher'),
      },
      {
        id: 'mod-quorum',
        group: 'Navigation',
        title: '2. 5-Region Raft Quorum & Split-Brain Failover Lab',
        subtitle: '3/5 quorum failover vs 2/5 READ_ONLY_FENCE linearizability proof',
        keywords: 'quorum raft split brain fence leader election',
        icon: ShieldCheck,
        active: activeModule === 'quorum',
        onExecute: () => handleSelectModule('quorum'),
      },
      {
        id: 'mod-ratelimit-sql',
        group: 'Navigation',
        title: '3. Token-Bucket Rate Limiter & SQL Server 5M-Row Plan Advisor',
        subtitle: 'Expose 2x Fixed-Window overshoot vs Redis Sliding-Window + Dapper index seek',
        keywords: 'rate limiter token bucket sliding window sql plan 5m dapper',
        icon: Database,
        active: activeModule === 'ratelimit-sql',
        onExecute: () => handleSelectModule('ratelimit-sql'),
      },
      {
        id: 'mod-traces-rag',
        group: 'Navigation',
        title: '4. OpenTelemetry Trace Waterfall & Hybrid-RAG Runbook',
        subtitle: 'W3C span waterfall, BM25+Vector RRF RAG & SRE remediation runbook',
        keywords: 'otel trace waterfall rag runbook sre',
        icon: Activity,
        active: activeModule === 'traces-rag',
        onExecute: () => handleSelectModule('traces-rag'),
      },
      {
        id: 'mod-flame-arena',
        group: 'Navigation',
        title: '5. 250K RPS Flamegraph & 3-Engine Packet Arena',
        subtitle: '.NET 10 GC profiler, saturation curve & 3-engine comparative showdown',
        keywords: 'flamegraph 250k gc profiler arena showdown',
        icon: Flame,
        active: activeModule === 'flame-arena',
        onExecute: () => handleSelectModule('flame-arena'),
      },
      {
        id: 'mod-k6-pdf',
        group: 'Navigation',
        title: '6. K6 5,000-RPS Load Script & A4 Con Cung Architecture Proof',
        subtitle: 'Download K6 script, A4 proof dossier, CI benchmarks & ROI calculator',
        keywords: 'k6 5000 rps pdf proof benchmark roi',
        icon: FileText,
        active: activeModule === 'k6-pdf',
        onExecute: () => handleSelectModule('k6-pdf'),
      },
      {
        id: 'toggle-theme',
        group: 'SRE & Appearance',
        title: `Switch to ${theme === 'dark' ? 'Daylight Studio' : 'Dark Emerald War-Room'} Theme`,
        subtitle: 'Toggle high-contrast Dark Emerald-Teal / Clinical Daylight palette',
        keywords: 'theme dark light emerald daylight',
        icon: theme === 'dark' ? Sun : Moon,
        badge: theme === 'dark' ? 'LIGHT' : 'DARK',
        onExecute: toggleTheme,
      },
      {
        id: 'toggle-lang',
        group: 'SRE & Appearance',
        title: `Switch Language to ${lang === 'en' ? 'Vietnamese (VI)' : 'English (EN)'}`,
        subtitle: 'Toggle bilingual EN / VI controls',
        keywords: 'language english vietnamese en vi',
        icon: Languages,
        badge: lang === 'en' ? 'VI' : 'EN',
        onExecute: toggleLang,
      },
      {
        id: 'open-docs',
        group: 'SRE & Appearance',
        title: 'Open Project Engineering Dossier & Docs Reader',
        subtitle: 'Read 4 standalone bilingual dossiers (Overview, User Guide, Tech Stack, Skills)',
        keywords: 'docs documentation architecture guide skills dossier markdown',
        icon: BookOpen,
        badge: '4 DOCS',
        onExecute: () => setDocsOpen(true),
      },
      {
        id: 'open-license',
        group: 'SRE & Appearance',
        title: 'Commission Enterprise License (MBBank VietQR)',
        subtitle: 'Open self-hosted VietQR settlement details & downloadable B2B quote',
        keywords: 'license vietqr mbbank quote enterprise',
        icon: QrCode,
        badge: '22.9M',
        onExecute: () => setLicenseModalOpen(true),
      },
    ],
    [activeModule, theme, lang, handleSelectModule, toggleTheme, toggleLang]
  );

  return (
    <div className="min-h-screen pb-10">
      {/* Strictly On-Demand Modals */}
      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            commands={paletteCommands}
          />
        </Suspense>
      )}
      {licenseModalOpen && (
        <Suspense fallback={null}>
          <EnterpriseLicenseModal
            open={licenseModalOpen}
            lang={lang}
            onClose={() => setLicenseModalOpen(false)}
          />
        </Suspense>
      )}
      {docsOpen && (
        <Suspense fallback={null}>
          <ProjectDocsDrawer
            open={docsOpen}
            lang={lang}
            theme={theme}
            onClose={() => setDocsOpen(false)}
          />
        </Suspense>
      )}

      {shortcutsOpen && (
        <div
          data-testid="shortcuts-legend-panel"
          role="dialog"
          aria-label="Studio Keyboard Shortcuts"
          className="surface-panel fixed right-4 bottom-4 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-heading">
              <Keyboard className="h-3.5 w-3.5 text-teal-500" />
              {lang === 'vi' ? 'Phím tắt Studio' : 'Studio Shortcuts'}
            </span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              className="surface-chip rounded-md border p-1 text-dim hover:text-heading"
              aria-label="Close shortcuts"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="space-y-1.5 font-mono text-[11px]">
            {[
              { k: '1-6', d: lang === 'vi' ? 'Chuyển mô-đun Lab' : 'Switch workbench module' },
              { k: 'Space', d: lang === 'vi' ? 'Tạm dừng / Tiếp tục' : 'Play / Pause stage' },
              { k: 'R', d: lang === 'vi' ? 'Khôi phục cụm & Zoom' : 'Heal topology & reset' },
              { k: 'Ctrl+Wheel', d: lang === 'vi' ? 'Thu phóng sân khấu' : 'Zoom War-Room stage' },
              { k: 'L', d: lang === 'vi' ? 'Đổi ngôn ngữ EN / VI' : 'Toggle EN / VI' },
              { k: 'Ctrl+K', d: lang === 'vi' ? 'Mở bảng lệnh' : 'Command Palette' },
            ].map((row) => (
              <div key={row.k} className="flex items-center justify-between gap-2">
                <span className="text-dim">{row.d}</span>
                <kbd className="surface-inset rounded border px-1.5 py-0.5 text-[10px] font-bold text-heading">
                  {row.k}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Compact Single-Row Command Header (Rule 11: ZERO!) */}
      <header className="surface-header sticky top-0 z-30 border-b">
        <div className="mx-auto flex max-w-[1408px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/45 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300">
              <Zap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-extrabold tracking-tight text-heading sm:text-[15px]">
                  AegisPulse
                </span>
                <span
                  data-testid="version-badge"
                  className="rounded-md border border-amber-500/45 bg-amber-500/14 px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300"
                >
                  {uiCopy.versionBadge}
                </span>
                <span className="hidden rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 xl:inline-flex dark:text-emerald-300">
                  700+ Stores · 5,000+ RPS · 0.00% Leak
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="project-docs-launcher"
              onClick={() => setDocsOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-500/45 bg-teal-500/12 px-2 py-1 font-mono text-[10.5px] font-bold text-teal-800 transition hover:border-teal-400 hover:bg-teal-500/20 dark:text-teal-200"
              aria-label={lang === 'vi' ? 'Mở Tài Liệu & Kiến Trúc Dự Án' : 'Open Project Documentation & Engineering Dossier'}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-teal-500" />
              <span className="hidden sm:inline">{lang === 'vi' ? 'Tài Liệu' : 'Docs & Tech'}</span>
              <span className="sm:hidden">Docs</span>
            </button>

            <button
              type="button"
              data-testid="btn-command-palette"
              onClick={() => setPaletteOpen(true)}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-semibold text-dim transition hover:border-teal-500/60 hover:text-heading"
              aria-label="Open Command Palette"
            >
              <Command className="h-3.5 w-3.5 text-teal-500" />
              <span className="hidden md:inline">{uiCopy.commandsBtn}</span>
              <kbd className="rounded border border-slate-400/30 px-1 text-[9.5px] text-faint">⌘K</kbd>
            </button>

            <button
              type="button"
              data-testid="btn-shortcuts-legend"
              onClick={() => setShortcutsOpen((prev) => !prev)}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-semibold text-dim transition hover:border-teal-500/60 hover:text-heading"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-3.5 w-3.5 text-teal-500" />
              <span>?</span>
            </button>

            <button
              type="button"
              data-testid="btn-lang-toggle"
              onClick={toggleLang}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-bold text-body transition hover:border-teal-500/60 hover:text-heading"
              aria-label={`Switch language to ${lang === 'en' ? 'Vietnamese' : 'English'}`}
            >
              <Languages className="h-3.5 w-3.5 text-teal-500" />
              <span>{lang.toUpperCase()}</span>
            </button>

            <button
              type="button"
              data-testid="btn-theme-toggle"
              onClick={toggleTheme}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-bold text-body transition hover:border-amber-500/60 hover:text-heading"
              aria-label={`Switch to ${theme === 'dark' ? 'Daylight Light' : 'Dark Emerald'} theme`}
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light Mode</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-teal-600" />
                  <span className="hidden sm:inline">Dark Mode</span>
                </>
              )}
            </button>

            <a
              href="https://github.com/tvt987/aegispulse-distributed-sre"
              target="_blank"
              rel="noreferrer"
              className="surface-chip hidden items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold text-body transition hover:border-teal-500/60 hover:text-heading lg:inline-flex"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>{uiCopy.githubBtn}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>

            <button
              type="button"
              data-testid="btn-enterprise-license"
              onClick={() => setLicenseModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 px-2.5 py-1 font-mono text-[10.5px] font-extrabold text-slate-950 transition hover:brightness-110"
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span>{uiCopy.licenseBtnShort}</span>
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT: Persistent War-Room Hero Stage (NEVER unmounted!) + Deferred Deep Workbench */}
      <main className="mx-auto mt-2.5 max-w-[1408px] px-3 sm:px-4">
        <DstChaosArenaCanvas
          lang={lang}
          theme={theme}
          runtimeModeBadge={runtimeModeBadge}
          activeModule={activeModule}
          onSelectModule={handleSelectModule}
          docsOpen={docsOpen}
        />

        {mountWorkbench && (
          <Suspense
            fallback={
              <div className="surface-panel mt-4 rounded-2xl border p-6 text-center font-mono text-xs text-dim">
                Loading Deep SRE Workbench...
              </div>
            }
          >
            <WorkbenchDeepSuite
              activeModule={activeModule}
              onSelectModule={handleSelectModule}
              lang={lang}
              theme={theme}
              dotnetLive={false}
              pythonLive={false}
              runtimeModeLabel={runtimeModeBadge}
              onOpenLicenseModal={() => setLicenseModalOpen(true)}
            />
          </Suspense>
        )}
      </main>

      <footer className="border-hairline mx-auto mt-8 max-w-[1408px] border-t px-4 pt-4 text-xs text-dim">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
          <span>
            AegisPulse Distributed SRE · .NET 10 + Redis Lua + SQL Server ROWVERSION · Truong Van Tinh
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/tvt987/aegispulse-distributed-sre"
              target="_blank"
              rel="noreferrer"
              className="hover:text-heading"
            >
              GitHub Repository
            </a>
            <a href="mailto:tinhkun102@gmail.com" className="hover:text-heading">
              tinhkun102@gmail.com
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
