import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as XLSX from 'xlsx';
import {
  TuevAppointment,
  TuevDocumentViewer,
  TuevSlot,
  TuevSlotAttachmentMeta,
  TuevSlotDocKind,
  TuevSlotFile,
  canViewTuevSlotDocuments,
} from './oberzugmarschallLogic';

export function sanitizeExportSegment(value: string, maxLength = 48): string {
  const cleaned = value
    .trim()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (cleaned || 'eintrag').slice(0, maxLength);
}

export function buildTuevWordFileName(
  appointment: Pick<TuevAppointment, 'date' | 'title'>
): string {
  const datePart = sanitizeExportSegment(appointment.date || 'termin', 20);
  const titlePart = sanitizeExportSegment(appointment.title || 'tuev-termin', 45);
  return `TUEV-Termin_${datePart}_${titlePart}.docx`;
}

export function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatGermanDateReadable(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('de-DE', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  if (!dataUrl.startsWith('data:')) {
    return new TextEncoder().encode(dataUrl);
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return new TextEncoder().encode(dataUrl);
  }
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const payload = dataUrl.slice(commaIdx + 1);

  if (header.includes(';base64')) {
    const cleanBase64 = payload.replace(/\s+/g, '');
    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  try {
    return new TextEncoder().encode(decodeURIComponent(payload));
  } catch {
    return new TextEncoder().encode(payload);
  }
}

export function decodeTextDataUrl(dataUrl: string): string {
  const bytes = dataUrlToUint8Array(dataUrl);
  return new TextDecoder('utf-8').decode(bytes);
}

export function fitImageDimensions(
  natWidth: number,
  natHeight: number,
  maxWidth = 645,
  maxHeight = 860
): { width: number; height: number } {
  const safeW = Math.max(1, natWidth || maxWidth);
  const safeH = Math.max(1, natHeight || Math.round(maxWidth * 1.414));
  const scale = Math.min(maxWidth / safeW, maxHeight / safeH);
  return {
    width: Math.max(24, Math.round(safeW * scale)),
    height: Math.max(24, Math.round(safeH * scale)),
  };
}

export type ExportAttachmentKind =
  | 'pdf'
  | 'image'
  | 'docx'
  | 'spreadsheet'
  | 'text'
  | 'unsupported';

export function detectExportAttachmentKind(
  file: Pick<TuevSlotFile, 'fileName' | 'fileType' | 'fileData'>
): ExportAttachmentKind {
  const name = (file.fileName || '').toLowerCase();
  const type = (file.fileType || '').toLowerCase();
  const data = (file.fileData || '').slice(0, 120).toLowerCase();

  if (type.includes('pdf') || name.endsWith('.pdf') || data.startsWith('data:application/pdf')) {
    return 'pdf';
  }
  if (
    type.includes('wordprocessingml') ||
    type.includes('openxmlformats-officedocument.wordprocessingml') ||
    name.endsWith('.docx') ||
    data.startsWith('data:application/vnd.openxmlformats-officedocument.wordprocessingml')
  ) {
    return 'docx';
  }
  if (
    type.includes('spreadsheetml') ||
    type.includes('ms-excel') ||
    name.endsWith('.xlsx') ||
    name.endsWith('.xls') ||
    name.endsWith('.csv') ||
    type.includes('csv')
  ) {
    return 'spreadsheet';
  }
  if (
    type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(name) ||
    data.startsWith('data:image/')
  ) {
    return 'image';
  }
  if (
    type.startsWith('text/') ||
    /\.(txt|md|log|json)$/i.test(name) ||
    data.startsWith('data:text/')
  ) {
    return 'text';
  }
  return 'unsupported';
}

function readPngOrJpegDimensionsFromBytes(
  bytes: Uint8Array,
  fallbackType: 'png' | 'jpg'
): { width: number; height: number } {
  // PNG IHDR starts at byte 16
  if (
    fallbackType === 'png' &&
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
  }
  // JPEG SOF0/SOF2 marker scan
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) break;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      if ((marker >= 0xc0 && marker <= 0xc3) || marker === 0xc5 || marker === 0xc6) {
        return {
          height: (bytes[i + 5] << 8) | bytes[i + 6],
          width: (bytes[i + 7] << 8) | bytes[i + 8],
        };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return { width: 800, height: 600 };
}

async function normalizeImageForDocx(
  fileData: string,
  mimeType: string
): Promise<{
  bytes: Uint8Array;
  docxType: 'jpg' | 'png';
  width: number;
  height: number;
}> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const rawBytes = dataUrlToUint8Array(fileData);
    const isPng =
      mimeType.toLowerCase().includes('png') ||
      fileData.slice(0, 40).toLowerCase().includes('image/png');
    const docxType: 'jpg' | 'png' = isPng ? 'png' : 'jpg';
    const dims = readPngOrJpegDimensionsFromBytes(rawBytes, docxType);
    return {
      bytes: rawBytes,
      docxType,
      width: dims.width,
      height: dims.height,
    };
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width || 800;
        const natH = img.naturalHeight || img.height || 600;
        // Clamp gigantic camera photos only for canvas safety while keeping crystal clarity
        const maxCanvasEdge = 2400;
        const downscale = Math.min(1, maxCanvasEdge / Math.max(natW, natH));
        const cw = Math.max(1, Math.round(natW * downscale));
        const ch = Math.max(1, Math.round(natH * downscale));

        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas konnte nicht initialisiert werden.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);

        const isPngPreferred =
          mimeType.toLowerCase().includes('png') && natW * natH <= 1_800_000;
        const outputMime = isPngPreferred ? 'image/png' : 'image/jpeg';
        const encoded = canvas.toDataURL(outputMime, 0.92);
        resolve({
          bytes: dataUrlToUint8Array(encoded),
          docxType: isPngPreferred ? 'png' : 'jpg',
          width: cw,
          height: ch,
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Bilddatei konnte nicht dekodiert werden.'));
    img.src = fileData;
  });
}

