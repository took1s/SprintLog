import type { LegalTexts } from './index';

export const de: LegalTexts = {
  draft: 'Entwurf. Noch nicht juristisch geprüft, Angaben in eckigen Klammern fehlen.',
  missing: { name: 'Name eintragen', address: 'Anschrift eintragen', email: 'E-Mail eintragen', region: 'Region eintragen', logDays: 'Anzahl eintragen' },
  docs: {
    privacy: {
      title: 'Datenschutzerklärung',
      sections: [
        { title: 'Kurz gesagt', list: [
          'SprintLog speichert dein Training und die Körperdaten, die du einträgst, damit du sie auf jedem Gerät hast.',
          'Keine Werbung, kein Tracking, kein Verkauf von Daten.',
          'Der KI-Coach ist freiwillig. Erst wenn du zustimmst, gehen Trainings- und Gesundheitsdaten an Anthropic (USA).',
          'Dein Konto und alle Daten kannst du in den Einstellungen jederzeit selbst löschen.',
        ] },
        { title: 'Verantwortlich', text: ['{name}, {address}. E-Mail: {email}'] },
        { title: 'Welche Daten wir speichern', list: [
          'Konto: Benutzername, Passwort (nur als Hash, nicht lesbar), auf Wunsch eine E-Mail-Adresse, Codes zur Wiederherstellung (als Hash).',
          'Training: Einheiten, Sätze, Notizen, Pläne, Ziele, Routinen, Leistungstests, Spiele, eigene Übungen.',
          'Gesundheit, soweit du es einträgst: Körpergewicht, Eiweiß, Schlaf, Energie, Muskelkater, Stimmung, Schmerzen, Verletzungen, Ruhepuls, Herzfrequenzvariabilität, Schritte.',
          'Apple Health (nur iPhone-App und nur mit deiner Freigabe): Schlaf, Ruhepuls, Herzfrequenzvariabilität, Schritte und Trainings. Die App schreibt nichts in Apple Health und nutzt diese Daten nie für Werbung.',
          'Sportler-Profil und Gedächtnis des Coachs: Position, Geburtsjahr, Größe, Gewicht, Ziele, Verletzungen, Ausrüstung und was der Coach sich merken soll.',
          'Technik: Zeitpunkt, aufgerufene Funktion, Antwortzeit, App-Version und Nutzernummer jeder Anfrage. Beim Hoster fällt dabei auch deine IP-Adresse an. Gegen das Erraten von Passwörtern zählt der Server Anfragen pro IP-Adresse; dafür bleibt sie nur kurz im Arbeitsspeicher.',
        ] },
        { title: 'Wofür und auf welcher Grundlage', list: [
          'Konto und Training: um dir die App bereitzustellen (Art. 6 Abs. 1 b DSGVO).',
          'Gesundheitsdaten: nur mit deiner ausdrücklichen Einwilligung (Art. 9 Abs. 2 a DSGVO).',
          'KI-Coach: nur mit deiner gesonderten ausdrücklichen Einwilligung (Art. 9 Abs. 2 a und Art. 49 Abs. 1 a DSGVO).',
          'Protokolle und Fehlerberichte: um die App sicher und stabil zu halten (Art. 6 Abs. 1 f DSGVO).',
        ] },
        { title: 'KI-Coach (Anthropic)', text: [
          'Fragst du den Coach, lässt du einen Plan oder eine Analyse erstellen oder einen Plan übersetzen, schickt unser Server an Anthropic (Claude): deine Frage, die letzten Nachrichten im Chat, eine Zusammenfassung deines Trainings, dein Sportler-Profil, das Gedächtnis des Coachs und die Trainings- und Gesundheitswerte, die für die Antwort nötig sind. Benutzername, E-Mail und Passwort schicken wir nicht mit. Schreibe nichts in den Chat, was dort nicht hingehört.',
          'Laut Anthropic werden diese Daten in der Regel innerhalb von 30 Tagen gelöscht und nicht zum Training der Modelle benutzt. Anthropic kann sie in den USA verarbeiten; Grundlage sind Standardvertragsklauseln der EU.',
          'Ohne Zustimmung funktioniert alles andere in der App ganz normal. Widerrufen kannst du in den Einstellungen unter „Konto“, Abschnitt „Datenschutz“.',
        ] },
        { title: 'Wer die Daten für uns verarbeitet', list: [
          'Render (Server der App), Region: {region}.',
          'Supabase (Datenbank), Region: {region}.',
          'GitHub (verschlüsselte Sicherungskopie der Datenbank).',
          'Sentry (Fehlerberichte, Speicherort EU): technischer Fehler, App-Version und Nutzernummer, keine Trainingsdaten.',
          'Brevo (Versand von E-Mails): nur wenn du eine E-Mail-Adresse hinterlegst.',
          'Google (Gmail, unser Postfach): nur wenn du uns schreibst, zum Beispiel über „Problem melden“. Die Mail enthält App-Version, Sprache, Aussehen, Bildschirmgröße und Browser; du siehst alles vor dem Senden und kannst es löschen.',
          'Anthropic (KI-Coach): nur mit deiner Einwilligung.',
        ], text: ['Einige dieser Anbieter sitzen in den USA oder haben dort Mutterfirmen. Die Übermittlung stützt sich auf Standardvertragsklauseln oder das EU-US Data Privacy Framework.'] },
        { title: 'Wie lange', list: [
          'Deine Daten bleiben gespeichert, bis du sie oder dein Konto löschst.',
          'Verschlüsselte Sicherungskopien werden nach 30 Tagen gelöscht. So lange können gelöschte Daten dort noch enthalten sein.',
          'Protokolle des Hosters: {logDays} Tage.',
        ] },
        { title: 'Auf deinem Gerät', text: [
          'Damit die App ohne Netz läuft, speichert sie dein Training, Einstellungen und den Chat mit dem Coach auf deinem Gerät. Beim Abmelden werden Training und Chat gelöscht; noch nicht gesendete Trainings bleiben erhalten, bis du dich wieder anmeldest. Es gibt nur technisch notwendige Cookies für die Anmeldung.',
        ] },
        { title: 'Deine Rechte', list: [
          'Auskunft und Mitnahme: Export als CSV oder JSON in den Einstellungen, alles Weitere per E-Mail.',
          'Berichtigung und Löschung: direkt in der App.',
          'Einwilligung widerrufen: jederzeit, mit Wirkung für die Zukunft. Beim KI-Coach per Schalter. Das Speichern von Gesundheitsdaten endet, wenn du dein Konto löschst.',
          'Einschränkung und Widerspruch: per E-Mail an {email}.',
          'Beschwerde bei einer Datenschutz-Aufsichtsbehörde.',
        ] },
        { title: 'Alter', text: ['SprintLog ist für Personen ab 16 Jahren.'] },
      ],
    },
    imprint: {
      title: 'Impressum',
      sections: [
        { title: 'Angaben gemäß § 5 DDG', text: ['{name}', '{address}'] },
        { title: 'Kontakt', text: ['E-Mail: {email}'] },
        { title: 'Keine medizinische Beratung', text: ['SprintLog ist kein Medizinprodukt. Hinweise der App und des KI-Coachs ersetzen keinen Arzt und keine Physiotherapie. Bei Schmerzen oder Beschwerden lass dich untersuchen.'] },
      ],
    },
    delete: {
      title: 'Konto löschen',
      sections: [
        { title: 'In der App', list: ['Einstellungen öffnen.', '„Konto“ antippen.', 'Ganz unten „Konto & alle Daten löschen“ antippen.', 'Mit dem Passwort bestätigen.'] },
        { title: 'Ohne App', text: ['Melde dich im Browser auf dieser Website an und gehe genauso vor. Kommst du nicht mehr ins Konto, schreibe an {email} und nenne deinen Benutzernamen.'] },
        { title: 'Was gelöscht wird', text: ['Konto, Trainings, Gesundheitsdaten, Pläne, Profil, Gedächtnis des Coachs und Einwilligungen: sofort und endgültig. In verschlüsselten Sicherungskopien verschwinden sie nach spätestens 30 Tagen.'] },
      ],
    },
  },
};
