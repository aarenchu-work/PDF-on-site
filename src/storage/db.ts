import type {
  AnnotationRecord,
  CalibrationResult,
  CountGroupRecord,
  LayerRecord,
  PageConfigRecord,
  ProjectRecord,
  SimilarityTransform2D,
  VersionNodeRecord,
  VersionSnapshotPayload,
  VersionSnapshotRecord,
} from '../types/models';
import { transformPoints } from '../wasm/cadCoreBridge';

const DB_NAME = 'archpdf_studio_db';
const DB_VERSION = 2;

interface PdfBinaryRecord {
  projectId: string;
  buffer: ArrayBuffer;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('pdfBinaries')) {
        db.createObjectStore('pdfBinaries', { keyPath: 'projectId' });
      }
      if (!db.objectStoreNames.contains('pageConfigs')) {
        const store = db.createObjectStore('pageConfigs', { keyPath: 'id' });
        store.createIndex('byProject', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('layers')) {
        const store = db.createObjectStore('layers', { keyPath: 'id' });
        store.createIndex('byProject', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('versionNodes')) {
        const store = db.createObjectStore('versionNodes', { keyPath: 'id' });
        store.createIndex('byProject', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('versionSnapshots')) {
        const store = db.createObjectStore('versionSnapshots', { keyPath: 'nodeId' });
        store.createIndex('byProject', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('annotations')) {
        const store = db.createObjectStore('annotations', { keyPath: 'id' });
        store.createIndex('byProjectPage', ['projectId', 'pageNumber'], { unique: false });
      }
      if (!db.objectStoreNames.contains('countGroups')) {
        const store = db.createObjectStore('countGroups', { keyPath: 'id' });
        store.createIndex('byProject', 'projectId', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });

  return dbPromise;
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await openDb();
  const tx = db.transaction('projects', 'readonly');
  const items = await txPromise(tx.objectStore('projects').getAll() as IDBRequest<ProjectRecord[]>);
  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(projectId: string): Promise<ProjectRecord | undefined> {
  const db = await openDb();
  const tx = db.transaction('projects', 'readonly');
  return txPromise(tx.objectStore('projects').get(projectId) as IDBRequest<ProjectRecord | undefined>);
}

export async function saveProjectBundle(params: {
  project: ProjectRecord;
  pdfBuffer: ArrayBuffer;
  initialLayer: LayerRecord;
  rootVersion: VersionNodeRecord;
}): Promise<void> {
  const db = await openDb();
  const snapshot: VersionSnapshotRecord = {
    nodeId: params.rootVersion.id,
    projectId: params.project.id,
    payload: {
      layers: [params.initialLayer],
      pageConfigs: [],
      annotations: [],
      countGroups: [],
    },
  };
  const tx = db.transaction(
    ['projects', 'pdfBinaries', 'layers', 'versionNodes', 'versionSnapshots'],
    'readwrite'
  );
  tx.objectStore('projects').put(params.project);
  tx.objectStore('pdfBinaries').put({
    projectId: params.project.id,
    buffer: params.pdfBuffer,
  } satisfies PdfBinaryRecord);
  tx.objectStore('layers').put(params.initialLayer);
  tx.objectStore('versionNodes').put(params.rootVersion);
  tx.objectStore('versionSnapshots').put(snapshot);
  await waitTx(tx);
}

export async function updateProject(project: ProjectRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('projects', 'readwrite');
  tx.objectStore('projects').put(project);
  await waitTx(tx);
}

export async function replaceProjectPdfBinary(
  projectId: string,
  buffer: ArrayBuffer,
  pageCount: number,
  fileName: string
): Promise<ProjectRecord | undefined> {
  const project = await getProject(projectId);
  if (!project) return undefined;
  const updated: ProjectRecord = {
    ...project,
    fileName,
    fileSizeBytes: buffer.byteLength,
    pageCount,
    lastOpenedPage: Math.min(project.lastOpenedPage, pageCount),
    updatedAt: new Date().toISOString(),
  };
  const db = await openDb();
  const tx = db.transaction(['projects', 'pdfBinaries'], 'readwrite');
  tx.objectStore('projects').put(updated);
  tx.objectStore('pdfBinaries').put({ projectId, buffer });
  await waitTx(tx);
  return updated;
}

export async function getPdfBinary(projectId: string): Promise<ArrayBuffer | null> {
  const db = await openDb();
  const tx = db.transaction('pdfBinaries', 'readonly');
  const rec = await txPromise(
    tx.objectStore('pdfBinaries').get(projectId) as IDBRequest<PdfBinaryRecord | undefined>
  );
  return rec ? rec.buffer : null;
}

export async function getPageConfig(
  projectId: string,
  pageNumber: number
): Promise<PageConfigRecord> {
  const id = `${projectId}:${pageNumber}`;
  const db = await openDb();
  const tx = db.transaction('pageConfigs', 'readonly');
  const existing = await txPromise(
    tx.objectStore('pageConfigs').get(id) as IDBRequest<PageConfigRecord | undefined>
  );
  if (existing) return existing;
  return {
    id,
    projectId,
    pageNumber,
    calibration: null,
    ocgVisibility: {},
    baseOpacity: 1,
  };
}

export async function listProjectPageConfigs(projectId: string): Promise<PageConfigRecord[]> {
  const db = await openDb();
  const tx = db.transaction('pageConfigs', 'readonly');
  return txPromise(
    tx.objectStore('pageConfigs').index('byProject').getAll(projectId) as IDBRequest<
      PageConfigRecord[]
    >
  );
}

export async function savePageConfig(config: PageConfigRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('pageConfigs', 'readwrite');
  tx.objectStore('pageConfigs').put(config);
  await waitTx(tx);
}

export async function applyCalibrationToAllPages(
  projectId: string,
  pageCount: number,
  calibration: CalibrationResult
): Promise<void> {
  const existingConfigs = await listProjectPageConfigs(projectId);
  const byPage = new Map(existingConfigs.map((c) => [c.pageNumber, c]));
  const db = await openDb();
  const tx = db.transaction('pageConfigs', 'readwrite');
  const store = tx.objectStore('pageConfigs');

  for (let p = 1; p <= pageCount; p++) {
    const prev = byPage.get(p);
    store.put({
      id: `${projectId}:${p}`,
      projectId,
      pageNumber: p,
      ocgVisibility: prev?.ocgVisibility ?? {},
      baseOpacity: prev?.baseOpacity ?? 1,
      calibration: { ...calibration },
    } satisfies PageConfigRecord);
  }
  await waitTx(tx);
}

export async function listProjectLayers(projectId: string): Promise<LayerRecord[]> {
  const db = await openDb();
  const tx = db.transaction('layers', 'readonly');
  const index = tx.objectStore('layers').index('byProject');
  const rows = await txPromise(index.getAll(projectId) as IDBRequest<LayerRecord[]>);
  return rows.sort((a, b) => a.order - b.order);
}

export async function saveLayer(layer: LayerRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('layers', 'readwrite');
  tx.objectStore('layers').put(layer);
  await waitTx(tx);
}

export async function saveLayersBulk(layers: LayerRecord[]): Promise<void> {
  if (layers.length === 0) return;
  const db = await openDb();
  const tx = db.transaction('layers', 'readwrite');
  const store = tx.objectStore('layers');
  for (const layer of layers) store.put(layer);
  await waitTx(tx);
}

export async function deleteLayerAndAnnotations(
  projectId: string,
  layerId: string
): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(['layers', 'annotations'], 'readwrite');
  tx.objectStore('layers').delete(layerId);

  const annStore = tx.objectStore('annotations');
  const index = annStore.index('byProjectPage');
  const range = IDBKeyRange.bound([projectId, 0], [projectId, Number.MAX_SAFE_INTEGER]);
  const cursorReq = index.openCursor(range);
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      const rec = cursor.value as AnnotationRecord;
      if (rec.layerId === layerId) {
        cursor.delete();
      }
      cursor.continue();
    }
  };

  await waitTx(tx);
}

export async function listPageAnnotations(
  projectId: string,
  pageNumber: number
): Promise<AnnotationRecord[]> {
  const db = await openDb();
  const tx = db.transaction('annotations', 'readonly');
  const index = tx.objectStore('annotations').index('byProjectPage');
  const rows = await txPromise(
    index.getAll([projectId, pageNumber]) as IDBRequest<AnnotationRecord[]>
  );
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function listAllProjectAnnotations(projectId: string): Promise<AnnotationRecord[]> {
  const db = await openDb();
  const tx = db.transaction('annotations', 'readonly');
  const range = IDBKeyRange.bound([projectId, 0], [projectId, Number.MAX_SAFE_INTEGER]);
  const rows = await txPromise(
    tx.objectStore('annotations').index('byProjectPage').getAll(range) as IDBRequest<
      AnnotationRecord[]
    >
  );
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function saveAnnotation(item: AnnotationRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('annotations', 'readwrite');
  tx.objectStore('annotations').put(item);
  await waitTx(tx);
}

export async function saveAnnotationsBulk(items: AnnotationRecord[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDb();
  const tx = db.transaction('annotations', 'readwrite');
  const store = tx.objectStore('annotations');
  for (const item of items) store.put(item);
  await waitTx(tx);
}

export async function deleteAnnotation(annotationId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('annotations', 'readwrite');
  tx.objectStore('annotations').delete(annotationId);
  await waitTx(tx);
}

export async function listCountGroups(projectId: string): Promise<CountGroupRecord[]> {
  const db = await openDb();
  const tx = db.transaction('countGroups', 'readonly');
  const rows = await txPromise(
    tx.objectStore('countGroups').index('byProject').getAll(projectId) as IDBRequest<
      CountGroupRecord[]
    >
  );
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function saveCountGroup(group: CountGroupRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('countGroups', 'readwrite');
  tx.objectStore('countGroups').put(group);
  await waitTx(tx);
}

export async function deleteCountGroup(groupId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('countGroups', 'readwrite');
  tx.objectStore('countGroups').delete(groupId);
  await waitTx(tx);
}

export async function listProjectVersionNodes(projectId: string): Promise<VersionNodeRecord[]> {
  const db = await openDb();
  const tx = db.transaction('versionNodes', 'readonly');
  const index = tx.objectStore('versionNodes').index('byProject');
  const rows = await txPromise(index.getAll(projectId) as IDBRequest<VersionNodeRecord[]>);
  return rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function createVersionCheckpoint(params: {
  projectId: string;
  parentId: string | null;
  label: string;
  note: string;
  kind: 'milestone' | 'auto';
}): Promise<VersionNodeRecord> {
  const [layers, pageConfigs, annotations, countGroups] = await Promise.all([
    listProjectLayers(params.projectId),
    listProjectPageConfigs(params.projectId),
    listAllProjectAnnotations(params.projectId),
    listCountGroups(params.projectId),
  ]);

  const now = new Date().toISOString();
  const nodeId = crypto.randomUUID();

  const node: VersionNodeRecord = {
    id: nodeId,
    projectId: params.projectId,
    parentId: params.parentId,
    timestamp: now,
    label: params.label,
    note: params.note,
    kind: params.kind,
    annotationCount: annotations.length,
  };

  const snapshot: VersionSnapshotRecord = {
    nodeId,
    projectId: params.projectId,
    payload: {
      layers,
      pageConfigs,
      annotations,
      countGroups,
    },
  };

  const project = await getProject(params.projectId);
  const db = await openDb();
  const tx = db.transaction(
    ['versionNodes', 'versionSnapshots', 'projects'],
    'readwrite'
  );
  tx.objectStore('versionNodes').put(node);
  tx.objectStore('versionSnapshots').put(snapshot);
  if (project) {
    tx.objectStore('projects').put({
      ...project,
      activeVersionNodeId: nodeId,
      updatedAt: now,
    });
  }
  await waitTx(tx);
  return node;
}

export async function getVersionSnapshot(
  nodeId: string
): Promise<VersionSnapshotPayload | null> {
  const db = await openDb();
  const tx = db.transaction('versionSnapshots', 'readonly');
  const rec = await txPromise(
    tx.objectStore('versionSnapshots').get(nodeId) as IDBRequest<
      VersionSnapshotRecord | undefined
    >
  );
  return rec ? rec.payload : null;
}

export async function checkoutVersionNode(
  projectId: string,
  nodeId: string
): Promise<VersionSnapshotPayload | null> {
  const payload = await getVersionSnapshot(nodeId);
  if (!payload) return null;

  const [oldLayers, oldPageConfigs, oldAnnotations, oldGroups, project] = await Promise.all([
    listProjectLayers(projectId),
    listProjectPageConfigs(projectId),
    listAllProjectAnnotations(projectId),
    listCountGroups(projectId),
    getProject(projectId),
  ]);

  const db = await openDb();
  const tx = db.transaction(
    ['layers', 'pageConfigs', 'annotations', 'countGroups', 'projects'],
    'readwrite'
  );

  const layerStore = tx.objectStore('layers');
  for (const l of oldLayers) layerStore.delete(l.id);
  for (const l of payload.layers) layerStore.put(l);

  const cfgStore = tx.objectStore('pageConfigs');
  for (const c of oldPageConfigs) cfgStore.delete(c.id);
  for (const c of payload.pageConfigs) cfgStore.put(c);

  const annStore = tx.objectStore('annotations');
  for (const a of oldAnnotations) annStore.delete(a.id);
  for (const a of payload.annotations) annStore.put(a);

  const grpStore = tx.objectStore('countGroups');
  for (const g of oldGroups) grpStore.delete(g.id);
  for (const g of payload.countGroups) grpStore.put(g);

  if (project) {
    tx.objectStore('projects').put({
      ...project,
      activeVersionNodeId: nodeId,
      updatedAt: new Date().toISOString(),
    });
  }

  await waitTx(tx);
  return payload;
}

export async function copyLayersBetweenPagesOrProjects(params: {
  sourceProjectId: string;
  sourcePageNumber: number;
  sourceLayerIds: string[];
  targetProjectId: string;
  targetPageNumbers: number[];
  newLayerPrefix?: string;
  copyCalibrationIfMissing?: boolean;
  preserveTimestamps?: boolean;
  alignment?: SimilarityTransform2D | null;
}): Promise<{ copiedLayerCount: number; copiedAnnotationCount: number }> {
  const [srcLayers, srcAnns, srcPageCfg, srcGroups, targetLayers, targetGroups] =
    await Promise.all([
      listProjectLayers(params.sourceProjectId),
      listPageAnnotations(params.sourceProjectId, params.sourcePageNumber),
      getPageConfig(params.sourceProjectId, params.sourcePageNumber),
      listCountGroups(params.sourceProjectId),
      listProjectLayers(params.targetProjectId),
      listCountGroups(params.targetProjectId),
    ]);

  const selectedLayers = srcLayers.filter((l) => params.sourceLayerIds.includes(l.id));
  if (selectedLayers.length === 0 || params.targetPageNumbers.length === 0) {
    return { copiedLayerCount: 0, copiedAnnotationCount: 0 };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const nowPeriod = now.getHours() < 12 ? 'AM' : 'PM';

  // Ensure referenced count groups exist on target project
  const groupIdMap = new Map<string, string>();
  const targetGroupsByName = new Map(targetGroups.map((g) => [g.name, g]));
  const groupsToSave: CountGroupRecord[] = [];

  for (const sg of srcGroups) {
    const existing = targetGroupsByName.get(sg.name);
    if (existing) {
      groupIdMap.set(sg.id, existing.id);
    } else {
      const newId = crypto.randomUUID();
      groupIdMap.set(sg.id, newId);
      groupsToSave.push({
        ...sg,
        id: newId,
        projectId: params.targetProjectId,
      });
    }
  }

  let maxOrder = targetLayers.reduce((m, l) => Math.max(m, l.order), -1);
  const newLayers: LayerRecord[] = [];
  const newAnnotations: AnnotationRecord[] = [];

  for (const targetPage of params.targetPageNumbers) {
    for (const srcLayer of selectedLayers) {
      const layerAnns = srcAnns.filter((a) => a.layerId === srcLayer.id);
      maxOrder += 1;
      const newLayerId = crypto.randomUUID();
      const scope = params.targetPageNumbers.length === 1 ? targetPage : 'document';
      const suffix = params.newLayerPrefix ? ` (${params.newLayerPrefix})` : '';

      newLayers.push({
        id: newLayerId,
        projectId: params.targetProjectId,
        name: `${srcLayer.name}${suffix}`,
        scope:
          params.sourceProjectId === params.targetProjectId ? targetPage : scope,
        visible: true,
        locked: false,
        opacity: srcLayer.opacity,
        order: maxOrder,
        createdAt: nowIso,
      });

      for (const ann of layerAnns) {
        const mappedPoints = params.alignment
          ? transformPoints(ann.points, params.alignment)
          : ann.points.map((p) => ({ ...p }));

        newAnnotations.push({
          ...ann,
          id: crypto.randomUUID(),
          projectId: params.targetProjectId,
          pageNumber: targetPage,
          layerId: newLayerId,
          points: mappedPoints,
          countGroupId: ann.countGroupId
            ? groupIdMap.get(ann.countGroupId) ?? ann.countGroupId
            : undefined,
          createdAt: params.preserveTimestamps !== false ? ann.createdAt : nowIso,
          dateKey: params.preserveTimestamps !== false ? ann.dateKey : todayKey,
          period: params.preserveTimestamps !== false ? ann.period : nowPeriod,
        });
      }
    }

    if (params.copyCalibrationIfMissing && srcPageCfg.calibration) {
      const targetCfg = await getPageConfig(params.targetProjectId, targetPage);
      if (!targetCfg.calibration) {
        await savePageConfig({
          ...targetCfg,
          calibration: { ...srcPageCfg.calibration },
        });
      }
    }
  }

  const db = await openDb();
  const tx = db.transaction(['layers', 'annotations', 'countGroups'], 'readwrite');
  const layerStore = tx.objectStore('layers');
  for (const l of newLayers) layerStore.put(l);
  const annStore = tx.objectStore('annotations');
  for (const a of newAnnotations) annStore.put(a);
  const grpStore = tx.objectStore('countGroups');
  for (const g of groupsToSave) grpStore.put(g);
  await waitTx(tx);

  return {
    copiedLayerCount: newLayers.length,
    copiedAnnotationCount: newAnnotations.length,
  };
}

export async function duplicateProject(
  sourceId: string,
  newName: string,
  keepVersionHistory = true
): Promise<ProjectRecord> {
  const [source, buffer, layers, versions, pageConfigs, sourceAnnotations, countGroups] =
    await Promise.all([
      getProject(sourceId),
      getPdfBinary(sourceId),
      listProjectLayers(sourceId),
      listProjectVersionNodes(sourceId),
      listProjectPageConfigs(sourceId),
      listAllProjectAnnotations(sourceId),
      listCountGroups(sourceId),
    ]);

  if (!source || !buffer) {
    throw new Error('Source project not found');
  }

  const db = await openDb();
  const now = new Date().toISOString();
  const newProjectId = crypto.randomUUID();
  const clonedBuffer = buffer.slice(0);
  const newRootId = crypto.randomUUID();

  const layerIdMap = new Map<string, string>();
  for (const layer of layers) layerIdMap.set(layer.id, crypto.randomUUID());

  const groupIdMap = new Map<string, string>();
  for (const grp of countGroups) groupIdMap.set(grp.id, crypto.randomUUID());

  const versionIdMap = new Map<string, string>();
  for (const v of versions) versionIdMap.set(v.id, crypto.randomUUID());

  const oldSnapshots = keepVersionHistory
    ? await Promise.all(versions.map(async (v) => ({ id: v.id, payload: await getVersionSnapshot(v.id) })))
    : [];

  const clonedProject: ProjectRecord = {
    ...source,
    id: newProjectId,
    name: newName,
    activeVersionNodeId: keepVersionHistory
      ? versionIdMap.get(source.activeVersionNodeId) ?? newRootId
      : newRootId,
    createdAt: now,
    updatedAt: now,
  };

  const clonedLayers = layers.map((l) => ({
    ...l,
    id: layerIdMap.get(l.id)!,
    projectId: newProjectId,
  }));
  const clonedConfigs = pageConfigs.map((cfg) => ({
    ...cfg,
    id: `${newProjectId}:${cfg.pageNumber}`,
    projectId: newProjectId,
  }));
  const clonedGroups = countGroups.map((g) => ({
    ...g,
    id: groupIdMap.get(g.id)!,
    projectId: newProjectId,
  }));
  const clonedAnns = sourceAnnotations.map((ann) => ({
    ...ann,
    id: crypto.randomUUID(),
    projectId: newProjectId,
    layerId: layerIdMap.get(ann.layerId) ?? ann.layerId,
    countGroupId: ann.countGroupId
      ? groupIdMap.get(ann.countGroupId) ?? ann.countGroupId
      : undefined,
  }));

  const tx = db.transaction(
    [
      'projects',
      'pdfBinaries',
      'pageConfigs',
      'layers',
      'annotations',
      'countGroups',
      'versionNodes',
      'versionSnapshots',
    ],
    'readwrite'
  );
  tx.objectStore('projects').put(clonedProject);
  tx.objectStore('pdfBinaries').put({ projectId: newProjectId, buffer: clonedBuffer });

  for (const cfg of clonedConfigs) tx.objectStore('pageConfigs').put(cfg);
  for (const l of clonedLayers) tx.objectStore('layers').put(l);
  for (const g of clonedGroups) tx.objectStore('countGroups').put(g);
  for (const a of clonedAnns) tx.objectStore('annotations').put(a);

  if (keepVersionHistory && versions.length > 0) {
    for (const v of versions) {
      const mappedId = versionIdMap.get(v.id)!;
      tx.objectStore('versionNodes').put({
        ...v,
        id: mappedId,
        projectId: newProjectId,
        parentId: v.parentId ? versionIdMap.get(v.parentId) ?? null : null,
      });
    }
    for (const snap of oldSnapshots) {
      if (!snap.payload) continue;
      tx.objectStore('versionSnapshots').put({
        nodeId: versionIdMap.get(snap.id)!,
        projectId: newProjectId,
        payload: snap.payload,
      } satisfies VersionSnapshotRecord);
    }
  } else {
    tx.objectStore('versionNodes').put({
      id: newRootId,
      projectId: newProjectId,
      parentId: null,
      timestamp: now,
      label: `v0 · ${newName}`,
      note: `Saved from ${source.name}`,
      kind: 'root',
      annotationCount: clonedAnns.length,
    });
    tx.objectStore('versionSnapshots').put({
      nodeId: newRootId,
      projectId: newProjectId,
      payload: {
        layers: clonedLayers,
        pageConfigs: clonedConfigs,
        annotations: clonedAnns,
        countGroups: clonedGroups,
      },
    } satisfies VersionSnapshotRecord);
  }

  await waitTx(tx);
  return clonedProject;
}

export async function exportProjectPackageData(projectId: string) {
  const [project, pdfBuffer, layers, pageConfigs, annotations, countGroups, versionNodes] =
    await Promise.all([
      getProject(projectId),
      getPdfBinary(projectId),
      listProjectLayers(projectId),
      listProjectPageConfigs(projectId),
      listAllProjectAnnotations(projectId),
      listCountGroups(projectId),
      listProjectVersionNodes(projectId),
    ]);
  if (!project || !pdfBuffer) throw new Error('Project not found');
  const snapshots: VersionSnapshotRecord[] = [];
  for (const v of versionNodes) {
    const payload = await getVersionSnapshot(v.id);
    if (payload) snapshots.push({ nodeId: v.id, projectId, payload });
  }
  return {
    project,
    pdfBuffer,
    layers,
    pageConfigs,
    annotations,
    countGroups,
    versionNodes,
    snapshots,
  };
}

export async function importProjectPackageData(bundle: {
  project: ProjectRecord;
  pdfBuffer: ArrayBuffer;
  layers: LayerRecord[];
  pageConfigs: PageConfigRecord[];
  annotations: AnnotationRecord[];
  countGroups: CountGroupRecord[];
  versionNodes: VersionNodeRecord[];
  snapshots: VersionSnapshotRecord[];
}): Promise<ProjectRecord> {
  const newProjectId = crypto.randomUUID();
  const layerIdMap = new Map<string, string>();
  for (const l of bundle.layers) layerIdMap.set(l.id, crypto.randomUUID());
  const groupIdMap = new Map<string, string>();
  for (const g of bundle.countGroups) groupIdMap.set(g.id, crypto.randomUUID());
  const versionIdMap = new Map<string, string>();
  for (const v of bundle.versionNodes) versionIdMap.set(v.id, crypto.randomUUID());

  const newProject: ProjectRecord = {
    ...bundle.project,
    id: newProjectId,
    activeVersionNodeId:
      versionIdMap.get(bundle.project.activeVersionNodeId) ??
      Array.from(versionIdMap.values())[0] ??
      crypto.randomUUID(),
    updatedAt: new Date().toISOString(),
  };

  const db = await openDb();
  const tx = db.transaction(
    [
      'projects',
      'pdfBinaries',
      'pageConfigs',
      'layers',
      'annotations',
      'countGroups',
      'versionNodes',
      'versionSnapshots',
    ],
    'readwrite'
  );
  tx.objectStore('projects').put(newProject);
  tx.objectStore('pdfBinaries').put({ projectId: newProjectId, buffer: bundle.pdfBuffer });
  for (const c of bundle.pageConfigs) {
    tx.objectStore('pageConfigs').put({
      ...c,
      id: `${newProjectId}:${c.pageNumber}`,
      projectId: newProjectId,
    });
  }
  for (const l of bundle.layers) {
    tx.objectStore('layers').put({
      ...l,
      id: layerIdMap.get(l.id)!,
      projectId: newProjectId,
    });
  }
  for (const g of bundle.countGroups) {
    tx.objectStore('countGroups').put({
      ...g,
      id: groupIdMap.get(g.id)!,
      projectId: newProjectId,
    });
  }
  for (const a of bundle.annotations) {
    tx.objectStore('annotations').put({
      ...a,
      id: crypto.randomUUID(),
      projectId: newProjectId,
      layerId: layerIdMap.get(a.layerId) ?? a.layerId,
      countGroupId: a.countGroupId ? groupIdMap.get(a.countGroupId) ?? a.countGroupId : undefined,
    });
  }
  for (const v of bundle.versionNodes) {
    tx.objectStore('versionNodes').put({
      ...v,
      id: versionIdMap.get(v.id)!,
      projectId: newProjectId,
      parentId: v.parentId ? versionIdMap.get(v.parentId) ?? null : null,
    });
  }
  for (const s of bundle.snapshots) {
    const newNodeId = versionIdMap.get(s.nodeId);
    if (!newNodeId) continue;
    tx.objectStore('versionSnapshots').put({
      nodeId: newNodeId,
      projectId: newProjectId,
      payload: {
        layers: s.payload.layers.map((l) => ({
          ...l,
          id: layerIdMap.get(l.id) ?? l.id,
          projectId: newProjectId,
        })),
        pageConfigs: s.payload.pageConfigs.map((c) => ({
          ...c,
          id: `${newProjectId}:${c.pageNumber}`,
          projectId: newProjectId,
        })),
        countGroups: s.payload.countGroups.map((g) => ({
          ...g,
          id: groupIdMap.get(g.id) ?? g.id,
          projectId: newProjectId,
        })),
        annotations: s.payload.annotations.map((a) => ({
          ...a,
          projectId: newProjectId,
          layerId: layerIdMap.get(a.layerId) ?? a.layerId,
          countGroupId: a.countGroupId ? groupIdMap.get(a.countGroupId) ?? a.countGroupId : undefined,
        })),
      },
    } satisfies VersionSnapshotRecord);
  }
  await waitTx(tx);
  return newProject;
}

export async function deleteProject(projectId: string): Promise<void> {
  const db = await openDb();
  const [layers, versions, pageConfigs, countGroups] = await Promise.all([
    listProjectLayers(projectId),
    listProjectVersionNodes(projectId),
    listProjectPageConfigs(projectId),
    listCountGroups(projectId),
  ]);

  const tx = db.transaction(
    [
      'projects',
      'pdfBinaries',
      'pageConfigs',
      'layers',
      'versionNodes',
      'versionSnapshots',
      'annotations',
      'countGroups',
    ],
    'readwrite'
  );
  tx.objectStore('projects').delete(projectId);
  tx.objectStore('pdfBinaries').delete(projectId);
  for (const cfg of pageConfigs) tx.objectStore('pageConfigs').delete(cfg.id);
  for (const l of layers) tx.objectStore('layers').delete(l.id);
  for (const g of countGroups) tx.objectStore('countGroups').delete(g.id);
  for (const v of versions) {
    tx.objectStore('versionNodes').delete(v.id);
    tx.objectStore('versionSnapshots').delete(v.id);
  }

  const annIndex = tx.objectStore('annotations').index('byProjectPage');
  const range = IDBKeyRange.bound([projectId, 0], [projectId, Number.MAX_SAFE_INTEGER]);
  const cursorReq = annIndex.openCursor(range);
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };

  await waitTx(tx);
}
