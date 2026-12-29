// Datenschutzerklärung der Narrenkreis-App.
// Entwurf (Dezember 2026) – vor der Veröffentlichung vom Verein rechtlich prüfen lassen.

export interface PrivacyBlock {
  /** Optional sub-heading inside a section. */
  heading?: string;
  paragraphs?: string[];
  list?: string[];
}

export interface PrivacySection {
  title: string;
  blocks: PrivacyBlock[];
}

export const PRIVACY_POLICY_STAND = 'Dezember 2026';

export const PRIVACY_POLICY_SECTIONS: PrivacySection[] = [
  {
    title: '1. Verantwortlicher',
    blocks: [
      {
        paragraphs: [
          'Verantwortlich für die Datenverarbeitung in dieser App ist der Narrenkreis Bruchsal (Interessensgemeinschaft in Sachen Fasnacht), c/o Lars Dettweiler, Sandäckerweg 2, 76646 Bruchsal, vertreten durch Lars Dettweiler.',
          'E-Mail: Larsdettweiler@web.de · Telefon: +49 175 5212337. Weitere Angaben finden Sie im Impressum.',
          'Bei Fragen zum Datenschutz und zur Ausübung Ihrer Rechte können Sie sich jederzeit an diese Adresse oder an ein Mitglied des Präsidiums wenden.',
        ],
      },
    ],
  },
  {
    title: '2. Worum es geht',
    blocks: [
      {
        paragraphs: [
          'Die App ist ein geschützter Mitgliederbereich für die Vereine des Narrenkreises Bruchsal. Sie dient dem Austausch und der Abstimmung zwischen den Vereinen: Forum, Termine und Ausflüge, Vereinsverzeichnis, Protokolle, Nachrichten, Bereich der Vereinigung Baden-Pfalz sowie der Bereich des Oberzugmarschalls (z. B. Wurfmaterial und TÜV-Termine).',
          'Wir verwenden keine Werbung, keine Analyse- oder Trackingdienste und keine Cookies zu Werbezwecken.',
        ],
      },
    ],
  },
  {
    title: '3. Hosting und Datenbank (Google)',
    blocks: [
      {
        paragraphs: [
          'Die App und ihre Datenbank laufen auf der Infrastruktur von Google (Google Cloud und Firebase, u. a. Firebase Authentication und Cloud Firestore). Alle Inhalte der App – Profile, Beiträge, Termine, Nachrichten und hochgeladene Dateien – werden dort gespeichert.',
          'Google verarbeitet die Daten in unserem Auftrag. Mit Google besteht ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO (Google Cloud/Firebase Data Processing Terms). Google kann Daten auch auf Servern in den USA verarbeiten; dazu Abschnitt 12.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Bereitstellung des Mitgliederbereichs) und Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einem sicheren und zuverlässigen Betrieb).',
        ],
      },
      {
        heading: 'Server-Protokolle',
        paragraphs: [
          'Beim Aufruf der App werden technisch bedingt Daten an die Server von Google übermittelt und dort kurzzeitig protokolliert, insbesondere IP-Adresse, Datum und Uhrzeit, aufgerufene Adresse, Browser und Betriebssystem. Das ist für die Auslieferung der App und zur Abwehr von Angriffen nötig (Art. 6 Abs. 1 lit. f DSGVO). Wir werten diese Protokolle nicht aus und führen sie nicht mit anderen Daten zusammen.',
        ],
      },
    ],
  },
  {
    title: '4. Registrierung und Anmeldung',
    blocks: [
      {
        paragraphs: [
          'Für Registrierung und Anmeldung nutzen wir Firebase Authentication. Dort werden Ihre E-Mail-Adresse, Ihr Passwort, der Zeitpunkt der Registrierung und der letzten Anmeldung sowie zum Schutz vor Missbrauch technische Daten wie die IP-Adresse verarbeitet. Ihr Passwort wird nur verschlüsselt (als Hash) gespeichert; wir können es nicht einsehen.',
          'Damit Sie sich auch mit Ihrem Namen anmelden können, speichern wir eine Zuordnung von Namen zu E-Mail-Adresse.',
          'Wenn Sie „Passwort vergessen“ nutzen, verschickt Google in unserem Auftrag eine E-Mail mit einem Link zum Zurücksetzen.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
        ],
      },
    ],
  },
  {
    title: '5. Mitgliederprofil und Mitgliederverzeichnis',
    blocks: [
      {
        paragraphs: ['Bei der Registrierung und im Profil verarbeiten wir:'],
        list: [
          'Pflichtangaben: Name, E-Mail-Adresse, Handynummer, Verein, Funktion im Verein',
          'freiwillige Angaben: zweite Handynummer, Festnetznummer, Adresse, Profilbild, Kurzbeschreibung',
          'vom Präsidium vergebene Angaben: Ämter im Präsidium oder in der Vereinigung, Zugehörigkeit zum Präsidenten- oder Zugmarschall-Verteiler',
          'Beitrittsdatum und Zeitpunkt der Zustimmung zu Impressum und Datenschutzerklärung',
        ],
      },
      {
        heading: 'Wer Ihre Angaben sieht',
        paragraphs: [
          'Ihr Profil mit Name, Verein, Funktion und Ihren Kontaktdaten (E-Mail-Adresse, Telefonnummern und – falls angegeben – Adresse) ist für alle angemeldeten Mitglieder aller Vereine im Narrenkreis sichtbar. Das Verzeichnis soll die Abstimmung zwischen den Vereinen erleichtern. Freiwillige Angaben können Sie im Profil jederzeit ändern oder löschen.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO und Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Zusammenarbeit der Vereine). Sie können der Sichtbarkeit Ihrer freiwilligen Angaben jederzeit widersprechen (Abschnitt 14).',
        ],
      },
    ],
  },
  {
    title: '6. Beiträge, Termine und Dateien',
    blocks: [
      {
        paragraphs: [
          'Wenn Sie Beiträge, Kommentare, Umfragen, Termine, Ausflüge, Protokolle oder Dateien einstellen oder sich zu Ausflügen und TÜV-Terminen anmelden, speichern wir diese Inhalte zusammen mit Ihrem Namen und dem Zeitpunkt. Sie sind für die angemeldeten Mitglieder sichtbar; einzelne Bereiche (z. B. Präsidium) sehen nur die jeweils berechtigten Personen.',
          'Vereinigung Baden-Pfalz: Die News sind für alle angemeldeten Mitglieder sichtbar. Das Register der Änderungsmitteilungen sehen nur das Präsidium und die Vertretung der Vereinigung.',
          'Amtswechsel: Mit dem Änderungsformular werden Verein, Amt, Name des neuen und ggf. des bisherigen Amtsinhabers, die angegebenen Kontaktdaten und Hinweise sowie Ihr Name und Ihre E-Mail-Adresse per E-Mail an die hinterlegten Empfänger bei der Vereinigung Badisch-Pfälzischer Karnevalvereine gesendet. Bitte geben Sie Daten anderer Personen nur an, wenn diese davon wissen.',
          'TÜV-Termine: Hochgeladene Brauchtumsgutachten und Verlängerungen können nur das Präsidium, die hochladende Person und die Mitglieder des gebuchten Vereins öffnen.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
        ],
      },
    ],
  },
  {
    title: '7. Nachrichten',
    blocks: [
      {
        paragraphs: [
          'Nachrichten, die Sie über die App versenden, speichern wir mit Absender, Empfängern, Betreff, Inhalt und Zeitpunkt. Lesen können sie nur der Absender und die Empfänger – auch das Präsidium hat keinen Zugriff auf Nachrichten, die nicht an es gerichtet sind.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.',
        ],
      },
    ],
  },
  {
    title: '8. Push-Nachrichten',
    blocks: [
      {
        paragraphs: [
          'Push-Nachrichten erhalten Sie nur, wenn Sie diese im Profil einschalten und im Browser erlauben. Sie können sie dort jederzeit wieder ausschalten; beim Abmelden werden sie ebenfalls abgeschaltet.',
          'Für den Versand nutzen wir einen Dienst bei Cloudflare, Inc. (101 Townsend Street, San Francisco, CA 94107, USA), der in unserem Auftrag arbeitet. Gespeichert werden die Push-Adresse und die Schlüssel Ihres Geräts, Ihre Konto- und Profilkennung und Ihre E-Mail-Adresse. Beim Aufruf verarbeitet Cloudflare außerdem Ihre IP-Adresse. Die Nachricht selbst nennt nur die Art (Termin, Forumsbeitrag oder Nachricht), keine Inhalte.',
          'Zugestellt wird über den Push-Dienst Ihres Browsers oder Geräts (z. B. Google oder Apple). Dabei können Daten in die USA übermittelt werden; Cloudflare ist nach eigenen Angaben nach dem EU-US Data Privacy Framework zertifiziert.',
          'Rechtsgrundlage ist Ihre Einwilligung (Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG). Die Daten werden gelöscht, wenn Sie Push ausschalten oder die Push-Adresse ungültig geworden ist.',
        ],
      },
    ],
  },
  {
    title: '9. Datensicherung',
    blocks: [
      {
        paragraphs: [
          'Das Präsidium kann eine Datensicherung der Inhalte der App herunterladen (ohne private Nachrichten), um Daten nach einem Fehler oder einem versehentlichen Löschen wiederherstellen zu können. Die Sicherungsdateien werden sicher aufbewahrt, nicht weitergegeben und spätestens nach 12 Monaten gelöscht.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der Sicherheit und Verfügbarkeit der Daten) in Verbindung mit Art. 32 DSGVO.',
        ],
      },
    ],
  },
  {
    title: '10. Speicherung auf Ihrem Gerät',
    blocks: [
      {
        paragraphs: [
          'Damit die App schnell lädt, offline funktioniert und Sie angemeldet bleiben, speichert sie Daten im Speicher Ihres Browsers (Local Storage, IndexedDB und Service-Worker-Cache): Ihre Anmeldung, zwischengespeicherte Inhalte der App und Einstellungen wie den Dunkelmodus.',
          'Diese Speicherung ist für den von Ihnen gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG); eine Einwilligung ist dafür nicht nötig. Beim Abmelden löscht die App die zwischengespeicherten Vereinsdaten von Ihrem Gerät; Einstellungen wie der Dunkelmodus bleiben erhalten.',
        ],
      },
    ],
  },
  {
    title: '11. Karten und Links',
    blocks: [
      {
        heading: 'OpenStreetMap',
        paragraphs: [
          'Zur Anzeige von Treffpunkten auf einer Karte lädt die App Kartenkacheln von den Servern der OpenStreetMap Foundation (St John’s Innovation Centre, Cowley Road, Cambridge, CB4 0WS, Vereinigtes Königreich). Dabei wird Ihre IP-Adresse an diese Server übertragen. Das geschieht nur, wenn eine Karte angezeigt wird. Für das Vereinigte Königreich besteht ein Angemessenheitsbeschluss der EU-Kommission.',
          'Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an einer verständlichen Darstellung von Treffpunkten).',
        ],
      },
      {
        heading: 'Google Maps und andere Websites',
        paragraphs: [
          'Links wie „Route planen“ öffnen Google Maps oder andere Websites (z. B. Vereinsseiten) erst, wenn Sie darauf tippen. Erst dann werden Daten an den jeweiligen Anbieter übertragen; es gilt dessen Datenschutzerklärung.',
        ],
      },
    ],
  },
  {
    title: '12. Übermittlung in die USA',
    blocks: [
      {
        paragraphs: [
          'Google gehört zur Google LLC mit Sitz in den USA. Es kann daher nicht ausgeschlossen werden, dass Daten auf Servern in den USA verarbeitet werden.',
          'Für die USA besteht ein Angemessenheitsbeschluss der EU-Kommission vom 10. Juli 2023 (EU-US Data Privacy Framework). Google LLC ist nach diesem Rahmen zertifiziert. Zusätzlich hat Google in seinen Bedingungen zur Auftragsverarbeitung die Standardvertragsklauseln der EU-Kommission vereinbart.',
          'Trotz dieser Garantien ist es möglich, dass US-Behörden auf Daten zugreifen, ohne dass Ihnen dagegen dieselben Rechtsmittel zustehen wie in der EU.',
        ],
      },
    ],
  },
  {
    title: '13. Speicherdauer und Löschung',
    blocks: [
      {
        list: [
          'Ihr Profil und Ihr Anmeldekonto speichern wir, solange Ihr Konto besteht.',
          'Sie können Ihr Konto jederzeit selbst löschen (Profil → „Konto löschen“). Dabei werden Ihr Profil, Ihre Namens-Anmeldung und Ihr Anmeldekonto sofort gelöscht.',
          'Scheiden Sie aus Ihrem Verein oder dem Narrenkreis aus, löscht das Präsidium Ihr Profil.',
          'Beiträge, Kommentare und versendete Nachrichten bleiben nach dem Löschen des Kontos mit Ihrem Namen erhalten, damit Gespräche nachvollziehbar bleiben. Auf Wunsch löscht oder anonymisiert das Präsidium sie.',
          'Protokolle und Vereinsunterlagen bewahren wir auf, solange sie für die Arbeit des Narrenkreises benötigt werden oder gesetzliche Aufbewahrungsfristen bestehen.',
          'In Datensicherungen können gelöschte Daten noch bis zu 12 Monate enthalten sein (Abschnitt 9).',
        ],
      },
    ],
  },
  {
    title: '14. Ihre Rechte',
    blocks: [
      {
        paragraphs: ['Sie haben das Recht auf:'],
        list: [
          'Auskunft über Ihre gespeicherten Daten (Art. 15 DSGVO)',
          'Berichtigung unrichtiger Daten (Art. 16 DSGVO)',
          'Löschung (Art. 17 DSGVO) und Einschränkung der Verarbeitung (Art. 18 DSGVO)',
          'Datenübertragbarkeit (Art. 20 DSGVO)',
          'Widerspruch gegen Verarbeitungen, die auf Art. 6 Abs. 1 lit. f DSGVO beruhen (Art. 21 DSGVO), etwa gegen die Sichtbarkeit Ihrer freiwilligen Angaben im Mitgliederverzeichnis',
          'Widerruf einer erteilten Einwilligung mit Wirkung für die Zukunft (Art. 7 Abs. 3 DSGVO)',
        ],
      },
      {
        paragraphs: [
          'Wenden Sie sich dazu an die in Abschnitt 1 genannten Kontaktdaten.',
          'Sie haben außerdem das Recht, sich bei einer Datenschutz-Aufsichtsbehörde zu beschweren. Zuständig für uns ist der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg.',
        ],
      },
    ],
  },
  {
    title: '15. Pflicht zur Angabe von Daten',
    blocks: [
      {
        paragraphs: [
          'Die als Pflichtangaben gekennzeichneten Daten brauchen wir, um Ihnen den Mitgliederbereich bereitzustellen. Ohne sie ist eine Registrierung nicht möglich. Freiwillige Angaben können Sie weglassen.',
        ],
      },
    ],
  },
  {
    title: '16. Verschlüsselung',
    blocks: [
      {
        paragraphs: [
          'Die Verbindung zur App ist durch TLS verschlüsselt. Sie erkennen das an „https://“ in der Adresszeile und am Schloss-Symbol Ihres Browsers.',
        ],
      },
    ],
  },
];
