import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import {
  exportProjectPackageData,
  importProjectPackageData,
} from '../storage/db';
import type {
  AnnotationRecord,
  CountGroupRecord,
  LayerRecord,
  PageConfigRecord,
  ProjectRecord,
  VersionNodeRecord,
  VersionSnapshotRecord,
} from '../types/models';

export interface ProjectPackageManifest {
  format: 'archpdf-project-v1';
  exportedAt: string;
  project: ProjectRecord;
  layers: LayerRecord[];
  pageConfigs: PageConfigRecord[];
  annotations: AnnotationRecord[];
  countGroups: CountGroupRecord[];
  versionNodes: VersionNodeRecord[];
  snapshots: VersionSnapshotRecord[];
}

export async function buildProjectPackageBlob(projectId: string): Promise<Blob> {
  const bundle = await exportProjectPackageData(projectId);
  const manifest: ProjectPackageManifest = {
    format: 'archpdf-project-v1',
    exportedAt: new Date().toISOString(),
    project: bundle.project,
    layers: bundle.layers,
    pageConfigs: bundle.pageConfigs,
    annotations: bundle.annotations,
    countGroups: bundle.countGroups,
    versionNodes: bundle.versionNodes,
    snapshots: bundle.snapshots,
  };

  const zipped = zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'base.pdf': new Uint8Array(bundle.pdfBuffer),
    },
    { level: 6 }
  );

  const bytes = new Uint8Array(zipped.byteLength);
  bytes.set(zipped);
  return new Blob([bytes.buffer], { type: 'application/octet-stream' });
}

export async function importProjectPackageFile(file: File): Promise<ProjectRecord> {
  const raw = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(raw);
  const manifestBytes = files['manifest.json'];
  const pdfBytes = files['base.pdf'];

  if (!manifestBytes || !pdfBytes) {
    throw new Error('Invalid .ipdfproj package: missing manifest.json or base.pdf');
  }

  const manifest = JSON.parse(strFromU8(manifestBytes)) as ProjectPackageManifest;
  if (manifest.format !== 'archpdf-project-v1') {
    throw new Error('Unsupported project package format');
  }

  const pdfCopy = new Uint8Array(pdfBytes.byteLength);
  pdfCopy.set(pdfBytes);

  return importProjectPackageData({
    project: manifest.project,
    pdfBuffer: pdfCopy.buffer,
    layers: manifest.layers ?? [],
    pageConfigs: manifest.pageConfigs ?? [],
    annotations: manifest.annotations ?? [],
    countGroups: manifest.countGroups ?? [],
    versionNodes: manifest.versionNodes ?? [],
    snapshots: manifest.snapshots ?? [],
  });
}

export async function shareOrDownloadBlob(blob: Blob, filename: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
