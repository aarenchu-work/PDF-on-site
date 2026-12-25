import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Language, ProjectRecord } from './types/models';
import { deleteProject, duplicateProject, listProjects } from './storage/db';
import { importPdfFiles } from './services/pdfService';
import { importProjectPackageFile } from './services/packageService';
import { initCadCore } from './wasm/cadCoreBridge';
import { Bookshelf } from './components/Bookshelf';
import { EditorWorkspace } from './components/EditorWorkspace';

export type GlassTheme = 'dark' | 'light';

export function App() {
  const { t, i18n } = useTranslation();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [wasmReady, setWasmReady] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [glassTheme, setGlassTheme] = useState<GlassTheme>(() => {
    const saved = window.localStorage.getItem('archpdf-glass-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = glassTheme;
    window.localStorage.setItem('archpdf-glass-theme', glassTheme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', glassTheme === 'light' ? '#eef0f4' : '#0d0d10');
    }
  }, [glassTheme]);

  const handleToggleGlassTheme = useCallback(() => {
    setGlassTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshProjects = useCallback(async () => {
    const list = await listProjects();
    setProjects(list);
  }, []);

  useEffect(() => {
    void initCadCore().then(setWasmReady);
    void refreshProjects();
  }, [refreshProjects]);

  const handleToggleLanguage = useCallback(
    (next: Language) => {
      void i18n.changeLanguage(next);
      window.localStorage.setItem('archpdf-lang', next);
    },
    [i18n]
  );

  const handleImportFiles = useCallback(
    async (files: File[]) => {
      setImporting(true);
      try {
        const lang: Language = i18n.language === 'en' ? 'en' : 'zh-TW';
        const pdfFiles = files.filter(
          (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
        );
        const pkgFiles = files.filter((f) =>
          f.name.toLowerCase().endsWith('.ipdfproj')
        );

        const importedPdfs = pdfFiles.length > 0 ? await importPdfFiles(pdfFiles, lang) : [];
        const importedPkgs: ProjectRecord[] = [];
        for (const pkg of pkgFiles) {
          importedPkgs.push(await importProjectPackageFile(pkg));
        }

        const allImported = [...importedPdfs, ...importedPkgs];
        await refreshProjects();
        if (allImported.length === 1) {
          setActiveProject(allImported[0]);
        }
      } finally {
        setImporting(false);
      }
    },
    [i18n.language, refreshProjects]
  );

  const handleDuplicateProject = useCallback(
    async (project: ProjectRecord) => {
      const suffix = t('bookshelf.copySuffix');
      await duplicateProject(project.id, `${project.name} (${suffix})`);
      await refreshProjects();
    },
    [refreshProjects, t]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      await deleteProject(projectId);
      await refreshProjects();
    },
    [refreshProjects]
  );

  if (activeProject) {
    return (
      <EditorWorkspace
        project={activeProject}
        glassTheme={glassTheme}
        onToggleGlassTheme={handleToggleGlassTheme}
        onBack={() => {
          setActiveProject(null);
          void refreshProjects();
        }}
        onProjectUpdated={(updated) => {
          setActiveProject(updated);
          setProjects((prev) =>
            prev.map((p) => (p.id === updated.id ? updated : p))
          );
        }}
        onToggleLanguage={handleToggleLanguage}
      />
    );
  }

  return (
    <Bookshelf
      projects={projects}
      wasmReady={wasmReady}
      importing={importing}
      glassTheme={glassTheme}
      onToggleGlassTheme={handleToggleGlassTheme}
      onImportFiles={handleImportFiles}
      onOpenProject={setActiveProject}
      onDuplicateProject={handleDuplicateProject}
      onDeleteProject={handleDeleteProject}
      onToggleLanguage={handleToggleLanguage}
    />
  );
}

export default App;
