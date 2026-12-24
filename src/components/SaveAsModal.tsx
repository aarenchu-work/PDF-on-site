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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex w-full max-w-lg flex-col overflow-hidden rounded-[8px] border border-[#475569] bg-[#111c36] text-[#dae2fd]">
        <div className="flex items-center justify-between border-b border-[#475569]/70 px-4 py-3">
          <h2 className="text-base font-semibold">{t('saveAs.title')}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#475569] bg-[#0b1326]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 border-b border-[#475569]/60 p-3">
          <button
            type="button"
            onClick={() => setTab('pdf')}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-[8px] border text-xs font-medium ${
              tab === 'pdf'
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
            }`}
          >
            <FileOutput className="h-3.5 w-3.5" />
            {t('saveAs.tabPdf')}
          </button>
          <button
            type="button"
            onClick={() => setTab('workspace')}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-[8px] border text-xs font-medium ${
              tab === 'workspace'
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
            }`}
          >
            <Copy className="h-3.5 w-3.5" />
            {t('saveAs.tabWorkspace')}
          </button>
          <button
            type="button"
            onClick={() => setTab('package')}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-[8px] border text-xs font-medium ${
              tab === 'package'
                ? 'border-[#2665fd] bg-[#2665fd] text-white'
                : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            {t('saveAs.tabPackage')}
          </button>
        </div>

        <div className="space-y-4 p-4">
          {tab === 'pdf' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#93a3c8]">
                  {t('saveAs.fileName')}
                </label>
                <input
                  type="text"
                  value={pdfFileName}
                  onChange={(e) => setPdfFileName(e.target.value)}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-sm text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPageScope('all')}
                  className={`h-9 rounded-[8px] border text-xs font-medium ${
                    pageScope === 'all'
                      ? 'border-[#2665fd] bg-[#2665fd] text-white'
                      : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
                  }`}
                >
                  {t('saveAs.allPages', { count: pageCount })}
                </button>
                <button
                  type="button"
                  onClick={() => setPageScope('current')}
                  className={`h-9 rounded-[8px] border text-xs font-medium ${
                    pageScope === 'current'
                      ? 'border-[#2665fd] bg-[#2665fd] text-white'
                      : 'border-[#475569] bg-[#0b1326] text-[#dae2fd]'
                  }`}
                >
                  {t('saveAs.currentPage', { page: currentPage })}
                </button>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2.5 text-xs">
                <span>{t('saveAs.visibleOnly')}</span>
                <input
                  type="checkbox"
                  checked={visibleLayersOnly}
                  onChange={(e) => setVisibleLayersOnly(e.target.checked)}
                  className="h-4 w-4 accent-[#2665fd]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2.5 text-xs">
                <div>
                  <div>{t('saveAs.bakeOcg')}</div>
                  <div className="text-[11px] text-[#93a3c8]">{t('saveAs.bakeOcgHint')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={bakeOcg}
                  onChange={(e) => setBakeOcg(e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#2665fd]"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-xs"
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
                  className="h-9 rounded-[8px] bg-[#2665fd] px-4 text-xs font-medium text-white disabled:opacity-50"
                >
                  {busy ? t('saveAs.exporting') : t('saveAs.exportPdfBtn')}
                </button>
              </div>
            </>
          )}

          {tab === 'workspace' && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#93a3c8]">
                  {t('saveAs.newProjectName')}
                </label>
                <input
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-sm text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 py-2.5 text-xs">
                <span>{t('saveAs.keepHistory')}</span>
                <input
                  type="checkbox"
                  checked={keepHistory}
                  onChange={(e) => setKeepHistory(e.target.checked)}
                  className="h-4 w-4 accent-[#2665fd]"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-xs"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy || !workspaceName.trim()}
                  onClick={() => onSaveAsWorkspaceProject(workspaceName.trim(), keepHistory)}
                  className="h-9 rounded-[8px] bg-[#2665fd] px-4 text-xs font-medium text-white disabled:opacity-50"
                >
                  {t('saveAs.createCopyBtn')}
                </button>
              </div>
            </>
          )}

          {tab === 'package' && (
            <>
              <p className="text-xs text-[#93a3c8]">{t('saveAs.packageDesc')}</p>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#93a3c8]">
                  {t('saveAs.fileName')}
                </label>
                <input
                  type="text"
                  value={pkgFileName}
                  onChange={(e) => setPkgFileName(e.target.value)}
                  className="h-9 w-full rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-sm text-[#dae2fd] focus:border-[#2665fd] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-[8px] border border-[#475569] bg-[#0b1326] px-3 text-xs"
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
                  className="h-9 rounded-[8px] bg-[#2665fd] px-4 text-xs font-medium text-white disabled:opacity-50"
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
