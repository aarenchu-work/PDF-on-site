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
} from 'lucide-react';
import type { Language, ProjectRecord } from '../types/models';

interface BookshelfProps {
  projects: ProjectRecord[];
  wasmReady: boolean;
  importing: boolean;
  onImportFiles: (files: File[]) => void;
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
  onImportFiles,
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
      className="safe-area-top safe-area-bottom safe-area-x relative flex h-full w-full flex-col bg-[#0b1326] text-[#dae2fd]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#475569]/60 bg-[#0b1326] px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36]">
            <FileText className="h-5 w-5 text-[#2665fd]" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold tracking-tight text-[#dae2fd]">
                {t('app.title')}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-[8px] border border-[#475569] bg-[#111c36] px-2 py-0.5 text-[11px] font-medium text-[#dae2fd]">
                <Cpu className="h-3 w-3 text-[#2665fd]" />
                {wasmReady ? t('app.wasmReady') : t('app.wasmFallback')}
              </span>
            </div>
            <p className="text-xs text-[#93a3c8]">{t('app.subtitle')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onToggleLanguage(currentLang === 'zh-TW' ? 'en' : 'zh-TW')}
            className="inline-flex h-10 items-center gap-1.5 rounded-[8px] border border-[#475569] bg-[#111c36] px-3 text-sm font-medium text-[#dae2fd] hover:bg-[#172442]"
          >
            <Languages className="h-4 w-4" />
            {t('common.language')}
          </button>

          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center gap-2 rounded-[8px] bg-[#2665fd] px-4 text-sm font-medium text-white hover:bg-[#1d54dc] disabled:opacity-60"
          >
            <FolderUp className="h-4 w-4" />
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
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-5 py-5">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xs font-medium uppercase tracking-wider text-[#93a3c8]">
              {t('bookshelf.header')}
            </h2>

            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#93a3c8]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('bookshelf.searchPlaceholder')}
                className="h-10 w-full rounded-[8px] border border-[#475569] bg-[#111c36] pl-9 pr-3 text-sm text-[#dae2fd] placeholder-[#93a3c8] focus:border-[#2665fd] focus:outline-none"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[8px] border border-[#475569] bg-[#111c36] px-6 py-16 text-center">
              <Upload className="mb-3 h-9 w-9 text-[#93a3c8]" />
              <h3 className="text-base font-semibold text-[#dae2fd]">
                {t('bookshelf.emptyTitle')}
              </h3>
              <p className="mt-1.5 max-w-md text-sm text-[#93a3c8]">
                {t('bookshelf.emptyDesc')}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-[8px] bg-[#2665fd] px-4 text-sm font-medium text-white hover:bg-[#1d54dc]"
              >
                <FolderUp className="h-4 w-4" />
                {t('common.importFile')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((project) => (
                <div
                  key={project.id}
                  className="flex flex-col justify-between rounded-[8px] border border-[#475569] bg-[#111c36] p-4 transition-colors hover:border-[#2665fd]"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProject(project)}
                    className="text-left focus:outline-none"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-base font-semibold text-[#dae2fd]">
                        {project.name}
                      </span>
                      <span className="shrink-0 rounded-[8px] border border-[#475569] bg-[#0b1326] px-2 py-0.5 text-xs font-medium text-[#dae2fd]">
                        {project.pageCount} {t('common.pages')}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[#93a3c8]">{project.fileName}</p>
                    <div className="mt-3 flex items-center justify-between text-xs text-[#93a3c8]">
                      <span>{formatBytes(project.fileSizeBytes)}</span>
                      <span>
                        {t('bookshelf.lastOpened')}: P.{project.lastOpenedPage}
                      </span>
                    </div>
                  </button>

                  <div className="mt-4 flex items-center justify-between border-t border-[#475569]/50 pt-3">
                    <span className="text-[11px] text-[#93a3c8]">
                      {new Date(project.updatedAt).toLocaleDateString()}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        title={t('common.duplicate')}
                        onClick={() => onDuplicateProject(project)}
                        className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[#475569] bg-[#0b1326] px-2.5 text-xs font-medium text-[#dae2fd] hover:bg-[#172442]"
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
                          className="inline-flex h-8 items-center rounded-[8px] border border-[#ffb4ab] bg-[#ffb4ab]/15 px-2.5 text-xs font-medium text-[#ffb4ab]"
                        >
                          {t('common.confirm')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          title={t('common.delete')}
                          onClick={() => setConfirmDeleteId(project.id)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#0b1326] text-[#ffb4ab] hover:bg-[#172442]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Drag & Drop Overlay */}
      {dragActive && (
        <div className="pointer-events-none absolute inset-4 z-50 flex items-center justify-center rounded-[8px] border-2 border-dashed border-[#2665fd] bg-[#0b1326]/90">
          <div className="rounded-[8px] border border-[#475569] bg-[#111c36] px-6 py-4 text-center">
            <FolderUp className="mx-auto mb-2 h-8 w-8 text-[#2665fd]" />
            <p className="text-base font-semibold text-[#dae2fd]">{t('common.dropHere')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
