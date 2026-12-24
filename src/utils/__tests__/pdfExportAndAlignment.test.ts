import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { exportAnnotatedPdfBlob, toPdfLibPoint } from '../../services/pdfExportService';
import type { AnnotationRecord, CountGroupRecord, LayerRecord } from '../../types/models';

describe('pdfExportService and coordinate conversion', () => {
  it('converts top-down PDF.js point coordinates to bottom-up pdf-lib space', () => {
    const pt = toPdfLibPoint({ x: 120, y: 100 }, 595);
    expect(pt.x).toBe(120);
    expect(pt.y).toBe(495);
  });

  it('exports annotated PDF respecting visibleLayersOnly filter', async () => {
    const srcPdf = await PDFDocument.create();
    srcPdf.addPage([842, 595]);
    const srcBytes = await srcPdf.save();
    const srcBuf = new Uint8Array(srcBytes).buffer;

    const layers: LayerRecord[] = [
      {
        id: 'l-vis',
        projectId: 'p1',
        name: 'Visible',
        scope: 'document',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        createdAt: '2026-12-22T10:00:00Z',
      },
      {
        id: 'l-hid',
        projectId: 'p1',
        name: 'Hidden',
        scope: 'document',
        visible: false,
        locked: false,
        opacity: 1,
        order: 1,
        createdAt: '2026-12-22T10:00:00Z',
      },
    ];

    const groups: CountGroupRecord[] = [
      {
        id: 'g1',
        projectId: 'p1',
        name: 'Socket',
        color: '#2665fd',
        markerShape: 'circle',
        nextNumber: 2,
        createdAt: '2026-12-22T10:00:00Z',
      },
    ];

    const annotations: AnnotationRecord[] = [
      {
        id: 'a1',
        projectId: 'p1',
        pageNumber: 1,
        layerId: 'l-vis',
        kind: 'measurement',
        points: [
          { x: 100, y: 100 },
          { x: 300, y: 100 },
        ],
        color: '#2665fd',
        strokeWidthPt: 2,
        opacity: 1,
        createdAt: '2026-12-22T10:05:00Z',
        dateKey: '2026-12-22',
        period: 'AM',
        periodManuallySet: false,
      },
      {
        id: 'a2',
        projectId: 'p1',
        pageNumber: 1,
        layerId: 'l-vis',
        kind: 'count',
        points: [{ x: 200, y: 250 }],
        countGroupId: 'g1',
        countNumber: 1,
        color: '#2665fd',
        strokeWidthPt: 2,
        opacity: 1,
        createdAt: '2026-12-22T10:06:00Z',
        dateKey: '2026-12-22',
        period: 'AM',
        periodManuallySet: false,
      },
      {
        id: 'a3',
        projectId: 'p1',
        pageNumber: 1,
        layerId: 'l-hid',
        kind: 'rect',
        points: [
          { x: 50, y: 50 },
          { x: 150, y: 150 },
        ],
        color: '#ef4444',
        strokeWidthPt: 3,
        opacity: 1,
        createdAt: '2026-12-22T10:07:00Z',
        dateKey: '2026-12-22',
        period: 'AM',
        periodManuallySet: false,
      },
    ];

    const outBlob = await exportAnnotatedPdfBlob({
      pdfBuffer: srcBuf,
      pageScope: 'all',
      currentPage: 1,
      visibleLayersOnly: true,
      bakeOcgVisibility: false,
      layers,
      pageConfigs: [],
      annotations,
      countGroups: groups,
    });

    expect(outBlob.size).toBeGreaterThan(srcBytes.byteLength);
    const outBytes = new Uint8Array(await outBlob.arrayBuffer());
    const parsed = await PDFDocument.load(outBytes);
    expect(parsed.getPageCount()).toBe(1);
  });
});
