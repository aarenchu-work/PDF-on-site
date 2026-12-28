import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Language, ProjectRecord } from './types/models';
import { deleteProject, duplicateProject, listProjects } from './storage/db';
import { importPdfFiles } from './services/pdfService';
import { importProjectPackageFile } from './services/packageService';
import { createSampleBlueprintFile } from './services/sampleBlueprint';
import { initCadCore } from './wasm/cadCoreBridge';
import { Bookshelf } from './components/Bookshelf';
import { EditorWorkspace } from './components/EditorWorkspace';
import { HoverTooltipOverlay } from './components/HoverTooltipOverlay';
import {
  applyDocumentTheme,
  persistThemePreference,
  readSystemGlassTheme,
  readThemePreference,
  resolveGlassTheme,
  toggleThemePreference,
  type GlassTheme,
  type ThemePreference,
} from './state/theme';

export type { GlassTheme };

export function App() {
  const { t, i18n } = useTranslation();
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);
  const [wasmReady, setWasmReady] = useState<boolean>(false);
  const [importing, setImporting] = useState<boolean>(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    readThemePreference()
  );
  const [systemTheme, setSystemTheme] = useState<GlassTheme>(() =>
    readSystemGlassTheme()
  );
  const glassTheme = resolveGlassTheme(themePreference, systemTheme);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const syncSystemTheme = () => {
      setSystemTheme(mediaQuery.matches ? 'dark' : 'light');
    };
    syncSystemTheme();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', syncSystemTheme);
      return () => mediaQuery.removeEventListener('change', syncSystemTheme);
    }
    mediaQuery.addListener(syncSystemTheme);
    return () => mediaQuery.removeListener(syncSystemTheme);
  }, []);

  useEffect(() => {
    applyDocumentTheme(glassTheme);
    persistThemePreference(themePreference);
  }, [glassTheme, themePreference]);

  const handleToggleGlassTheme = useCallback(() => {
    setThemePreference((prev) => toggleThemePreference(prev, systemTheme));
  }, [systemTheme]);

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

  const handleLoadSample = useCallback(async () => {
    setImporting(true);
    try {
      const lang: Language = i18n.language === 'en' ? 'en' : 'zh-TW';
      const sampleFile = await createSampleBlueprintFile();
      const imported = await importPdfFiles([sampleFile], lang);
      await refreshProjects();
      if (imported.length === 1) {
        setActiveProject(imported[0]);
      }
    } finally {
      setImporting(false);
    }
  }, [i18n.language, refreshProjects]);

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
      <>
        <EditorWorkspace
          key={activeProject.id}
          project={activeProject}
          projects={projects}
          glassTheme={glassTheme}
          onToggleGlassTheme={handleToggleGlassTheme}
          onBack={() => {
            setActiveProject(null);
            void refreshProjects();
          }}
          onSelectProject={(nextProject) => {
            setActiveProject(nextProject);
            void refreshProjects();
          }}
          onRefreshProjects={refreshProjects}
          onProjectUpdated={(updated) => {
            setActiveProject(updated);
            setProjects((prev) =>
              prev.map((p) => (p.id === updated.id ? updated : p))
            );
          }}
        />
        <HoverTooltipOverlay />
      </>
    );
  }

  return (
    <>
      <Bookshelf
        projects={projects}
        wasmReady={wasmReady}
        importing={importing}
        glassTheme={glassTheme}
        onToggleGlassTheme={handleToggleGlassTheme}
        onImportFiles={handleImportFiles}
        onLoadSample={() => void handleLoadSample()}
        onOpenProject={setActiveProject}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onToggleLanguage={handleToggleLanguage}
      />
      <HoverTooltipOverlay />
    </>
  );
}

export default App;
