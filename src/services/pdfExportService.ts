import { PDFDocument, rgb, radians, StandardFonts, type PDFPage, type PDFFont } from 'pdf-lib';
import type {
  AnnotationRecord,
  CalibrationResult,
  CountGroupRecord,
  LayerRecord,
  PageConfigRecord,
  Vec2,
} from '../types/models';
import {
  formatLengthFromMm,
  generateRevisionCloudPoints,
  measureDistanceMm,
} from '../wasm/cadCoreBridge';
import { buildOcgConfigWithOverrides, loadPdfDocument } from './pdfService';
import { getAnnotationCenter, rotatePointAround } from '../utils/selectionTransform';
import {
  getCheckMarkCircleRadiusPt,
  getCheckMarkPolylinesForAnnotation,
  getCheckMarkRadiusPt,
} from '../utils/checkmarkGeometry';

const MM_PER_PDF_PT = 25.4 / 72;

export interface ExportPdfOptions {
  pdfBuffer: ArrayBuffer;
  pageScope: 'all' | 'current';
  currentPage: number;
  visibleLayersOnly: boolean;
  bakeOcgVisibility: boolean;
  layers: LayerRecord[];
  pageConfigs: PageConfigRecord[];
  annotations: AnnotationRecord[];
  countGroups: CountGroupRecord[];
}

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

/** Converts top-down PDF point coordinate (used by PDF.js viewport & our canvas) to pdf-lib bottom-up space. */
export function toPdfLibPoint(pt: Vec2, pageHeight: number): { x: number; y: number } {
  return { x: pt.x, y: pageHeight - pt.y };
}

function isWinAnsiSafe(text: string): boolean {
  return /^[\x20-\x7E\r\n]*$/.test(text);
}

async function drawUnicodeTextAsImage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  text: string,
  x: number,
  topY: number, // PDF.js top-down Y
  fontSize: number,
  colorHex: string,
  withBox: boolean,
  pageHeight: number
) {
  const scale = 3;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const lines = text.split('\n');
  ctx.font = `600 ${fontSize * scale}px Inter, -apple-system, sans-serif`;
  const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 24 * scale);
  const lineH = fontSize * 1.3 * scale;
  const pad = 6 * scale;

  const widthPx = Math.ceil(maxW + pad * 2);
  const heightPx = Math.ceil(lines.length * lineH + pad * 2);
  canvas.width = Math.max(widthPx, 1);
  canvas.height = Math.max(heightPx, 1);

  ctx.font = `600 ${fontSize * scale}px Inter, -apple-system, sans-serif`;
  if (withBox) {
    ctx.fillStyle = 'rgba(11, 19, 38, 0.9)';
    ctx.strokeStyle = colorHex;
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 4 * scale);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = colorHex;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    ctx.fillText(line, pad, pad + i * lineH);
  });

  const pngBytes = await new Promise<Uint8Array>((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(new Uint8Array());
      void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
    }, 'image/png');
  });

  canvas.width = 0;
  canvas.height = 0;

  if (pngBytes.byteLength === 0) return;
  const pngImage = await pdfDoc.embedPng(pngBytes);
  const wPt = widthPx / scale;
  const hPt = heightPx / scale;

  page.drawImage(pngImage, {
    x: x - 6,
    y: pageHeight - (topY - 6 + hPt),
    width: wPt,
    height: hPt,
  });
}

async function drawLabelBadge(
  pdfDoc: PDFDocument,
  page: PDFPage,
  font: PDFFont,
  label: string,
  centerTopDown: Vec2,
  colorHex: string,
  pageHeight: number
) {
  if (!isWinAnsiSafe(label)) {
    await drawUnicodeTextAsImage(
      pdfDoc,
      page,
      label,
      centerTopDown.x - 24,
      centerTopDown.y - 22,
      11,
      '#dae2fd',
      true,
      pageHeight
    );
    return;
  }

  const fontSize = 10;
  const textW = font.widthOfTextAtSize(label, fontSize);
  const padX = 5;
  const boxW = textW + padX * 2;
  const boxH = 16;
  const pdfCenter = toPdfLibPoint(centerTopDown, pageHeight);

  page.drawRectangle({
    x: pdfCenter.x - boxW * 0.5,
    y: pdfCenter.y + 6,
    width: boxW,
    height: boxH,
    color: hexToRgb('#0b1326'),
    borderColor: hexToRgb(colorHex),
    borderWidth: 1,
  });

  page.drawText(label, {
    x: pdfCenter.x - textW * 0.5,
    y: pdfCenter.y + 10,
    size: fontSize,
    font,
    color: hexToRgb('#dae2fd'),
  });
}