const CELL_BORDER = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
} as const;

function makeTableCell(
  text: string,
  options: {
    bold?: boolean;
    fill?: string;
    color?: string;
    size?: number;
    widthPct?: number;
  } = {}
): TableCell {
  return new TableCell({
    borders: CELL_BORDER,
    ...(options.widthPct
      ? { width: { size: options.widthPct, type: WidthType.PERCENTAGE } }
      : {}),
    ...(options.fill
      ? {
          shading: {
            fill: options.fill,
            type: ShadingType.CLEAR,
            color: 'auto',
          },
        }
      : {}),
    margins: {
      top: 90,
      bottom: 90,
      left: 110,
      right: 110,
    },
    children: [
      new Paragraph({
        spacing: { before: 0, after: 0 },
        children: [
          new TextRun({
            text,
            bold: options.bold,
            color: options.color || '0F172A',
            size: options.size || 19, // half-points: 19 = 9.5pt
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function buildMetaTable(appointment: TuevAppointment, exportedAtStr: string): Table {
  const bookedCount = appointment.slots.filter(s => Boolean(s.bookedByUserId)).length;
  const freeCount = Math.max(0, appointment.slots.length - bookedCount);

  const pairs: Array<[string, string]> = [
    ['Datum', formatGermanDateReadable(appointment.date)],
    ['Titel', appointment.title],
    ...(appointment.location ? [['Ort / Treffpunkt', appointment.location] as [string, string]] : []),
    ...(appointment.notes ? [['Hinweise', appointment.notes] as [string, string]] : []),
    ['Auslastung', `${bookedCount} von ${appointment.slots.length} Zeitslots gebucht (${freeCount} frei)`],
    ['Erstellt von', appointment.createdByUserName],
    ['Exportiert am', exportedAtStr],
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: pairs.map(
      ([label, val]) =>
        new TableRow({
          children: [
            makeTableCell(label, {
              bold: true,
              fill: 'F8FAFC',
              color: '334155',
              widthPct: 26,
            }),
            makeTableCell(val, {
              color: '0F172A',
              widthPct: 74,
            }),
          ],
        })
    ),
  });
}

function buildSlotsOverviewTable(
  appointment: TuevAppointment,
  viewer?: TuevDocumentViewer
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      makeTableCell('Slot', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 8 }),
      makeTableCell('Uhrzeit', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 10 }),
      makeTableCell('Status', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 10 }),
      makeTableCell('Verein', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 22 }),
      makeTableCell('Gebucht von', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 14 }),
      makeTableCell('Wagen / Hinweis', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 16 }),
      makeTableCell('Dokumente', { bold: true, fill: '991B1B', color: 'FFFFFF', widthPct: 20 }),
    ],
  });

  const dataRows = appointment.slots.map((slot, idx) => {
    const isBooked = Boolean(slot.bookedByUserId);
    const canSeeDocs = !viewer || canViewTuevSlotDocuments(slot, viewer);
    const hasAnyDocs = Boolean(slot.brauchtumsgutachten || slot.verlaengerung);
    const docsList: string[] = [];
    if (canSeeDocs) {
      if (slot.brauchtumsgutachten) {
        docsList.push(`Gutachten: ${slot.brauchtumsgutachten.fileName}`);
      }
      if (slot.verlaengerung) {
        docsList.push(`Verlängerung: ${slot.verlaengerung.fileName}`);
      }
    }
    const docsText = canSeeDocs
      ? docsList.length > 0
        ? docsList.join(' | ')
        : '—'
      : hasAnyDocs
      ? 'Geschützt (nur für Verein & Admins)'
      : '—';
    const fill = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF';

    return new TableRow({
      children: [
        makeTableCell(`Slot ${idx + 1}`, { fill, bold: true }),
        makeTableCell(`${slot.time} Uhr`, { fill }),
        makeTableCell(isBooked ? 'Gebucht' : 'Frei', {
          fill,
          bold: true,
          color: isBooked ? '0369A1' : '15803D',
        }),
        makeTableCell(
          slot.bookedClubName
            ? `${slot.bookedClubName}${slot.isExternalClub ? ' (Nicht-Narrenkreismitglied)' : ''}`
            : '—',
          { fill }
        ),
        makeTableCell(slot.bookedByUserName || '—', { fill }),
        makeTableCell(slot.vehicleNote || '—', { fill }),
        makeTableCell(docsText, { fill }),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...dataRows],
  });
}

function buildSpreadsheetChildren(
  bytes: Uint8Array,
  fallbackText?: string
): Array<Paragraph | Table> {
  const children: Array<Paragraph | Table> = [];
  const workbook = XLSX.read(bytes, { type: 'array' });

  if (!workbook.SheetNames.length && fallbackText) {
    return buildPlainTextChildren(fallbackText);
  }

  for (const sheetName of workbook.SheetNames) {
    children.push(
      new Paragraph({
        spacing: { before: 160, after: 80 },
        children: [
          new TextRun({
            text: `Tabellenblatt: ${sheetName}`,
            bold: true,
            size: 22,
            color: '1E293B',
          }),
        ],
      })
    );

    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(
      sheet,
      { header: 1, raw: false }
    );

    const nonEmptyRows = matrix.filter(r =>
      Array.isArray(r) && r.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '')
    );

    if (nonEmptyRows.length === 0) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '(Leeres Tabellenblatt)', italics: true, color: '64748B', size: 19 })],
        })
      );
      continue;
    }

    const maxCols = Math.min(
      12,
      Math.max(1, ...nonEmptyRows.map(r => (Array.isArray(r) ? r.length : 1)))
    );

    const rows = nonEmptyRows.slice(0, 500).map((row, rIdx) => {
      const cells: TableCell[] = [];
      for (let c = 0; c < maxCols; c++) {
        const val = row[c] !== undefined && row[c] !== null ? String(row[c]) : '';
        cells.push(
          makeTableCell(val, {
            bold: rIdx === 0,
            fill: rIdx === 0 ? 'E2E8F0' : rIdx % 2 === 0 ? 'FFFFFF' : 'F8FAFC',
            size: 17,
          })
        );
      }
      return new TableRow({
        tableHeader: rIdx === 0,
        children: cells,
      });
    });

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows,
      })
    );
  }

  return children;
}

