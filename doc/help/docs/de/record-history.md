# Verlauf der Datensätze

Der Verlauf eines Datensatzes listet die Änderungen daran auf: wer was wann geändert hat. Er beantwortet alltägliche Fragen wie „Wer hat diesen Betrag erhöht?“ oder „Wann wurde die Verknüpfung mit diesem Vertrag entfernt?“, ohne Umweg über das Audit-Protokoll.

## Wo Sie ihn finden

- **Tab Verlauf**, der letzte Tab des Datensatzes: Budgetzeilen (siehe [Budgetzeilen](budget-lines.md#verlauf)), Verträge, Unternehmen, Abteilungen, Lieferanten, Standorte, Verbindungen, Schnittstellen, Anwendungen, Assets, Technologien, Vorfälle, Projekte, Anfragen, Aufgaben und Mitwirkende.
- **Schaltfläche Verlauf** in der Kopfzeile, die den Verlauf in einem Seitenbereich öffnet: [Dienstprogramme](utilities.md), Konten, Kostenstellen, Arbeitstagekalender, Geschäftsprozesse, Analysedimensionen und ihre Werte sowie Kontakte.
- **Tab Verlauf** eines Dokuments der Wissensdatenbank, unter der Liste seiner Versionen.
- **Tab Verlauf** im Fenster einer Person, nach **Identität** und **Datenzugriff** (**Administration > Benutzer**), und **Schaltfläche Verlauf** in der Karte einer Rolle (**Administration > Rollen**).

Ein Vorfall behält außerdem seinen Tab **Journal**. Das Journal erzählt, was während des Vorfalls geschah. Der Verlauf listet die Änderungen am Datensatz.

Der Aktivitäts-Stream eines Projekts, einer Anfrage oder einer Aufgabe zeigt nur Kommentare und Entscheidungen. Die Änderungen am Datensatz stehen in seinem Verlauf. Bei einer Aufgabe zeigt ein Kommentar, der zusammen mit einer Statusänderung geschrieben wurde, diese Änderung.

## Wer ihn sehen kann

- Wer den Datensatz öffnen kann, kann auch seinen Verlauf lesen. Es ist keine zusätzliche Berechtigung nötig.
- Ist der Datenzugriff einer Person auf bestimmte Unternehmen oder Kostenstellen begrenzt, sieht sie nur den Verlauf der Datensätze innerhalb ihres Zugriffs. Siehe [Datenzugriff](data-access.md).
- Ein eingeschränkter Vorfall bleibt für Personen verborgen, die ihn nicht sehen dürfen, ebenso der Verlauf seiner Aufgaben.
- Der Verlauf einer Person und einer Rolle ist die Ausnahme: Nur wer Benutzer verwaltet und Zugriff auf alle Daten hat, kann ihn lesen. Er erscheint für jede Person, die Sie öffnen, auch für Ihr eigenes Konto und für eine Person mit mehr Rechten als Sie.
- Ist eine Person oder eine Rolle gelöscht, öffnet sich ihr Verlauf nicht mehr über diese Bildschirme. Der Eintrag der Löschung bleibt im [Audit-Protokoll](audit-log.md).

## Was ein Eintrag zeigt

Der Verlauf listet einen Eintrag pro Änderung, den neuesten oben. Jeder Eintrag zeigt:

- Datum und Uhrzeit der Änderung;
- ihren Urheber: eine Person, **System** für Änderungen, die Kadratis selbst vornimmt, **Import** für Änderungen, die aus einer Datei geladen wurden, oder **Kad für** eine Person, wenn der Assistent die Änderung in ihrem Auftrag vorgenommen hat;
- für den Datensatz selbst das Ereignis: **Erstellt**, **Aktualisiert** oder **Gelöscht**; für seine Teile der Titel oder das Ereignis des Teils;
- jedes geänderte Feld mit seinem Wert vorher und nachher (`vorher → nachher`).

Eine Betragsänderung nennt das Jahr, die Spalte, die Jahressumme vorher und nachher sowie die geänderten Monate. Die Felder eines Eintrags folgen der alphabetischen Reihenfolge ihrer Namen, wie im [Audit-Protokoll](audit-log.md).

Eine Änderung durch Kad hinterlässt dieselben Einträge wie dieselbe Änderung auf dem Bildschirm, markiert mit **Kad für** die Person, die sie genehmigt hat. Wenn Sie Kad bitten, eine Änderung rückgängig zu machen, hinterlässt das Rückgängigmachen seine Einträge auf dieselbe Weise.

Lange Verläufe werden seitenweise geladen: Klicken Sie unten in der Liste auf **Mehr laden**, um ältere Änderungen zu sehen.

## Änderungen an den Bestandteilen eines Datensatzes

Der Verlauf listet auch die Änderungen an den Bestandteilen eines Datensatzes auf. Bei einer Budgetzeile zum Beispiel:

- Beträge, nach Jahr und Budgetspalte;
- Analysedimensionen;
- Zuordnungen;
- Links und Anhänge;
- Kontakte;
- verknüpfte Anwendungen, Technologien und Assets;
- Aufgaben.

Nach dem Löschen einer Analysedimension oder eines Werts zeigt der Verlauf der Budgetzeile weiterhin den letzten Namen an, sofern er im Audit-Protokoll steht.

Bei einer Budgetspalte, die mit **Menge und Preis** aufgebaut ist, sagt der Eintrag einer Eingabe auch, was sich in der Berechnung geändert hat, direkt über der Änderung der Beträge:

- jede geänderte Eigenschaft einer bepreisten Zeile: Kalender, Menge, Einheit, Stückpreis, Preis pro, Häufigkeit, Tage pro Monat oder Zeitraum. Die Zeile wird mit ihrer Beschreibung genannt, oder mit ihrer Nummer, wenn sie keine hat. Zum Beispiel: „Bepreiste Zeile Berater, Kalender: Frankreich → Deutschland“;
- die Arbeitstage eines Kalenders, nach Kalender und Jahr, wenn Sie die Zeilen nach einer Änderung des Kalenders wieder verwenden. Zum Beispiel: „Arbeitstage von Frankreich 2027: 218 → 217“;
- die Kalender, die eine Spaltenkopie nicht behalten konnte, mit den Worten der Vorschau der Kopie.

Eine wiederhergestellte Spalte listet sie auf dieselbe Weise. Ältere Einträge zeigen sie ebenfalls.

Bei den anderen Datensätzen listet der Verlauf ebenso ihre Verknüpfungen und Bestandteile: Budgetzeilen, Anwendungen, Assets, Verträge, Teammitglieder, Kontakte, Abhängigkeiten, Weblinks, eingebettete Dokumente, Anhänge, Aufgaben, Bereitstellungen und Bewertungen nach Kriterien.

Eine Verknüpfung zwischen einem Projekt oder einer Anfrage und einer Anwendung, einem Asset oder einer Budgetzeile oder zwischen einer Anwendung und einer Budgetzeile erscheint im Verlauf beider Datensätze, unabhängig davon, bei welchem der beiden sie hinzugefügt oder entfernt wurde. Ändern Sie mehrere Verknüpfungen auf einmal, erhält jeder verknüpfte Datensatz einen eigenen Eintrag.

Eine Aufgabe, die von einem Projekt, einem Vertrag, einer Budgetzeile oder einem Vorfall zu einem anderen verschoben wurde, erscheint im Verlauf beider Datensätze: beim ersten als entfernt, mit ihrer neuen Zuordnung, beim zweiten als hinzugefügt, mit ihrer bisherigen Zuordnung. Wenn einer der beiden ein eingeschränkter Vorfall ist, den Sie nicht sehen dürfen, zeigt der Verlauf des anderen nichts von der Verschiebung.

Eine Änderung an einem [Schnittstellenjob](interfaces.md#jobs) erscheint im Verlauf jeder Schnittstelle, die ihn verwendet. Wird eine Nachricht mit einem Job verknüpft oder die Verknüpfung aufgehoben, erscheint dies im Verlauf ihrer Schnittstelle.

## Datensätze, die Sie nicht lesen können

Ein Eintrag kann einen anderen Datensatz nennen, zum Beispiel einen mit der Zeile verknüpften Vertrag. Wenn Sie diesen Datensatz nicht öffnen können, nennt der Eintrag nur seine Art, zum Beispiel „ein Vertrag“. Ein inzwischen gelöschter Datensatz erscheint als „ein gelöschter Vertrag“.

Bei einem Vertrag, einem Projekt oder einer Anfrage sieht eine Person mit begrenztem Datenzugriff die Budgetzeilen außerhalb ihres Zugriffs nur als Anzahl, ohne Namen: „und 2 Zeilen außerhalb Ihres Zugriffs“.

## Werte, die der Verlauf nicht zeigt

- Eine Änderung der E-Mail, des Telefons, der Mobilnummer oder der Notizen eines Kontakts lautet **E-Mail geändert**, **Telefon geändert**, **Mobil geändert** oder **Notizen geändert**. Der Wert bleibt außerhalb des Verlaufs.
- Der Verlauf einer Person zeigt ihren Namen, ihre E-Mail, ihre Position, ihre Telefonnummern, ihr Unternehmen, ihre Abteilung, ihren Status, ihren Kontotyp, ihre Rollen (die Hauptrolle eingeschlossen) und ihren Datenzugriff. Ihr Passwort, ihre Zwei-Faktor-Authentifizierung, ihre Single-Sign-On-Kennung und ihre Anmeldungen bleiben außerhalb; die Anmeldungen stehen im [Audit-Protokoll](audit-log.md).
- Der Verlauf einer Rolle zeigt ihren Namen, ihre Beschreibung, jedes Recht mit seiner Stufe vorher und nachher und die Rolle, von der sie kopiert wurde.
- Bei langen Inhalten sagt der Eintrag nur, dass sie sich geändert haben: **Inhalt geändert** für den Text eines Dokuments der Wissensdatenbank, **Arbeitstage geändert** für die Tage eines Arbeitstagekalenders, **Beschreibung geändert**, **Zweck geändert** oder **Aktuelle Situation geändert** für die langen Texte der anderen Datensätze.

## Einstellungsseiten { #settings-pages }

Die meisten Einstellungsseiten haben eine Schaltfläche **Verlauf**, die letzte in ihrer Kopfzeile. Sie öffnet denselben Seitenbereich, mit den Änderungen an den Einstellungen dieser Seite allein: wer welchen Wert geändert hat, und wann.

- Wer die Seite öffnen kann, kann ihren Verlauf lesen, auch eine Person mit reinem Lesezugriff.
- Jeder Eintrag zeigt die geänderten Werte vorher und nachher, in den Worten des [Audit-Protokolls](audit-log.md). Ein ersetztes Geheimnis, etwa ein API-Schlüssel, erscheint als ersetzt. Sein Wert erscheint nie.
- Benutzer, Rollen und Datenzugriff führen den Verlauf jeder Person und jeder Rolle (siehe oben). Eine Seite, die einen Vorgang ausführt, etwa das Kopieren eines Budgets, hat keine Schaltfläche Verlauf: Die Datensätze, die sie ändert, behalten ihre eigenen Einträge.

## Den Assistenten fragen

[Kad](ai-assistant.md#tool-calls) liest den Verlauf eines Datensatzes mit denselben Rechten wie seine Seite. Fragen Sie zum Beispiel: „Wer hat die Beträge von BL-12 geändert?“ oder „Was hat sich an TEC-3 in diesem Jahr geändert?“ Kad antwortet nur aus dem Tab Verlauf: Für einen Datensatz ohne diesen Tab sagt es, dass Kadratis keinen Verlauf dafür führt.

## Das vollständige Audit-Protokoll

Der Verlauf beschränkt sich auf das, was ein Leser braucht. Die vollständige technische Aufzeichnung jeder Änderung im gesamten Arbeitsbereich bleibt unter **Administration > Audit-Protokoll**. Siehe [Audit-Protokoll](audit-log.md).
