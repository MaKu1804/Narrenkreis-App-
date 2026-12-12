import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { exportTuevAppointmentToWord } from './tuevExport.ts';
import type { TuevAppointment, TuevSlotFile } from './oberzugmarschallLogic.ts';

test('tuevExport embeds Excel spreadsheet generated and parsed with SheetJS >= 0.20.3', async () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Fahrzeug', 'Kennzeichen', 'Prüfpunkt'],
    ['Prunkwagen 1', 'KA-NK 1111', 'Bremsanlage OK'],
    ['Komitee-Anhänger', 'KA-NK 2222', 'Beleuchtung OK'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Fahrzeugliste');

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const dataUrl = `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`;

  const fileId = 'file-xlsx-test-1';
  const appointment: TuevAppointment = {
    id: 'tuev-test-1',
    date: '2026-11-15',
    title: 'TÜV Abnahme Prunkwagen',
    location: 'Bauhof Bruchsal',
    createdByUserId: 'u-1',
    createdByUserName: 'Oberzugmarschall',
    createdAt: '2026-10-01T10:00:00.000Z',
    slots: [
      {
        id: 'slot-1',
        time: '09:00',
        bookedClubId: 'club-1',
        bookedClubName: 'Testverein Bruchsal',
        bookedByUserId: 'u-2',
        bookedByUserName: 'Max Mustermann',
        brauchtumsgutachten: {
          fileId,
          fileName: 'Wagenliste.xlsx',
          fileSize: base64.length,
          fileType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          uploadedAt: '2026-10-02T10:00:00.000Z',
        },
      },
    ],
  };

  const filesMap = new Map<string, TuevSlotFile>([
    [
      fileId,
      {
        id: fileId,
        appointmentId: appointment.id,
        slotId: 'slot-1',
        docKind: 'brauchtumsgutachten',
        fileName: 'Wagenliste.xlsx',
        fileSize: base64.length,
        fileType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileData: dataUrl,
        uploadedByUserId: 'u-2',
        uploadedByUserName: 'Max Mustermann',
        uploadedAt: '2026-10-02T10:00:00.000Z',
      },
    ],
  ]);

  const result = await exportTuevAppointmentToWord(appointment, filesMap);
  assert.equal(result.documentCount, 1);
  assert.ok(result.blob instanceof Blob);
  assert.ok(result.blob.size > 1000, 'Expected non-empty generated .docx archive');
  assert.match(result.fileName, /^TUEV-Termin_2026-11-15_.*\.docx$/);
});
