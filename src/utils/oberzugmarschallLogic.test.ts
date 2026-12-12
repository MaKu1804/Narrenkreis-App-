import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  generateTuevSlots,
  resizeTuevSlots,
  bookTuevSlot,
  updateTuevSlotDocuments,
  cancelTuevSlotBooking,
  collectTuevAppointmentFileIds,
  canViewTuevSlotDocuments,
  validateTuevSlotFileData,
  splitDataUrlIntoChunks,
  assembleDataUrlFromChunks,
  summarizeTuevAppointment,
  resolveTuevBookingClub,
  EXTERNAL_TUEV_CLUB_OPTION,
  toggleOzmPollVote,
  validateOzmPostInput,
  validateWurfmaterialInput,
  validateOzmFileInput,
  buildDownloadableTextFileName,
  detectOzmFileBadge,
  type TuevAppointment,
  type TuevSlotFile,
} from './oberzugmarschallLogic.ts';
import {
  buildTuevWordFileName,
  dataUrlToUint8Array,
  fitImageDimensions,
  detectExportAttachmentKind,
  exportTuevAppointmentToWord,
} from './tuevExport.ts';
import type { Poll } from './clubLogic.ts';

test('generateTuevSlots creates requested count of sequential slots', () => {
  const slots = generateTuevSlots(4, '09:00', 30, 'tuev');
  assert.equal(slots.length, 4);
  assert.deepEqual(
    slots.map(s => s.time),
    ['09:00', '09:30', '10:00', '10:30']
  );
});

test('resizeTuevSlots preserves existing times & bookings when expanding or shrinking', () => {
  const initial = [
    { id: 's1', time: '08:30', bookedByUserId: 'u1', bookedByUserName: 'Martin' },
    { id: 's2', time: '09:15' },
  ];

  const expanded = resizeTuevSlots(initial, 4, 20);
  assert.equal(expanded.length, 4);
  assert.equal(expanded[0].bookedByUserId, 'u1');
  assert.equal(expanded[1].time, '09:15');
  assert.equal(expanded[2].time, '09:35');
  assert.equal(expanded[3].time, '09:55');

  const shrunk = resizeTuevSlots(expanded, 1);
  assert.equal(shrunk.length, 1);
  assert.equal(shrunk[0].bookedByUserId, 'u1');
});

