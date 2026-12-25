import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Copy, FileOutput, Archive } from 'lucide-react';

interface SaveAsModalProps {
  open: boolean;
  defaultProjectName: string;
  currentPage: number;
  pageCount: number;
  hasHiddenOcg: boolean;
  busy: boolean;
  onSaveAsWorkspaceProject: (newName: string, keepHistory: boolean) => void;
  onExportPdf: (opts: {
    fileName: string;
    pageScope: 'all' | 'current';
    visibleLayersOnly: boolean;
    bakeOcgVisibility: boolean;
  }) => void;
  onExportPackage: (fileName: string) => void;
  onClose: () => void;
}

export function SaveAsModal({
  open,
  defaultProjectName,
  currentPage,
  pageCount,
  hasHiddenOcg,
  busy,
  onSaveAsWorkspaceProject,
  onExportPdf,
  onExportPackage,
  onClose,
}: SaveAsModalProps) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'pdf' | 'workspace' | 'package'>('pdf');
  const [workspaceName, setWorkspaceName] = useState(`${defaultProjectName} - Rev`);
  const [keepHistory, setKeepHistory] = useState(true);

  const [pdfFileName, setPdfFileName] = useState(`${defaultProjectName}_marked.pdf`);
  const [pageScope, setPageScope] = useState<'all' | 'current'>('all');
  const [visibleLayersOnly, setVisibleLayersOnly] = useState(true);
  const [bakeOcg, setBakeOcg] = useState(hasHiddenOcg);

  const [pkgFileName, setPkgFileName] = useState(`${defaultProjectName}.ipdfproj`);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ backgroundColor: 'var(--glass-modal-backdrop)' }}
    >
      <div className="liquid-glass-sheet flex w-full max-w-lg flex-col overflow-hidden rounded-[26px] text-[var(--on-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--glass-divider)] px-5 py-3.5">
          <h2 className="text-base font-semibold">{t('saveAs.title')}</h2>
          <button
            type="button"
            data-tooltip={t('common.close')}
            aria-label={t('common.close')}
            onClick={onClose}
            className="liquid-glass-btn flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--glass-divider)] px-4 py-2.5">
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[var(--glass-well-bg)] p-1">
            <button
              type="button"
              onClick={() => setTab('pdf')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded-xl text-xs font-medium ${
                tab === 'pdf'
                  ? 'liquid-glass-btn-active'
                  : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)]'
              }`}
            >
              <FileOutput className="h-3.5 w-3.5" />
              {t('saveAs.tabPdf')}
            </button>
            <button
              type="button"
              onClick={() => setTab('workspace')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded-xl text-xs font-medium ${
                tab === 'workspace'
                  ? 'liquid-glass-btn-active'
                  : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)]'
              }`}
            >
              <Copy className="h-3.5 w-3.5" />
              {t('saveAs.tabWorkspace')}
            </button>
            <button
              type="button"
              onClick={() => setTab('package')}
              className={`flex h-8 items-center justify-center gap-1.5 rounded-xl text-xs font-medium ${
                tab === 'package'
                  ? 'liquid-glass-btn-active'
                  : 'text-[var(--on-surface-muted)] hover:bg-[var(--glass-btn-hover)]'
              }`}
            >
              <Archive className="h-3.5 w-3.5" />
              {t('saveAs.tabPackage')}
            </button>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {tab === 'pdf' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--on-surface-muted)]">
                  {t('saveAs.fileName')}
                </label>
                <input
                  type="text"
                  value={pdfFileName}
                  onChange={(e) => setPdfFileName(e.target.value)}
                  className="liquid-glass-input h-9 w-full rounded-xl px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPageScope('all')}
                  className={`h-9 rounded-full text-xs font-medium ${
                    pageScope === 'all' ? 'liquid-glass-btn-active' : 'liquid-glass-btn'
                  }`}
                >
                  {t('saveAs.allPages', { count: pageCount })}
                </button>
                <button
                  type="button"
                  onClick={() => setPageScope('current')}
                  className={`h-9 rounded-full text-xs font-medium ${
                    pageScope === 'current' ? 'liquid-glass-btn-active' : 'liquid-glass-btn'
                  }`}
                >
                  {t('saveAs.currentPage', { page: currentPage })}
                </button>
              </div>

              <label className="liquid-glass-card flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs">
                <span>{t('saveAs.visibleOnly')}</span>
                <input
                  type="checkbox"
                  checked={visibleLayersOnly}
                  onChange={(e) => setVisibleLayersOnly(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>

              <label className="liquid-glass-card flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs">
                <div>
                  <div>{t('saveAs.bakeOcg')}</div>
                  <div className="text-[11px] text-[var(--on-surface-muted)]">
                    {t('saveAs.bakeOcgHint')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={bakeOcg}
                  onChange={(e) => setBakeOcg(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[var(--primary)]"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-btn h-9 rounded-full px-4 text-xs font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy || !pdfFileName.trim()}
                  onClick={() =>
                    onExportPdf({
                      fileName: pdfFileName.trim().endsWith('.pdf')
                        ? pdfFileName.trim()
                        : `${pdfFileName.trim()}.pdf`,
                      pageScope,
                      visibleLayersOnly,
                      bakeOcgVisibility: bakeOcg,
                    })
                  }
                  className="liquid-glass-cta h-9 rounded-full px-5 text-xs font-semibold disabled:opacity-45"
                >
                  {busy ? t('saveAs.exporting') : t('saveAs.exportPdfBtn')}
                </button>
              </div>
            </>
          )}

          {tab === 'workspace' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--on-surface-muted)]">
                  {t('saveAs.newProjectName')}
                </label>
                <input
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  className="liquid-glass-input h-9 w-full rounded-xl px-3 text-sm"
                />
              </div>

              <label className="liquid-glass-card flex cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs">
                <span>{t('saveAs.keepHistory')}</span>
                <input
                  type="checkbox"
                  checked={keepHistory}
                  onChange={(e) => setKeepHistory(e.target.checked)}
                  className="h-4 w-4 accent-[var(--primary)]"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-btn h-9 rounded-full px-4 text-xs font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy || !workspaceName.trim()}
                  onClick={() => onSaveAsWorkspaceProject(workspaceName.trim(), keepHistory)}
                  className="liquid-glass-cta h-9 rounded-full px-5 text-xs font-semibold disabled:opacity-45"
                >
                  {t('saveAs.createCopyBtn')}
                </button>
              </div>
            </>
          )}

          {tab === 'package' && (
            <>
              <p className="text-xs text-[var(--on-surface-muted)]">{t('saveAs.packageDesc')}</p>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--on-surface-muted)]">
                  {t('saveAs.fileName')}
                </label>
                <input
                  type="text"
                  value={pkgFileName}
                  onChange={(e) => setPkgFileName(e.target.value)}
                  className="liquid-glass-input h-9 w-full rounded-xl px-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="liquid-glass-btn h-9 rounded-full px-4 text-xs font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy || !pkgFileName.trim()}
                  onClick={() =>
                    onExportPackage(
                      pkgFileName.trim().endsWith('.ipdfproj')
                        ? pkgFileName.trim()
                        : `${pkgFileName.trim()}.ipdfproj`
                    )
                  }
                  className="liquid-glass-cta h-9 rounded-full px-5 text-xs font-semibold disabled:opacity-45"
                >
                  {t('saveAs.exportPackageBtn')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