function buildPlainTextChildren(text: string): Paragraph[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.length === 0) {
    return [
      new Paragraph({
        children: [new TextRun({ text: '(Leere Textdatei)', italics: true, color: '64748B', size: 20 })],
      }),
    ];
  }
  return lines.map(
    line =>
      new Paragraph({
        spacing: { before: 20, after: 40 },
        children: [
          new TextRun({
            text: line || ' ',
            size: 20,
            font: 'Consolas',
            color: '1E293B',
          }),
        ],
      })
  );
}

function htmlToDocxChildren(cleanHtml: string): Array<Paragraph | Table> {
  if (typeof DOMParser === 'undefined') {
    const stripped = cleanHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return buildPlainTextChildren(stripped);
  }

  const doc = new DOMParser().parseFromString(cleanHtml, 'text/html');
  const out: Array<Paragraph | Table> = [];

  const collectRuns = (node: Node, bold = false, italics = false): TextRun[] => {
    const runs: TextRun[] = [];
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent || '';
      if (txt) {
        runs.push(new TextRun({ text: txt, bold, italics, size: 21, font: 'Calibri' }));
      }
      return runs;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') {
        runs.push(new TextRun({ break: 1 }));
        return runs;
      }
      const nextBold = bold || tag === 'strong' || tag === 'b';
      const nextItalic = italics || tag === 'em' || tag === 'i';
      el.childNodes.forEach(child => {
        runs.push(...collectRuns(child, nextBold, nextItalic));
      });
    }
    return runs;
  };

  Array.from(doc.body.children).forEach(el => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const txt = (el.textContent || '').trim();
      if (txt) {
        out.push(
          new Paragraph({
            heading: tag === 'h1' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
            spacing: { before: 160, after: 80 },
            children: [
              new TextRun({
                text: txt,
                bold: true,
                size: tag === 'h1' ? 26 : 23,
                color: '0F172A',
              }),
            ],
          })
        );
      }
    } else if (tag === 'ul' || tag === 'ol') {
      Array.from(el.querySelectorAll('li')).forEach((li, liIdx) => {
        const prefix = tag === 'ol' ? `${liIdx + 1}. ` : '• ';
        const txt = (li.textContent || '').trim();
        if (txt) {
          out.push(
            new Paragraph({
              spacing: { before: 40, after: 40 },
              indent: { left: 360 },
              children: [new TextRun({ text: `${prefix}${txt}`, size: 21, font: 'Calibri' })],
            })
          );
        }
      });
    } else if (tag === 'table') {
      const trs = Array.from(el.querySelectorAll('tr'));
      if (trs.length > 0) {
        const rows = trs.map((tr, rIdx) => {
          const tds = Array.from(tr.querySelectorAll('th, td'));
          return new TableRow({
            children: tds.map(td =>
              makeTableCell((td.textContent || '').trim(), {
                bold: td.tagName.toLowerCase() === 'th' || rIdx === 0,
                fill: td.tagName.toLowerCase() === 'th' ? 'F1F5F9' : 'FFFFFF',
                size: 18,
              })
            ),
          });
        });
        out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
      }
    } else {
      const runs = collectRuns(el);
      if (runs.length > 0) {
        out.push(
          new Paragraph({
            spacing: { before: 60, after: 80 },
            children: runs,
          })
        );
      }
    }
  });

  return out.length > 0
    ? out
    : [
        new Paragraph({
          children: [new TextRun({ text: '(Dokument enthält keinen direkt darstellbaren Text)', italics: true, color: '64748B' })],
        }),
      ];
}

