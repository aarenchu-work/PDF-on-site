import { useRef, useState } from 'react';
import type { DragEvent, ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FileText,
  FolderUp,
  Search,
  Copy,
  Trash2,
  Cpu,
  Languages,
  Upload,
  Sparkles,
  Sun,
  Moon,
} from 'lucide-react';
import type { Language, ProjectRecord } from '../types/models';
import type { GlassTheme } from '../App';

interface BookshelfProps {
  projects: ProjectRecord[];
  wasmReady: boolean;
  importing: boolean;
  glassTheme: GlassTheme;
  onToggleGlassTheme: () => void;
  onImportFiles: (files: File[]) => void;
  onLoadSample: () => void;
  onOpenProject: (project: ProjectRecord) => void;
  onDuplicateProject: (project: ProjectRecord) => void;
  onDeleteProject: (projectId: string) => void;
  onToggleLanguage: (next: Language) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function Bookshelf({
  projects,
  wasmReady,
  importing,
  glassTheme,
  onToggleGlassTheme,
  onImportFiles,
  onLoadSample,
  onOpenProject,
  onDuplicateProject,
  onDeleteProject,
  onToggleLanguage,
}: BookshelfProps) {
  const { t, i18n } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const currentLang: Language = i18n.language === 'en' ? 'en' : 'zh-TW';

  const filtered = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.fileName.toLowerCase().includes(q);
  });

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) onImportFiles(files);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) onImportFiles(files);
  };

  return (
    <div
      className="safe-area-top safe-area-bottom safe-area-x relative flex h-full w-full flex-col overflow-hidden bg-[var(--surface)] text-[var(--on-surface)] transition-colors duration-200"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {/* Subtle achromatic architectural dot grid (zero blue cast) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: 'radial-gradient(var(--glass-grid-line) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      {/* Floating Liquid Glass Header Capsule */}
      <header className="relative z-10 px-4 pt-3 sm:px-6 sm:pt-4">
        <div className="liquid-glass-capsule mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-3xl px-4 py-2.5 sm:rounded-full sm:px-5">
          <div className="flex items-center gap-3">
            <div className="liquid-glass-cta flex h-10 w-10 items-center justify-center rounded-full">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-[var(--on-surface)] sm:text-lg">
                  {t('app.title')}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--on-surface)]">
                  <Cpu className="h-3 w-3 text-[var(--accent-text)]" />
                  {wasmReady ? t('app.wasmReady') : t('app.wasmFallback')}
                </span>
              </div>
              <p className="text-xs text-[var(--on-surface-muted)]">{t('app.subtitle')}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggleGlassTheme}
              data-tooltip={glassTheme === 'dark' ? t('common.themeLight') : t('common.themeDark')}
              data-tooltip-placement="bottom"
              className="liquid-glass-btn inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
            >
              {glassTheme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-[var(--warning)]" />
                  {t('common.themeLight')}
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  {t('common.themeDark')}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={importing}
              onClick={onLoadSample}
              data-tooltip={t('bookshelf.loadSample')}
              data-tooltip-placement="bottom"
              className="liquid-glass-btn inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" />
              {t('bookshelf.loadSample')}
            </button>

            <button
              type="button"
              onClick={() => onToggleLanguage(currentLang === 'zh-TW' ? 'en' : 'zh-TW')}
              data-tooltip={t('common.languageTooltip')}
              data-tooltip-placement="bottom"
              className="liquid-glass-btn inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium"
            >
              <Languages className="h-3.5 w-3.5" />
              {t('common.language')}
            </button>

            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              data-tooltip={t('common.importHint')}
              data-tooltip-placement="bottom"
              className="liquid-glass-cta inline-flex h-9 items-center gap-2 rounded-full px-4 text-xs font-semibold disabled:opacity-60"
            >
              <FolderUp className="h-3.5 w-3.5" />
              {importing ? t('bookshelf.importing') : t('common.importFile')}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf,.ipdfproj"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--on-surface-muted)]">
              {t('bookshelf.header')}
            </h2>

            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--on-surface-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('bookshelf.searchPlaceholder')}
                className="liquid-glass-input h-10 w-full rounded-full pl-10 pr-4 text-sm placeholder-[var(--on-surface-muted)]"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="liquid-glass-sheet flex flex-col items-center justify-center rounded-[26px] px-6 py-16 text-center">
              <div className="liquid-glass-cta mb-4 flex h-14 w-14 items-center justify-center rounded-full">
                <Upload className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold text-[var(--on-surface)]">
                {t('bookshelf.emptyTitle')}
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-[var(--on-surface-muted)]">
                {t('bookshelf.emptyDesc')}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={importing}
                  onClick={onLoadSample}
                  className="liquid-glass-btn inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4 text-[var(--accent-text)]" />
                  {importing ? t('bookshelf.loadingSample') : t('bookshelf.loadSample')}
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="liquid-glass-cta inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50"
                >
                  <FolderUp className="h-4 w-4" />
                  {t('common.importFile')}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((project) => (
                <div
                  key={project.id}
                  className="liquid-glass-sheet group flex flex-col justify-between rounded-[22px] p-4 transition-all duration-200 hover:-translate-y-0.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProject(project)}
                    className="text-left focus:outline-none"
                  >
                    {/* Blueprint Thumbnail Visual Header */}
                    <div className="liquid-glass-card relative mb-3.5 flex h-24 items-center justify-between overflow-hidden rounded-2xl px-4">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 opacity-60"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, var(--glass-grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--glass-grid-line) 1px, transparent 1px)',
                          backgroundSize: '18px 18px',
                        }}
                      />
                      <div className="relative flex items-center gap-2.5">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)]">
                          <FileText className="h-5 w-5 text-[var(--accent-text)]" />
                        </div>
                        <div className="text-[11px] font-medium text-[var(--on-surface-muted)]">
                          <div className="uppercase tracking-wider text-[var(--on-surface)]">
                            PDF BLUEPRINT
                          </div>
                          <div className="tabular-nums">{formatBytes(project.fileSizeBytes)}</div>
                        </div>
                      </div>
                      <span className="tabular-nums relative shrink-0 rounded-full border border-[var(--glass-btn-border)] bg-[var(--glass-btn-bg)] px-2.5 py-1 text-xs font-medium text-[var(--on-surface)]">
                        {project.pageCount} {t('common.pages')}
                      </span>
                    </div>

                    <div className="line-clamp-1 text-base font-semibold text-[var(--on-surface)]">
                      {project.name}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[var(--on-surface-muted)]">
                      {project.fileName}
                    </p>
                    <div className="tabular-nums mt-2.5 flex items-center justify-between text-xs text-[var(--on-surface-muted)]">
                      <span>
                        {t('bookshelf.lastOpened')}: P.{project.lastOpenedPage}
                      </span>
                      <span>{new Date(project.updatedAt).toLocaleDateString()}</span>
                    </div>
                  </button>

                  <div className="mt-3.5 flex items-center justify-end gap-2 border-t border-[var(--glass-divider)] pt-3">
                    <button
                      type="button"
                      data-tooltip={t('common.duplicate')}
                      aria-label={t('common.duplicate')}
                      onClick={() => onDuplicateProject(project)}
                      className="liquid-glass-btn inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {t('common.duplicate')}
                    </button>

                    {confirmDeleteId === project.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteProject(project.id);
                        }}
                        className="inline-flex h-8 items-center rounded-full border border-[var(--error)] bg-[#fb7185]/18 px-3 text-xs font-medium text-[var(--error-text)]"
                      >
                        {t('common.confirm')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-tooltip={t('common.delete')}
                        aria-label={t('common.delete')}
                        onClick={() => setConfirmDeleteId(project.id)}
                        className="liquid-glass-btn inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--error)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Drag & Drop Overlay */}
      {dragActive && (
        <div className="liquid-glass-sheet pointer-events-none absolute inset-4 z-50 flex items-center justify-center rounded-[28px] border-2 border-dashed border-[var(--primary)]">
          <div className="liquid-glass-capsule rounded-3xl px-8 py-6 text-center">
            <FolderUp className="mx-auto mb-2 h-8 w-8 text-[var(--primary)]" />
            <p className="text-base font-semibold text-[var(--on-surface)]">
              {t('common.dropHere')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
