import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  Language,
  LayerRecord,
  OcgLayerInfo,
  ProjectRecord,
  VersionNodeRecord,
} from '../types/models';
import { saveProjectBundle } from '../storage/db';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function loadPdfDocument(buffer: ArrayBuffer): Promise<PDFDocumentProxy> {
  // Clone bytes before handing to PDF.js worker so the stored ArrayBuffer never gets detached
  const data = new Uint8Array(buffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({
    data,
    enableXfa: false,
  });
  return loadingTask.promise;
}

export async function extractOcgLayers(pdfDoc: PDFDocumentProxy): Promise<OcgLayerInfo[]> {
  const config = await pdfDoc.getOptionalContentConfig();
  if (!config) return [];

  const groups = config.getGroups();
  if (!groups) return [];

  const order = config.getOrder();
  const orderedIds: string[] = [];

  const collectOrder = (items: unknown[] | null) => {
    if (!items) return;
    for (const item of items) {
      if (typeof item === 'string') {
        if (!orderedIds.includes(item)) orderedIds.push(item);
      } else if (Array.isArray(item)) {
        collectOrder(item);
      } else if (item && typeof item === 'object' && 'order' in item) {
        collectOrder((item as { order: unknown[] }).order);
      }
    }
  };
  collectOrder(order as unknown[] | null);

  for (const id of Object.keys(groups)) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }

  return orderedIds
    .filter((id) => groups[id])
    .map((id) => {
      const g = groups[id];
      return {
        id,
        name: g.name || id,
        visible: g.visible,
        defaultVisible: g.visible,
      };
    });
}

export async function buildOcgConfigWithOverrides(
  pdfDoc: PDFDocumentProxy,
  overrides: Record<string, boolean>
) {
  const config = await pdfDoc.getOptionalContentConfig();
  if (!config) return undefined;
  for (const [id, visible] of Object.entries(overrides)) {
    try {
      config.setVisibility(id, visible);
    } catch {
      // Ignore stale group IDs across PDF revisions
    }
  }
  return config;
}

export async function importPdfFiles(
  files: File[],
  lang: Language
): Promise<ProjectRecord[]> {
  const imported: ProjectRecord[] = [];

  for (const file of files) {
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) continue;

    const buffer = await file.arrayBuffer();
    const pdfDoc = await loadPdfDocument(buffer);
    const pageCount = pdfDoc.numPages;
    await pdfDoc.destroy();

    const now = new Date().toISOString();
    const projectId = crypto.randomUUID();
    const rootVersionId = crypto.randomUUID();
    const displayName = file.name.replace(/\.pdf$/i, '');

    const project: ProjectRecord = {
      id: projectId,
      name: displayName,
      fileName: file.name,
      fileSizeBytes: buffer.byteLength,
      pageCount,
      lastOpenedPage: 1,
      layerScopeMode: 'document',
      activeVersionNodeId: rootVersionId,
      createdAt: now,
      updatedAt: now,
    };

    const initialLayer: LayerRecord = {
      id: crypto.randomUUID(),
      projectId,
      name: lang === 'en' ? 'Site Markup' : '現場標註',
      scope: 'document',
      visible: true,
      locked: false,
      opacity: 1,
      order: 0,
      createdAt: now,
    };

    const rootVersion: VersionNodeRecord = {
      id: rootVersionId,
      projectId,
      parentId: null,
      timestamp: now,
      label: lang === 'en' ? 'v0 · Imported PDF' : 'v0 · 匯入原圖',
      note: file.name,
      kind: 'root',
      annotationCount: 0,
    };

    await saveProjectBundle({
      project,
      pdfBuffer: buffer,
      initialLayer,
      rootVersion,
    });

    imported.push(project);
  }

  return imported;
}