async function renderPdfPagesAsDocxParagraphs(
  fileData: string,
  meta: TuevSlotAttachmentMeta,
  slot: TuevSlot,
  docLabel: string,
  onProgress?: (msg: string) => void
): Promise<{ children: Paragraph[]; pageCount: number }> {
  const { createPdfLoadingTask } = await import('./protocolDocument');
  const loadingTask = await createPdfLoadingTask(fileData);
  const pdfDoc = await loadingTask.promise;
  const children: Paragraph[] = [];
  const totalPages = pdfDoc.numPages;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      onProgress?.(`${meta.fileName}: Seite ${pageNum} von ${totalPages} wird eingebettet…`);
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(
        1.8,
        2200 / Math.max(1, baseViewport.width, baseViewport.height)
      );
      const viewport = page.getViewport({ scale: Math.max(1, targetScale) });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const imgBytes = dataUrlToUint8Array(jpegDataUrl);
      const { width, height } = fitImageDimensions(
        canvas.width,
        canvas.height,
        640,
        pageNum === 1 ? 800 : 880
      );

      if (pageNum > 1) {
        children.push(
          new Paragraph({
            children: [new PageBreak()],
          })
        );
        children.push(
          new Paragraph({
            spacing: { before: 0, after: 80 },
            children: [
              new TextRun({
                text: `${slot.bookedClubName || 'Verein'} (${slot.time} Uhr) · ${docLabel}: ${meta.fileName} — Seite ${pageNum} von ${totalPages}`,
                size: 17,
                italics: true,
                color: '64748B',
              }),
            ],
          })
        );
      }

      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 40, after: 40 },
          children: [
            new ImageRun({
              type: 'jpg',
              data: imgBytes,
              transformation: { width, height },
            }),
          ],
        })
      );
    }
  } finally {
    await loadingTask.destroy();
  }

  return { children, pageCount: totalPages };
}

