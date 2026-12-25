import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generates an in-memory 2-page architectural floor plan PDF for immediate
 * interactive demo testing without requiring the user to upload a local file first.
 */
export async function createSampleBlueprintFile(): Promise<File> {
  const doc = await PDFDocument.create();
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);

  const inkDark = rgb(0.1, 0.13, 0.18);
  const inkMuted = rgb(0.42, 0.48, 0.56);
  const gridColor = rgb(0.76, 0.8, 0.86);
  const accentBlue = rgb(0.15, 0.4, 0.99);

  // Page 1: Level 02 Architectural Floor Plan (A4 Landscape: 842 x 595 pt)
  const p1 = doc.addPage([842, 595]);

  // Outer drawing border & title block
  p1.drawRectangle({
    x: 28,
    y: 28,
    width: 786,
    height: 539,
    borderColor: inkDark,
    borderWidth: 1.5,
  });
  p1.drawRectangle({
    x: 618,
    y: 28,
    width: 196,
    height: 92,
    borderColor: inkDark,
    borderWidth: 1,
  });
  p1.drawText('ARCHPDF STUDIO DEMO', {
    x: 630,
    y: 98,
    size: 9,
    font: fontBold,
    color: accentBlue,
  });
  p1.drawText('LEVEL 02 FLOOR PLAN', {
    x: 630,
    y: 80,
    size: 11,
    font: fontBold,
    color: inkDark,
  });
  p1.drawText('SCALE: 1:100   UNIT: mm   SHEET A-201', {
    x: 630,
    y: 62,
    size: 7.5,
    font: fontReg,
    color: inkMuted,
  });
  p1.drawText('DEMO BLUEPRINT FOR LIQUID GLASS UI', {
    x: 630,
    y: 44,
    size: 7,
    font: fontReg,
    color: inkMuted,
  });

  // Structural Grid Lines (1, 2, 3, 4 vertical & A, B, C horizontal)
  const xGrids = [
    { x: 140, label: '1' },
    { x: 340, label: '2' },
    { x: 540, label: '3' },
    { x: 700, label: '4' },
  ];
  const yGrids = [
    { y: 150, label: 'C' },
    { y: 315, label: 'B' },
    { y: 475, label: 'A' },
  ];

  for (const g of xGrids) {
    p1.drawLine({
      start: { x: g.x, y: 120 },
      end: { x: g.x, y: 515 },
      color: gridColor,
      thickness: 0.7,
      dashArray: [6, 4],
    });
    p1.drawCircle({
      x: g.x,
      y: 528,
      size: 11,
      borderColor: inkDark,
      borderWidth: 1,
    });
    p1.drawText(g.label, {
      x: g.x - 3,
      y: 524,
      size: 9,
      font: fontBold,
      color: inkDark,
    });
  }

  for (const g of yGrids) {
    p1.drawLine({
      start: { x: 95, y: g.y },
      end: { x: 745, y: g.y },
      color: gridColor,
      thickness: 0.7,
      dashArray: [6, 4],
    });
    p1.drawCircle({
      x: 82,
      y: g.y,
      size: 11,
      borderColor: inkDark,
      borderWidth: 1,
    });
    p1.drawText(g.label, {
      x: 78.5,
      y: g.y - 3.5,
      size: 9,
      font: fontBold,
      color: inkDark,
    });
  }

  // Outer perimeter walls (double-wall thickness)
  p1.drawRectangle({
    x: 140,
    y: 150,
    width: 560,
    height: 325,
    borderColor: inkDark,
    borderWidth: 3.5,
  });
  p1.drawRectangle({
    x: 146,
    y: 156,
    width: 548,
    height: 313,
    borderColor: inkDark,
    borderWidth: 1,
  });

  // Interior partition walls
  p1.drawLine({ start: { x: 340, y: 315 }, end: { x: 340, y: 475 }, color: inkDark, thickness: 2.2 });
  p1.drawLine({ start: { x: 540, y: 150 }, end: { x: 540, y: 475 }, color: inkDark, thickness: 2.2 });
  p1.drawLine({ start: { x: 140, y: 315 }, end: { x: 260, y: 315 }, color: inkDark, thickness: 2.2 });
  p1.drawLine({ start: { x: 300, y: 315 }, end: { x: 460, y: 315 }, color: inkDark, thickness: 2.2 });
  p1.drawLine({ start: { x: 500, y: 315 }, end: { x: 700, y: 315 }, color: inkDark, thickness: 2.2 });
  p1.drawLine({ start: { x: 340, y: 150 }, end: { x: 340, y: 265 }, color: inkDark, thickness: 2.2 });

  // Door leaf markers
  p1.drawLine({ start: { x: 260, y: 315 }, end: { x: 260, y: 350 }, color: inkDark, thickness: 1.2 });
  p1.drawLine({ start: { x: 460, y: 315 }, end: { x: 460, y: 280 }, color: inkDark, thickness: 1.2 });

  // Stairwell treads in right top room
  for (let i = 0; i < 10; i++) {
    const sx = 570 + i * 11;
    p1.drawLine({
      start: { x: sx, y: 360 },
      end: { x: sx, y: 455 },
      color: inkMuted,
      thickness: 0.9,
    });
  }
  p1.drawRectangle({
    x: 565,
    y: 355,
    width: 118,
    height: 105,
    borderColor: inkDark,
    borderWidth: 1,
  });

  // Room Labels
  const rooms = [
    { name: 'CONFERENCE 204', x: 190, y: 392 },
    { name: 'OFFICE 202', x: 405, y: 392 },
    { name: 'STAIRWELL B', x: 590, y: 332 },
    { name: 'STUDIO OPEN AREA', x: 195, y: 228 },
    { name: 'OFFICE 203', x: 405, y: 228 },
    { name: 'MECH. ROOM', x: 585, y: 228 },
  ];
  for (const r of rooms) {
    p1.drawText(r.name, {
      x: r.x,
      y: r.y,
      size: 10,
      font: fontBold,
      color: inkDark,
    });
  }

  // Reference calibrated baseline dimension (Grid 1 to Grid 2 = 200 pt -> 7056 mm)
  p1.drawLine({ start: { x: 140, y: 496 }, end: { x: 340, y: 496 }, color: accentBlue, thickness: 1 });
  p1.drawLine({ start: { x: 140, y: 488 }, end: { x: 140, y: 504 }, color: accentBlue, thickness: 1 });
  p1.drawLine({ start: { x: 340, y: 488 }, end: { x: 340, y: 504 }, color: accentBlue, thickness: 1 });
  p1.drawText('REF: 7000 mm (Pick 2 pts to calibrate)', {
    x: 158,
    y: 502,
    size: 8.5,
    font: fontBold,
    color: accentBlue,
  });

  // Page 2: Enlarged Detail Sheet
  const p2 = doc.addPage([842, 595]);
  p2.drawRectangle({
    x: 28,
    y: 28,
    width: 786,
    height: 539,
    borderColor: inkDark,
    borderWidth: 1.5,
  });
  p2.drawText('SHEET A-202 · ENLARGED PARTITION & DOORWAY DETAIL', {
    x: 56,
    y: 530,
    size: 13,
    font: fontBold,
    color: inkDark,
  });
  p2.drawRectangle({
    x: 140,
    y: 160,
    width: 520,
    height: 280,
    borderColor: inkDark,
    borderWidth: 2.5,
  });
  p2.drawLine({ start: { x: 400, y: 160 }, end: { x: 400, y: 440 }, color: inkDark, thickness: 2 });
  p2.drawText('DETAIL 01 · ACOUSTIC GLAZING WALL', {
    x: 165,
    y: 300,
    size: 11,
    font: fontBold,
    color: inkMuted,
  });
  p2.drawText('DETAIL 02 · FIRE RATED DOOR FRAME', {
    x: 425,
    y: 300,
    size: 11,
    font: fontBold,
    color: inkMuted,
  });

  const bytes = await doc.save();
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new File([buffer], 'Level_02_Plan_Demo.pdf', { type: 'application/pdf' });
}