test('bookTuevSlot and cancelTuevSlotBooking enforce double-booking & authorization rules', () => {
  const appt: TuevAppointment = {
    id: 'tuev-1',
    date: '2027-01-23',
    title: 'TÜV Abnahme Bruchsal',
    slots: [
      { id: 's1', time: '10:00' },
      { id: 's2', time: '10:30' },
    ],
    createdByUserId: 'admin-1',
    createdByUserName: 'Admin',
    createdAt: '2026-12-01T10:00:00Z',
  };

  // Book slot s1 with Brauchtumsgutachten and Verlängerung
  const res1 = bookTuevSlot(appt, 's1', {
    userId: 'user-a',
    userName: 'Max Muster',
    clubId: 'club-gkg',
    clubName: 'GKG Bruchsal',
    vehicleNote: 'Prunkwagen',
    brauchtumsgutachten: {
      fileId: 'tf-1',
      fileName: 'gutachten.pdf',
      fileSize: 1200,
      fileType: 'application/pdf',
      uploadedAt: '2026-12-02T10:00:00Z',
    },
    verlaengerung: {
      fileId: 'tf-2',
      fileName: 'verlaengerung.jpg',
      fileSize: 800,
      fileType: 'image/jpeg',
      uploadedAt: '2026-12-02T10:00:00Z',
    },
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.appointment.slots[0].bookedClubName, 'GKG Bruchsal');
  assert.equal(res1.appointment.slots[0].brauchtumsgutachten?.fileId, 'tf-1');
  assert.equal(res1.appointment.slots[0].verlaengerung?.fileId, 'tf-2');
  assert.deepEqual(collectTuevAppointmentFileIds(res1.appointment), ['tf-1', 'tf-2']);

  // Attempt double booking
  const resDouble = bookTuevSlot(res1.appointment, 's1', {
    userId: 'user-b',
    userName: 'Anna Test',
    clubId: 'club-hcc',
    clubName: 'HCC Hambrücken',
  });
  assert.equal(resDouble.ok, false);
  assert.match(resDouble.error || '', /vergeben/);

  // Summary check
  const summary = summarizeTuevAppointment(res1.appointment);
  assert.deepEqual(summary, { totalSlots: 2, bookedCount: 1, freeCount: 1 });

  // Non-owner non-admin cannot cancel or update docs
  const cancelDenied = cancelTuevSlotBooking(res1.appointment, 's1', 'user-b', false);
  assert.equal(cancelDenied.ok, false);
  const updateDenied = updateTuevSlotDocuments(res1.appointment, 's1', 'user-b', false, {
    verlaengerung: null,
  });
  assert.equal(updateDenied.ok, false);

  // Owner can replace/remove attached docs and get removedFileIds back
  const updateOk = updateTuevSlotDocuments(res1.appointment, 's1', 'user-a', false, {
    verlaengerung: null,
  });
  assert.equal(updateOk.ok, true);
  assert.deepEqual(updateOk.removedFileIds, ['tf-2']);
  assert.equal(updateOk.appointment.slots[0].brauchtumsgutachten?.fileId, 'tf-1');
  assert.equal(updateOk.appointment.slots[0].verlaengerung, undefined);

  // Owner cancel returns remaining attached fileIds for cleanup
  const cancelOk = cancelTuevSlotBooking(updateOk.appointment, 's1', 'user-a', false);
  assert.equal(cancelOk.ok, true);
  assert.equal(cancelOk.appointment.slots[0].bookedByUserId, undefined);
  assert.deepEqual(cancelOk.removedFileIds, ['tf-1']);

  // Admin can cancel someone else's booking
  const cancelAdmin = cancelTuevSlotBooking(res1.appointment, 's1', 'admin-1', true);
  assert.equal(cancelAdmin.ok, true);
  assert.equal(cancelAdmin.appointment.slots[0].bookedByUserId, undefined);
  assert.deepEqual(cancelAdmin.removedFileIds, ['tf-1', 'tf-2']);
});

test('resolveTuevBookingClub locks normal members to own club and lets Praesidium choose any or external club', () => {
  const clubs = [
    { id: 'c1', name: 'GKG Bruchsal' },
    { id: 'c2', name: 'HCC Hambrücken' },
  ];

  // Normal member attempting to book for c2 or external gets locked to own club c1
  const memberRes = resolveTuevBookingClub({
    isPraesidium: false,
    userClubId: 'c1',
    clubs,
    selectedClubOption: 'c2',
    externalClubName: 'Fremder Gastverein',
  });
  assert.equal(memberRes.ok, true);
  if (memberRes.ok) {
    assert.equal(memberRes.clubId, 'c1');
    assert.equal(memberRes.clubName, 'GKG Bruchsal');
    assert.equal(memberRes.isExternalClub, false);
  }

  // Normal member without valid clubId fails cleanly
  const memberMissing = resolveTuevBookingClub({
    isPraesidium: false,
    userClubId: 'unknown',
    clubs,
  });
  assert.equal(memberMissing.ok, false);

  // Praesidium can pick any Narrenkreis club
  const adminClubRes = resolveTuevBookingClub({
    isPraesidium: true,
    userClubId: 'c1',
    clubs,
    selectedClubOption: 'c2',
  });
  assert.equal(adminClubRes.ok, true);
  if (adminClubRes.ok) {
    assert.equal(adminClubRes.clubId, 'c2');
    assert.equal(adminClubRes.clubName, 'HCC Hambrücken');
    assert.equal(adminClubRes.isExternalClub, false);
  }

  // Praesidium selecting external club requires valid club name
  const adminExternalEmpty = resolveTuevBookingClub({
    isPraesidium: true,
    userClubId: 'c1',
    clubs,
    selectedClubOption: EXTERNAL_TUEV_CLUB_OPTION,
    externalClubName: '  ',
  });
  assert.equal(adminExternalEmpty.ok, false);

  const adminExternalOk = resolveTuevBookingClub({
    isPraesidium: true,
    userClubId: 'c1',
    clubs,
    selectedClubOption: EXTERNAL_TUEV_CLUB_OPTION,
    externalClubName: '  Narrenfreunde Musterdorf e.V.  ',
  });
  assert.equal(adminExternalOk.ok, true);
  if (adminExternalOk.ok) {
    assert.equal(adminExternalOk.clubId, 'external');
    assert.equal(adminExternalOk.clubName, 'Narrenfreunde Musterdorf e.V.');
    assert.equal(adminExternalOk.isExternalClub, true);
  }

  // Verify bookTuevSlot + updateTuevSlotDocuments preserve isExternalClub
  const appt: TuevAppointment = {
    id: 'tuev-ext',
    date: '2026-12-03',
    title: 'TÜV Termin',
    slots: [{ id: 's1', time: '09:00' }],
    createdByUserId: 'admin-1',
    createdByUserName: 'Admin',
    createdAt: '2026-12-01T10:00:00Z',
  };
  const booked = bookTuevSlot(appt, 's1', {
    userId: 'admin-1',
    userName: 'Admin',
    clubId: 'external',
    clubName: 'Narrenfreunde Musterdorf e.V.',
    isExternalClub: true,
  });
  assert.equal(booked.ok, true);
  assert.equal(booked.appointment.slots[0].isExternalClub, true);

  const updated = updateTuevSlotDocuments(booked.appointment, 's1', 'admin-1', true, {
    vehicleNote: 'Gastwagen 1',
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.appointment.slots[0].isExternalClub, true);
});

test('validateTuevSlotFileData allows arbitrary large files and chunk splitting roundtrips intact', () => {
  assert.equal(validateTuevSlotFileData('').valid, false);
  assert.equal(validateTuevSlotFileData('data:image/jpeg;base64,/9j/4AAQ').valid, true);

  // > 2 MB simulated DataURL passes validation cleanly
  const largePayload = `data:application/pdf;base64,${'A'.repeat(2_100_000)}`;
  assert.equal(validateTuevSlotFileData(largePayload).valid, true);

  const chunks = splitDataUrlIntoChunks(largePayload, 600_000);
  assert.equal(chunks.length, 4);
  const reassembled = assembleDataUrlFromChunks(
    [...chunks].reverse().map((c, idx) => ({
      chunkIndex: chunks.length - 1 - idx,
      data: c,
    }))
  );
  assert.equal(reassembled, largePayload);
});

test('toggleOzmPollVote handles single and multiple choice polls accurately', () => {
  const singlePoll: Poll = {
    question: 'Startzeit?',
    allowMultiple: false,
    options: [
      { id: 'o1', text: '13:11', votes: ['u1'] },
      { id: 'o2', text: '14:11', votes: [] },
    ],
  };

  const switched = toggleOzmPollVote(singlePoll, 'u1', 'o2');
  assert.deepEqual(switched.options[0].votes, []);
  assert.deepEqual(switched.options[1].votes, ['u1']);

  const toggledOff = toggleOzmPollVote(switched, 'u1', 'o2');
  assert.deepEqual(toggledOff.options[1].votes, []);

  const multiPoll: Poll = { ...singlePoll, allowMultiple: true };
  const addedSecond = toggleOzmPollVote(multiPoll, 'u1', 'o2');
  assert.deepEqual(addedSecond.options[0].votes, ['u1']);
  assert.deepEqual(addedSecond.options[1].votes, ['u1']);
});

test('validation helpers check mandatory fields and allow arbitrarily large files', () => {
  assert.equal(validateOzmPostInput({ title: '', content: 'Test' }).valid, false);
  assert.equal(
    validateOzmPostInput({ title: 'Zugweg', content: 'Details', includePoll: true, pollQuestion: 'Ok?', pollOptions: ['Ja'] }).valid,
    false
  );
  assert.equal(
    validateOzmPostInput({ title: 'Zugweg', content: 'Details', includePoll: true, pollQuestion: 'Ok?', pollOptions: ['Ja', 'Nein'] }).valid,
    true
  );

  assert.equal(validateWurfmaterialInput({ name: 'Katalog', contactName: '' }).valid, false);
  assert.equal(
    validateWurfmaterialInput({
      name: 'Katalog 2027 (Groß)',
      contactName: 'Herr Schmidt',
      fileName: 'katalog-gross.pdf',
      fileData: `data:application/pdf;base64,${'A'.repeat(2_500_000)}`,
    }).valid,
    true
  );
  assert.equal(
    validateWurfmaterialInput({
      name: 'Katalog 2027 (Chunked)',
      contactName: 'Herr Schmidt',
      fileName: 'katalog.pdf',
      chunkCount: 4,
    }).valid,
    true
  );
  assert.equal(
    validateWurfmaterialInput({
      name: 'Katalog 2027',
      contactName: 'Herr Schmidt',
      fileName: 'katalog.pdf',
      fileData: 'data:application/pdf;base64,JVBERi0xLjQ=',
    }).valid,
    true
  );

  assert.equal(validateOzmFileInput({ title: '', mode: 'created', textContent: 'Hallo' }).valid, false);
  assert.equal(validateOzmFileInput({ title: 'Checkliste', mode: 'created', textContent: 'Punkt 1' }).valid, true);
  assert.equal(validateOzmFileInput({ title: 'Plan', mode: 'uploaded' }).valid, false);
  assert.equal(
    validateOzmFileInput({
      title: 'Großes Zugplan-PDF',
      mode: 'uploaded',
      fileName: 'zugplan-gross.pdf',
      fileData: `data:application/pdf;base64,${'B'.repeat(2_500_000)}`,
    }).valid,
    true
  );
  assert.equal(
    validateOzmFileInput({
      title: 'Aufstellung',
      mode: 'uploaded',
      fileName: 'aufstellung.xlsx',
      fileData: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEs=',
    }).valid,
    true
  );
});

test('file badge & text filename helpers produce clean German outputs', () => {
  assert.equal(buildDownloadableTextFileName('Übersicht Zugaufstellung 2027!'), 'uebersicht-zugaufstellung-2027.txt');
  assert.equal(detectOzmFileBadge({ mode: 'created' }), 'Direkt erstellt');
  assert.equal(detectOzmFileBadge({ mode: 'uploaded', fileName: 'plan.xlsx', fileType: '' }), 'Excel');
  assert.equal(detectOzmFileBadge({ mode: 'uploaded', fileName: 'bericht.docx', fileType: '' }), 'Word');
  assert.equal(detectOzmFileBadge({ mode: 'uploaded', fileName: 'merkblatt.pdf', fileType: 'application/pdf' }), 'PDF');
});

test('tuevExport embeds overview and multi-page documents inline into a single Word (.docx) file', async () => {
  const appt: TuevAppointment = {
    id: 'tuev-exp',
    date: '2026-12-03',
    title: 'TÜV Abnahme Bruchsal',
    location: 'Festplatz',
    notes: 'Bitte Papiere mitbringen.',
    slots: [
      {
        id: 's1',
        time: '08:00',
        bookedByUserId: 'u1',
        bookedByUserName: 'Max',
        bookedClubId: 'c1',
        bookedClubName: 'Drehfüchs Grobach',
        vehicleNote: 'Prunkwagen <1>',
        brauchtumsgutachten: {
          fileId: 'tf-1',
          fileName: 'Pruefliste.csv',
          fileSize: 42,
          fileType: 'text/csv',
          uploadedAt: '2026-12-02T10:00:00Z',
        },
        verlaengerung: {
          fileId: 'tf-2',
          fileName: 'Verlaengerung.png',
          fileSize: 70,
          fileType: 'image/png',
          uploadedAt: '2026-12-02T10:05:00Z',
        },
      },
      { id: 's2', time: '08:30' },
    ],
    createdByUserId: 'admin-1',
    createdByUserName: 'Martin Kuntzsch',
    createdAt: '2026-12-01T10:00:00Z',
  };

  assert.equal(
    buildTuevWordFileName(appt),
    'TUEV-Termin_2026-12-03_TUeV-Abnahme-Bruchsal.docx'
  );

  const decoded = dataUrlToUint8Array('data:text/plain;base64,SGVsbG8=');
  assert.equal(new TextDecoder().decode(decoded), 'Hello');

  assert.deepEqual(fitImageDimensions(1280, 1600, 640, 800), { width: 640, height: 800 });
  assert.equal(detectExportAttachmentKind({ fileName: 'test.pdf', fileType: 'application/pdf', fileData: '' }), 'pdf');
  assert.equal(detectExportAttachmentKind({ fileName: 'foto.jpeg', fileType: 'image/jpeg', fileData: '' }), 'image');
  assert.equal(detectExportAttachmentKind({ fileName: 'liste.xlsx', fileType: '', fileData: '' }), 'spreadsheet');

  // Valid 1x1 PNG base64
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const csvBase64 = Buffer.from('Punkt;Status\nBremsen;OK\nLicht;OK', 'utf8').toString('base64');

  const filesMap = new Map<string, TuevSlotFile>([
    [
      'tf-1',
      {
        id: 'tf-1',
        appointmentId: 'tuev-exp',
        slotId: 's1',
        docKind: 'brauchtumsgutachten',
        fileName: 'Pruefliste.csv',
        fileSize: 32,
        fileType: 'text/csv',
        fileData: `data:text/csv;base64,${csvBase64}`,
        uploadedByUserId: 'u1',
        uploadedByUserName: 'Max',
        uploadedAt: '2026-12-02T10:00:00Z',
      },
    ],
    [
      'tf-2',
      {
        id: 'tf-2',
        appointmentId: 'tuev-exp',
        slotId: 's1',
        docKind: 'verlaengerung',
        fileName: 'Verlaengerung.png',
        fileSize: 68,
        fileType: 'image/png',
        fileData: `data:image/png;base64,${tinyPngBase64}`,
        uploadedByUserId: 'u1',
        uploadedByUserName: 'Max',
        uploadedAt: '2026-12-02T10:05:00Z',
      },
    ],
  ]);

  const exported = await exportTuevAppointmentToWord(appt, filesMap);
  assert.equal(exported.documentCount, 2);
  assert.equal(exported.fileName, 'TUEV-Termin_2026-12-03_TUeV-Abnahme-Bruchsal.docx');
  assert.ok(exported.renderedPageCount >= 3);
  assert.ok(exported.blob.size > 1500);

  // Inspect generated .docx archive contents cleanly
  const docxZip = await JSZip.loadAsync(await exported.blob.arrayBuffer());
  const documentXml = await docxZip.file('word/document.xml')?.async('string');
  assert.ok(documentXml);
  assert.match(documentXml, /TÜV Abnahme Bruchsal/);
  assert.match(documentXml, /Drehfüchs Grobach/);
  assert.match(documentXml, /Pruefliste\.csv/);
  assert.match(documentXml, /Bremsen/);
  assert.match(documentXml, /Verlaengerung\.png/);

  const mediaFiles = Object.keys(docxZip.files).filter(name => name.startsWith('word/media/'));
  assert.equal(mediaFiles.length, 1);
});

test('canViewTuevSlotDocuments, collectTuevAppointmentFileIds and Word export restrict slot documents to owning club and admins', async () => {
  const csvClubABase64 = Buffer.from('Pruefung;Wert\nClubA_Check;OK', 'utf8').toString('base64');
  const csvClubBBase64 = Buffer.from('Pruefung;Wert\nClubB_Geheimwert;STRENG_VERTRAULICH', 'utf8').toString('base64');
  const csvExtBase64 = Buffer.from('Pruefung;Wert\nKofeifa_Geheimwert;NUR_ADMIN', 'utf8').toString('base64');

  const appt: TuevAppointment = {
    id: 'tuev-acl',
    date: '2026-12-12',
    title: 'TÜV-Wagenabnahme Bruchsal',
    slots: [
      {
        id: 'slot-a',
        time: '08:00',
        bookedByUserId: 'user-a1',
        bookedByUserName: 'Max (Club A)',
        bookedClubId: 'club-a',
        bookedClubName: 'Verein A',
        brauchtumsgutachten: {
          fileId: 'file-a',
          fileName: 'Gutachten_ClubA.csv',
          fileSize: 40,
          fileType: 'text/csv',
          uploadedAt: '2026-12-08T10:00:00Z',
        },
      },
      {
        id: 'slot-b',
        time: '08:45',
        // Admin booked on behalf of Club B
        bookedByUserId: 'admin-1',
        bookedByUserName: 'Martin Kuntzsch',
        bookedClubId: 'club-b',
        bookedClubName: 'Verein B',
        brauchtumsgutachten: {
          fileId: 'file-b',
          fileName: 'Geheim_ClubB.csv',
          fileSize: 45,
          fileType: 'text/csv',
          uploadedAt: '2026-12-08T10:05:00Z',
        },
      },
      {
        id: 'slot-ext',
        time: '09:30',
        bookedByUserId: 'admin-1',
        bookedByUserName: 'Martin Kuntzsch',
        bookedClubId: 'external',
        bookedClubName: 'Kofeifa',
        isExternalClub: true,
        verlaengerung: {
          fileId: 'file-ext',
          fileName: 'Kofeifa_Verlaengerung.csv',
          fileSize: 45,
          fileType: 'text/csv',
          uploadedAt: '2026-12-08T10:10:00Z',
        },
      },
      { id: 'slot-free', time: '10:15' },
    ],
    createdByUserId: 'admin-1',
    createdByUserName: 'Martin Kuntzsch',
    createdAt: '2026-12-01T10:00:00Z',
  };

  const adminViewer = { userId: 'admin-1', clubId: 'club-admin', isAdmin: true };
  const clubAColleague = { userId: 'user-a2', clubId: 'club-a', isAdmin: false };
  const clubBMember = { userId: 'user-b1', clubId: 'club-b', isAdmin: false };
  const clubCOutsider = { userId: 'user-c1', clubId: 'club-c', isAdmin: false };

  // Slot access checks
  assert.equal(canViewTuevSlotDocuments(appt.slots[3], adminViewer), false); // free slot
  assert.equal(canViewTuevSlotDocuments(appt.slots[0], adminViewer), true);
  assert.equal(canViewTuevSlotDocuments(appt.slots[1], adminViewer), true);
  assert.equal(canViewTuevSlotDocuments(appt.slots[2], adminViewer), true);

  assert.equal(canViewTuevSlotDocuments(appt.slots[0], clubAColleague), true);
  assert.equal(canViewTuevSlotDocuments(appt.slots[1], clubAColleague), false);
  assert.equal(canViewTuevSlotDocuments(appt.slots[2], clubAColleague), false);

  // Member of Club B sees Club B slot even though an Admin booked it for Club B
  assert.equal(canViewTuevSlotDocuments(appt.slots[1], clubBMember), true);
  assert.equal(canViewTuevSlotDocuments(appt.slots[0], clubBMember), false);
  assert.equal(canViewTuevSlotDocuments(appt.slots[2], clubBMember), false);

  // Outsider sees nothing
  assert.deepEqual(collectTuevAppointmentFileIds(appt, clubCOutsider), []);
  assert.deepEqual(collectTuevAppointmentFileIds(appt, clubAColleague), ['file-a']);
  assert.deepEqual(collectTuevAppointmentFileIds(appt, clubBMember), ['file-b']);
  assert.deepEqual(collectTuevAppointmentFileIds(appt, adminViewer), ['file-a', 'file-b', 'file-ext']);
  assert.deepEqual(collectTuevAppointmentFileIds(appt), ['file-a', 'file-b', 'file-ext']);

  const filesMap = new Map<string, TuevSlotFile>([
    [
      'file-a',
      {
        id: 'file-a',
        appointmentId: 'tuev-acl',
        slotId: 'slot-a',
        docKind: 'brauchtumsgutachten',
        fileName: 'Gutachten_ClubA.csv',
        fileSize: 40,
        fileType: 'text/csv',
        fileData: `data:text/csv;base64,${csvClubABase64}`,
        uploadedByUserId: 'user-a1',
        uploadedByUserName: 'Max (Club A)',
        uploadedAt: '2026-12-08T10:00:00Z',
      },
    ],
    [
      'file-b',
      {
        id: 'file-b',
        appointmentId: 'tuev-acl',
        slotId: 'slot-b',
        docKind: 'brauchtumsgutachten',
        fileName: 'Geheim_ClubB.csv',
        fileSize: 45,
        fileType: 'text/csv',
        fileData: `data:text/csv;base64,${csvClubBBase64}`,
        uploadedByUserId: 'admin-1',
        uploadedByUserName: 'Martin Kuntzsch',
        uploadedAt: '2026-12-08T10:05:00Z',
      },
    ],
    [
      'file-ext',
      {
        id: 'file-ext',
        appointmentId: 'tuev-acl',
        slotId: 'slot-ext',
        docKind: 'verlaengerung',
        fileName: 'Kofeifa_Verlaengerung.csv',
        fileSize: 45,
        fileType: 'text/csv',
        fileData: `data:text/csv;base64,${csvExtBase64}`,
        uploadedByUserId: 'admin-1',
        uploadedByUserName: 'Martin Kuntzsch',
        uploadedAt: '2026-12-08T10:10:00Z',
      },
    ],
  ]);

  // Club A colleague Word export must only include Club A's file and redact other clubs' filenames
  const exportClubA = await exportTuevAppointmentToWord(appt, filesMap, undefined, clubAColleague);
  assert.equal(exportClubA.documentCount, 1);
  const zipClubA = await JSZip.loadAsync(await exportClubA.blob.arrayBuffer());
  const xmlClubA = (await zipClubA.file('word/document.xml')?.async('string')) || '';
  assert.match(xmlClubA, /Gutachten_ClubA\.csv/);
  assert.match(xmlClubA, /ClubA_Check/);
  assert.match(xmlClubA, /Geschützt \(nur für Verein &amp; Admins\)|Geschützt \(nur für Verein & Admins\)/);
  assert.doesNotMatch(xmlClubA, /Geheim_ClubB\.csv/);
  assert.doesNotMatch(xmlClubA, /ClubB_Geheimwert/);
  assert.doesNotMatch(xmlClubA, /Kofeifa_Verlaengerung\.csv/);
  assert.doesNotMatch(xmlClubA, /Kofeifa_Geheimwert/);

  // Admin Word export includes all 3 documents across all clubs
  const exportAdmin = await exportTuevAppointmentToWord(appt, filesMap, undefined, adminViewer);
  assert.equal(exportAdmin.documentCount, 3);
  const zipAdmin = await JSZip.loadAsync(await exportAdmin.blob.arrayBuffer());
  const xmlAdmin = (await zipAdmin.file('word/document.xml')?.async('string')) || '';
  assert.match(xmlAdmin, /Gutachten_ClubA\.csv/);
  assert.match(xmlAdmin, /Geheim_ClubB\.csv/);
  assert.match(xmlAdmin, /Kofeifa_Verlaengerung\.csv/);
});