export async function exportTuevAppointmentToWord(
  appointment: TuevAppointment,
  filesById: Map<string, TuevSlotFile>,
  onProgress?: (statusText: string) => void,
  viewer?: TuevDocumentViewer
): Promise<{
  blob: Blob;
  fileName: string;
  documentCount: number;
  renderedPageCount: number;
}> {
  const exportedAtStr = new Date().toLocaleString('de-DE');

  const docChildren: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { before: 0, after: 40 },
      children: [
        new TextRun({
          text: 'NARRENKREIS BRUCHSAL · OBERZUGMARSCHALL',
          bold: true,
          size: 18,
          color: '991B1B',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 0, after: 160 },
      children: [
        new TextRun({
          text: appointment.title,
          bold: true,
          size: 34,
          color: '0F172A',
          font: 'Calibri',
        }),
      ],
    }),
    buildMetaTable(appointment, exportedAtStr),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 260, after: 120 },
      children: [
        new TextRun({
          text: 'Übersicht der Zeitslots',
          bold: true,
          size: 26,
          color: '991B1B',
          font: 'Calibri',
        }),
      ],
    }),
    buildSlotsOverviewTable(appointment, viewer),
  ];

  // Collect uploaded documents across slots authorized for this viewer
  const attachedDocs: Array<{
    slotIndex: number;
    slot: TuevSlot;
    docKind: TuevSlotDocKind;
    docLabel: string;
    meta: TuevSlotAttachmentMeta;
  }> = [];

  appointment.slots.forEach((slot, idx) => {
    if (viewer && !canViewTuevSlotDocuments(slot, viewer)) {
      return;
    }
    if (slot.brauchtumsgutachten) {
      attachedDocs.push({
        slotIndex: idx,
        slot,
        docKind: 'brauchtumsgutachten',
        docLabel: 'Brauchtumsgutachten',
        meta: slot.brauchtumsgutachten,
      });
    }
    if (slot.verlaengerung) {
      attachedDocs.push({
        slotIndex: idx,
        slot,
        docKind: 'verlaengerung',
        docLabel: 'Verlängerung',
        meta: slot.verlaengerung,
      });
    }
  });

  if (attachedDocs.length === 0) {
    docChildren.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: 'Hinweis: Zu diesem TÜV-Termin sind aktuell keine Dokumente hochgeladen.',
            italics: true,
            size: 20,
            color: '64748B',
          }),
        ],
      })
    );
  } else {
    docChildren.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: `Anlagen: Alle ${attachedDocs.length} hochgeladenen Dokumente werden auf den folgenden Seiten vollständig dargestellt.`,
            bold: true,
            size: 20,
            color: '334155',
          }),
        ],
      })
    );
  }

  let renderedPageCount = 1; // At least page 1 for overview

  for (const item of attachedDocs) {
    const storedFile = filesById.get(item.meta.fileId);

    // Every uploaded document starts cleanly on its own page directly below the overview
    docChildren.push(new Paragraph({ children: [new PageBreak()] }));
    renderedPageCount += 1;

    docChildren.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 0, after: 40 },
        children: [
          new TextRun({
            text: `Slot ${item.slotIndex + 1} (${item.slot.time} Uhr) — ${item.slot.bookedClubName || 'Verein'}${
              item.slot.isExternalClub ? ' (Nicht-Narrenkreismitglied)' : ''
            } — ${item.docLabel}`,
            bold: true,
            size: 24,
            color: '991B1B',
            font: 'Calibri',
          }),
        ],
      })
    );

    const subDetails = [
      `Datei: ${item.meta.fileName} (${formatBytesCompact(item.meta.fileSize)})`,
      item.slot.bookedByUserName ? `Gebucht von: ${item.slot.bookedByUserName}` : '',
      item.slot.vehicleNote ? `Wagen: ${item.slot.vehicleNote}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    docChildren.push(
      new Paragraph({
        spacing: { before: 0, after: 120 },
        children: [
          new TextRun({
            text: subDetails,
            size: 18,
            color: '475569',
            font: 'Calibri',
          }),
        ],
      })
    );

    if (!storedFile?.fileData) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({
              text: 'Die Datei-Inhalte konnten für diesen Anhang nicht aus der Datenbank geladen werden.',
              italics: true,
              color: 'B91C1C',
              size: 20,
            }),
          ],
        })
      );
      continue;
    }

    const kind = detectExportAttachmentKind(storedFile);
    onProgress?.(`${item.docLabel} (${item.meta.fileName}) wird verarbeitet…`);

    try {
      if (kind === 'pdf') {
        const { children: pdfChildren, pageCount } = await renderPdfPagesAsDocxParagraphs(
          storedFile.fileData,
          item.meta,
          item.slot,
          item.docLabel,
          onProgress
        );
        docChildren.push(...pdfChildren);
        renderedPageCount += Math.max(0, pageCount - 1);
      } else if (kind === 'image') {
        const normalized = await normalizeImageForDocx(
          storedFile.fileData,
          storedFile.fileType
        );
        const { width, height } = fitImageDimensions(
          normalized.width,
          normalized.height,
          640,
          800
        );
        docChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 40, after: 40 },
            children: [
              new ImageRun({
                type: normalized.docxType,
                data: normalized.bytes,
                transformation: { width, height },
              }),
            ],
          })
        );
      } else if (kind === 'docx') {
        const { convertDocxToSafeHtml } = await import('./protocolDocument');
        const safeHtml = await convertDocxToSafeHtml(storedFile.fileData);
        docChildren.push(...htmlToDocxChildren(safeHtml));
      } else if (kind === 'spreadsheet') {
        const bytes = dataUrlToUint8Array(storedFile.fileData);
        const fallback = item.meta.fileName.toLowerCase().endsWith('.csv')
          ? decodeTextDataUrl(storedFile.fileData)
          : undefined;
        docChildren.push(...buildSpreadsheetChildren(bytes, fallback));
      } else if (kind === 'text') {
        const text = decodeTextDataUrl(storedFile.fileData);
        docChildren.push(...buildPlainTextChildren(text));
      } else {
        docChildren.push(
          new Paragraph({
            spacing: { before: 80, after: 80 },
            children: [
              new TextRun({
                text: `Das Dateiformat „${item.meta.fileName}“ (${item.meta.fileType || 'Unbekannt'}) kann nicht direkt als Seitenvorschau in Word eingebettet werden.`,
                italics: true,
                color: '92400E',
                size: 20,
              }),
            ],
          })
        );
      }
    } catch (err) {
      docChildren.push(
        new Paragraph({
          spacing: { before: 80, after: 80 },
          children: [
            new TextRun({
              text: `Hinweis beim Einbetten von „${item.meta.fileName}“: ${
                err instanceof Error ? err.message : 'Datei konnte nicht gerendert werden.'
              }`,
              italics: true,
              color: 'B91C1C',
              size: 20,
            }),
          ],
        })
      );
    }
  }

  onProgress?.('Word-Dokument (.docx) wird erstellt…');

  const wordDoc = new Document({
    creator: 'Narrenkreis Bruchsal — Oberzugmarschall',
    title: appointment.title,
    description: `TÜV-Termin Übersicht und hochgeladene Unterlagen (${appointment.date})`,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720, // 0.5 in (~1.27cm)
              bottom: 720,
              left: 720,
              right: 720,
            },
            size: {
              width: 11906, // A4 width in twips
              height: 16838, // A4 height in twips
            },
          },
        },
        children: docChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(wordDoc);
  return {
    blob,
    fileName: buildTuevWordFileName(appointment),
    documentCount: attachedDocs.length,
    renderedPageCount,
  };
}