function drawPolylinePdf(
  page: PDFPage,
  pts: Vec2[],
  pageHeight: number,
  colorHex: string,
  thickness: number,
  opacity: number
) {
  const color = hexToRgb(colorHex);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = toPdfLibPoint(pts[i], pageHeight);
    const b = toPdfLibPoint(pts[i + 1], pageHeight);
    page.drawLine({
      start: a,
      end: b,
      thickness,
      color,
      opacity,
    });
  }
}

export async function exportAnnotatedPdfBlob(options: ExportPdfOptions): Promise<Blob> {
  let outDoc: PDFDocument;
  let targetPages: { origPageNum: number; pdfPage: PDFPage }[] = [];

  if (options.bakeOcgVisibility) {
    // Render visible OCG base pages via PDF.js and embed into a fresh PDFDocument
    const pdfJsDoc = await loadPdfDocument(options.pdfBuffer);
    outDoc = await PDFDocument.create();
    const pageNums =
      options.pageScope === 'current'
        ? [options.currentPage]
        : Array.from({ length: pdfJsDoc.numPages }, (_, i) => i + 1);

    for (const pageNum of pageNums) {
      const pageProxy = await pdfJsDoc.getPage(pageNum);
      const vp1 = pageProxy.getViewport({ scale: 1 });
      const renderScale = Math.min(2, 3200 / Math.max(vp1.width, vp1.height));
      const vpRender = pageProxy.getViewport({ scale: renderScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(Math.round(vpRender.width), 1);
      canvas.height = Math.max(Math.round(vpRender.height), 1);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const cfg = options.pageConfigs.find((c) => c.pageNumber === pageNum);
      const ocgConfig = await buildOcgConfigWithOverrides(
        pdfJsDoc,
        cfg?.ocgVisibility ?? {}
      );

      await pageProxy.render({
        canvasContext: ctx,
        viewport: vpRender,
        optionalContentConfigPromise: ocgConfig ? Promise.resolve(ocgConfig) : undefined,
      }).promise;

      const pngBytes = await new Promise<Uint8Array>((resolve) => {
        canvas.toBlob((blob) => {
          if (!blob) return resolve(new Uint8Array());
          void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
        }, 'image/png');
      });

      canvas.width = 0;
      canvas.height = 0;

      const pdfPage = outDoc.addPage([vp1.width, vp1.height]);
      if (pngBytes.byteLength > 0) {
        const img = await outDoc.embedPng(pngBytes);
        pdfPage.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      }
      targetPages.push({ origPageNum: pageNum, pdfPage });
    }
    await pdfJsDoc.destroy();
  } else {
    const srcDoc = await PDFDocument.load(options.pdfBuffer.slice(0));
    if (options.pageScope === 'current') {
      outDoc = await PDFDocument.create();
      const [copied] = await outDoc.copyPages(srcDoc, [options.currentPage - 1]);
      outDoc.addPage(copied);
      targetPages = [{ origPageNum: options.currentPage, pdfPage: outDoc.getPage(0) }];
    } else {
      outDoc = srcDoc;
      targetPages = outDoc
        .getPages()
        .map((pdfPage, idx) => ({ origPageNum: idx + 1, pdfPage }));
    }
  }

  const font = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const groupMap = new Map(options.countGroups.map((g) => [g.id, g]));

  for (const { origPageNum, pdfPage } of targetPages) {
    const { height: pageHeight } = pdfPage.getSize();
    const pageCfg = options.pageConfigs.find((c) => c.pageNumber === origPageNum);
    const calibration: CalibrationResult | null = pageCfg?.calibration ?? null;

    const activeLayers = options.layers
      .filter((l) => l.scope === 'document' || l.scope === origPageNum)
      .filter((l) => !options.visibleLayersOnly || l.visible)
      .sort((a, b) => a.order - b.order);

    const pageAnns = options.annotations.filter((a) => a.pageNumber === origPageNum);

    for (const layer of activeLayers) {
      const anns = pageAnns.filter((a) => a.layerId === layer.id);
      for (const ann of anns) {
        const alpha =
          (ann.kind === 'highlight' ? 0.36 : ann.opacity) * layer.opacity;

        if (ann.kind === 'stroke' || ann.kind === 'highlight') {
          drawPolylinePdf(
            pdfPage,
            ann.points,
            pageHeight,
            ann.color,
            ann.strokeWidthPt,
            alpha
          );
        } else if (ann.kind === 'arrow' && ann.points.length >= 2) {
          const [a, b] = ann.points;
          drawPolylinePdf(pdfPage, [a, b], pageHeight, ann.color, ann.strokeWidthPt, alpha);
          const angle = Math.atan2(b.y - a.y, b.x - a.x);
          const headLen = Math.max(ann.strokeWidthPt * 4, 12);
          const spread = 0.45;
          const wing1 = {
            x: b.x - headLen * Math.cos(angle - spread),
            y: b.y - headLen * Math.sin(angle - spread),
          };
          const wing2 = {
            x: b.x - headLen * Math.cos(angle + spread),
            y: b.y - headLen * Math.sin(angle + spread),
          };
          drawPolylinePdf(pdfPage, [wing1, b, wing2], pageHeight, ann.color, ann.strokeWidthPt, alpha);
        } else if (ann.kind === 'rect' && ann.points.length >= 2) {
          const [a, b] = ann.points;
          const rot = ann.rotationRad ?? 0;
          if (Math.abs(rot) > 1e-6) {
            const center = getAnnotationCenter(ann);
            const corners = [
              { x: a.x, y: a.y },
              { x: b.x, y: a.y },
              { x: b.x, y: b.y },
              { x: a.x, y: b.y },
              { x: a.x, y: a.y },
            ].map((pt) => rotatePointAround(pt, center, rot));
            drawPolylinePdf(pdfPage, corners, pageHeight, ann.color, ann.strokeWidthPt, alpha);
          } else {
            const minX = Math.min(a.x, b.x);
            const maxY = Math.max(a.y, b.y);
            pdfPage.drawRectangle({
              x: minX,
              y: pageHeight - maxY,
              width: Math.abs(b.x - a.x),
              height: Math.abs(b.y - a.y),
              borderColor: hexToRgb(ann.color),
              borderWidth: ann.strokeWidthPt,
              opacity: alpha,
            });
          }
        } else if (ann.kind === 'ellipse' && ann.points.length >= 2) {
          const [a, b] = ann.points;
          const rot = ann.rotationRad ?? 0;
          if (Math.abs(rot) > 1e-6) {
            const cx = (a.x + b.x) * 0.5;
            const cy = (a.y + b.y) * 0.5;
            const rx = Math.max(Math.abs(b.x - a.x) * 0.5, 0.5);
            const ry = Math.max(Math.abs(b.y - a.y) * 0.5, 0.5);
            const pts: Vec2[] = [];
            for (let i = 0; i <= 64; i++) {
              const theta = (i / 64) * Math.PI * 2;
              pts.push(
                rotatePointAround(
                  { x: cx + rx * Math.cos(theta), y: cy + ry * Math.sin(theta) },
                  { x: cx, y: cy },
                  rot
                )
              );
            }
            drawPolylinePdf(pdfPage, pts, pageHeight, ann.color, ann.strokeWidthPt, alpha);
          } else {
            const center = toPdfLibPoint(
              { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
              pageHeight
            );
            pdfPage.drawEllipse({
              x: center.x,
              y: center.y,
              xScale: Math.max(Math.abs(b.x - a.x) * 0.5, 0.5),
              yScale: Math.max(Math.abs(b.y - a.y) * 0.5, 0.5),
              borderColor: hexToRgb(ann.color),
              borderWidth: ann.strokeWidthPt,
              opacity: alpha,
            });
          }
        } else if (ann.kind === 'cloud' && ann.points.length >= 2) {
          const cloudPts = generateRevisionCloudPoints(ann.points[0], ann.points[1], 12);
          const rot = ann.rotationRad ?? 0;
          const finalCloud =
            Math.abs(rot) > 1e-6
              ? cloudPts.map((pt) =>
                  rotatePointAround(pt, getAnnotationCenter(ann), rot)
                )
              : cloudPts;
          drawPolylinePdf(pdfPage, finalCloud, pageHeight, ann.color, ann.strokeWidthPt, alpha);
        } else if (ann.kind === 'measurement' && ann.points.length >= 2) {
          const [a, b] = ann.points;
          drawPolylinePdf(pdfPage, [a, b], pageHeight, ann.color, ann.strokeWidthPt, alpha);
          const mmPerPt = calibration ? calibration.mmPerPdfPoint : MM_PER_PDF_PT;
          const unit = ann.measureUnitOverride ?? (calibration ? calibration.displayUnit : 'mm');
          const distMm = measureDistanceMm(a, b, mmPerPt);
          const label = calibration
            ? formatLengthFromMm(distMm, unit)
            : `${formatLengthFromMm(distMm, 'mm')}*`;
          await drawLabelBadge(
            outDoc,
            pdfPage,
            font,
            label,
            { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
            ann.color,
            pageHeight
          );
        } else if (ann.kind === 'count' && ann.points.length >= 1) {
          const grp = ann.countGroupId ? groupMap.get(ann.countGroupId) : undefined;
          const badgeColor = grp?.color ?? ann.color;
          const center = toPdfLibPoint(ann.points[0], pageHeight);
          pdfPage.drawCircle({
            x: center.x,
            y: center.y,
            size: 10,
            color: hexToRgb(badgeColor),
            borderColor: hexToRgb('#0b1326'),
            borderWidth: 1.5,
            opacity: alpha,
          });
          const numText = String(ann.countNumber ?? 1);
          const tw = font.widthOfTextAtSize(numText, 9);
          pdfPage.drawText(numText, {
            x: center.x - tw * 0.5,
            y: center.y - 3,
            size: 9,
            font,
            color: rgb(1, 1, 1),
          });
        } else if (ann.kind === 'checkmark' && ann.points.length >= 1) {
          const style = ann.checkMarkStyle ?? 'check';
          const radius = getCheckMarkRadiusPt(
            ann.strokeWidthPt,
            ann.checkMarkScale ?? 1
          );
          if (style === 'circle') {
            const center = toPdfLibPoint(ann.points[0], pageHeight);
            pdfPage.drawCircle({
              x: center.x,
              y: center.y,
              size: getCheckMarkCircleRadiusPt(radius),
              borderColor: hexToRgb(ann.color),
              borderWidth: ann.strokeWidthPt,
              opacity: alpha,
            });
          } else {
            const strokes = getCheckMarkPolylinesForAnnotation(ann);
            for (const stroke of strokes) {
              drawPolylinePdf(
                pdfPage,
                stroke,
                pageHeight,
                ann.color,
                ann.strokeWidthPt,
                alpha
              );
            }
          }
        } else if (ann.kind === 'text' && ann.points.length >= 1) {
          const textVal = ann.text ?? '';
          const fontSize = ann.fontSizePt ?? 14;
          const rot = ann.rotationRad ?? 0;
          if (isWinAnsiSafe(textVal)) {
            const pt = toPdfLibPoint(ann.points[0], pageHeight);
            pdfPage.drawText(textVal, {
              x: pt.x,
              y: pt.y - fontSize,
              size: fontSize,
              font,
              color: hexToRgb(ann.color),
              opacity: alpha,
              ...(Math.abs(rot) > 1e-6 ? { rotate: radians(-rot) } : {}),
            });
          } else {
            await drawUnicodeTextAsImage(
              outDoc,
              pdfPage,
              textVal,
              ann.points[0].x,
              ann.points[0].y,
              fontSize,
              ann.color,
              ann.textBgEnabled !== false,
              pageHeight
            );
          }
        }
      }
    }
  }

  const outBytes = await outDoc.save();
  const safeCopy = new Uint8Array(outBytes.byteLength);
  safeCopy.set(outBytes);
  return new Blob([safeCopy.buffer], { type: 'application/pdf' });
}
