---
title: "Excel verlassen, ohne alles neu zu erfassen: Ihre Dateien in 15 Minuten in Kadratis"
description: "Anwendungsbestand, Budget und Verträge der IT liegen in Excel-Arbeitsmappen. Kad, der KI-Agent von Kadratis, liest diese Dateien unverändert, ordnet mögliche Dubletten zu und zeigt Ihnen alles, bevor er schreibt. Die Anleitung Schritt für Schritt."
date: 2026-12-07
topic: guides
features: [ai, it-landscape, budget]
author: Friedrich
authorRole: Gründer, CIO
draft: false
translationKey: moving-off-excel-without-retyping
---

Anwendungsbestand, Budget, Verträge: In den meisten IT-Abteilungen liegen diese Daten in Excel-Arbeitsmappen, oft seit Jahren. Das ist der erste Einwand, wenn es darum geht, ein Werkzeug für IT-Governance auszuprobieren: „Alles ist in Excel, wir werden nicht alles neu erfassen“.

Mit Kadratis gibt es nichts neu zu erfassen und nichts umzuformatieren:

- Kad, der KI-Agent von Kadratis, liest Ihre Datei so, wie sie ist, mit Ihren Spaltennamen.
- Er importiert sie oder gibt Ihnen eine saubere Arbeitsmappe im Format von Kadratis zurück.
- Dubletten und falsch geschriebene Namen werden den vorhandenen Datensätzen zugeordnet, wenn Sie bereits begonnen haben, Daten zu erfassen.
- Die ganze Datei wird geprüft, bevor auch nur ein Wert geschrieben wird.
- Excel kann ein Arbeitswerkzeug bleiben: exportieren, überarbeiten, wieder importieren.

Diese Anleitung folgt diesen Schritten der Reihe nach, mit einer empfohlenen Ladereihenfolge für den Einstieg.

## Kad liest Ihre Datei

![In Kad ein Anwendungsbestand mit eigenen Spaltenüberschriften, angehängt an die Frage „Import these applications.“, die Antwort von Kad und seine Vorschau: jede Spalte des Imports mit der Dateispalte, die sie liest, ihrer Sicherheit und der Zahl der gelesenen Werte.](/screenshots/blog/kad-import-inventory-2026-12-06.png)

Ein Import beginnt gewöhnlich mit undankbarer Arbeit: die Vorlage des Werkzeugs herunterladen, seine Spalten umbenennen, das Datumsformat ändern, die Werte der Auswahllisten übersetzen. Kad erledigt diese Arbeit für Sie.

**Hängen Sie die Arbeitsmappe an die Konversation an.** Über die Büroklammer, per Drag-and-drop oder durch Einfügen, und bitten Sie dann: „Importiere diese Anwendungen“. Kad liest Excel-Arbeitsmappen (.xlsx) und CSV-Dateien.

**Auslegung der Spalten.** Kad ordnet „Nom appli“, „Éditeur“, „Resp. métier“ oder „Mise en prod“, die französischen Überschriften unserer Demodatei, den Spalten des Imports zu, unabhängig von ihrem Namen, ihrer Reihenfolge und ihrer Sprache. Seine Vorschau zeigt für jede Spalte des Imports die Dateispalte, die sie liest, die **Sicherheit** von Kad und die Zahl der gelesenen Werte. Sie listet auch die nicht verwendeten Spalten auf, die Werte, die er nicht lesen konnte, und seine **Annahmen**.

**Die Werte werden umgewandelt.** Ein Datum, geschrieben als 01/03/2027, ein Betrag, geschrieben als 12 280,50, ein Ja oder ein Nein, ein Status auf Französisch oder Englisch, ein Land, geschrieben mit seinem Namen: Jede Zelle wird so gelesen, wie der Import sie erwartet.

**Das KI-Modell erhält nicht die ganze Datei.** Es sieht die Überschriften, den Typ jeder Spalte, die ersten zehn Zeilen und die Werte, die sich wiederholen. Das Lesen aller Zeilen und ihre Prüfung übernimmt danach die Anwendung, nicht das Modell.

Siehe [Eine Tabelle importieren](https://doc.kadratis.com/de/ai-assistant/#eine-tabelle-importieren) auf der Seite von Kad im Handbuch.

## Sofort importieren oder die umgewandelte Datei abholen

Die Vorschau von Kad hat zwei Ausgänge.

**Genehmigen** startet den Import mit Ihren eigenen Rechten: Kad schreibt nichts, was Sie nicht selbst schreiben könnten. Die Vorschau zeigt danach, was angelegt und aktualisiert wurde, und der Tab **Verlauf** jedes Datensatzes weist eine Änderung aus, die Kad für Sie vorgenommen hat.

**Datei herunterladen (.xlsx)** liefert Ihre Datei umgewandelt im Format von Kadratis: die Spalten des Imports, Ihre Werte so, wie der Import sie liest, eine Zeile je Zeile Ihrer Datei. Das ist nützlich, wenn die Datei noch ergänzt oder von jemand anderem geprüft werden muss: Man vervollständigt sie in Excel und importiert sie dann mit der Schaltfläche **Importieren** der Liste.

**Achtzehn Listen werden so importiert**: Anwendungen, Assets, Projekte, Anfragen, Aufgaben, Vorfälle, Budgetzeilen, Verträge, Lieferanten, Kontakte, Gesellschaften, Abteilungen, Kostenstellen, Konten, Werte von Analysedimensionen, Geschäftsprozesse, Arbeitstagekalender und Verknüpfungen von Technologien.

**Der manuelle Importweg bleibt bestehen.** Jede Liste hat ihre Schaltfläche **Importieren**, mit **Vorlage herunterladen**. Die wichtigsten bieten auch **Beispiel herunterladen**: eine mit Beispielen gefüllte Arbeitsmappe, mit einem Hinweisblatt, das sagt, was jede Spalte annimmt.

## Die Erkennung von Dubletten

![Die Fortsetzung der Konversation, „Dell is Dell Technologies and Generix is Generix Group. Link them.“, und die neue Vorschau: die beiden zugeordneten Lieferanten mit Rückgängig, zwei Anwendungen, die bestehenden Anwendungen ähneln, mit ihren drei Wahlmöglichkeiten, und die Schaltflächen Genehmigen, Ablehnen und Datei herunterladen (.xlsx).](/screenshots/blog/kad-import-lookalikes-2026-12-06.png)

Eine von Hand gepflegte Datei schreibt hier „Dell“ und dort „Dell Technologies“, vergisst einen Akzent, benennt eine Kostenart auf Englisch. So importiert, legt sie Lieferanten und Anwendungen doppelt an.

**Die Namen werden den vorhandenen Datensätzen zugeordnet.** Ein Name mit anderer Groß- und Kleinschreibung oder anderen Akzenten findet seinen Datensatz: „Fromagerie Leger“ für „Fromagerie Léger“. Für einen anders geschriebenen Namen, etwa „Dell“ für „Dell Technologies“, schlägt Kad den vorhandenen Datensatz vor, von sich aus oder wenn Sie es ihm sagen, und die Vorschau kennzeichnet diese Zuordnung mit **Von Kad vorgeschlagen**.

**Jede Zuordnung lässt sich rückgängig machen.** Die Prüfung listet sie unter **N Werte zugeordnet** auf, mit **Rückgängig** bei jeder. Rückgängig gemacht, wird der Name als neuer Wert gelesen.

**Ein vorhandener Datensatz wird nicht zweimal angelegt.** Eine Anwendung oder eine Budgetzeile der Datei, die einem vorhandenen Datensatz ähnelt, wird standardmäßig ausgelassen. Die Vorschau listet sie unter **Ähnelt einer bestehenden Anwendung** auf, und Sie entscheiden für jede einzeln oder für alle: ausgelassen lassen, **Trotzdem anlegen** oder **APP-12 aktualisieren**. Eine zweimal importierte Datei legt nichts an: Die Vorschau zeigt „Nichts zu importieren.“

Siehe [Namen von Datensätzen](https://doc.kadratis.com/de/csv-files/#names-of-records) im Handbuch.

## Alles wird geprüft, bevor geschrieben wird

Die Sorge bei einem Import ist das halb erledigte Laden: zweihundert Zeilen angelegt, ein Fehler in Zeile 201, und ein Datenbestand, der bereinigt werden muss.

**Die Prüfung liest die ganze Datei.** Sie ist dieselbe mit Kad (**Prüfung des Imports**) und mit der Schaltfläche **Importieren** der Liste (**Vorabprüfung**). Sie zählt die anzulegenden, zu aktualisierenden und unveränderten Zeilen sowie die Werte, die geleert werden.

**Jeder Fehler nennt seine Zeile und seine Spalte.** Die Nummer ist die der Zeile in Ihrer Datei. Mit Kad sagen Sie ihm, wofür ein Wert steht, oder Sie korrigieren die Datei und hängen sie erneut an: Er bereitet eine neue Vorschau vor.

**Alles oder nichts.** Eine Datei mit einem einzigen Fehler lädt nichts, und nichts wird vor Ihrer Genehmigung geschrieben.

**Eine mehrdeutige Lesart wird gemeldet.** `01/03/2027` ist auf Französisch der 1. März und auf Englisch der 3. Januar. Wenn ein Datum oder ein Betrag auf zwei Arten gelesen werden kann, gibt die Prüfung an, wie sie die Datei gelesen hat, mit einer Schaltfläche, um die Lesart zu ändern.

Siehe [CSV- und Excel-Dateien](https://doc.kadratis.com/de/csv-files/) im Handbuch.

## Das Budget in einer einzigen Arbeitsmappe

![Die Prüfung einer Budgetarbeitsmappe über die Schaltfläche Importieren der Liste, Fehlende Lieferanten anlegen angehakt: sechs anzulegende Zeilen, eine Warnung zu einem Konto, das eine Erfassung nach Menge und Preis erwartet, und zwei zugeordnete Werte, „Logiciel“ für Software und „Matériel“ für Hardware.](/screenshots/blog/budget-file-check-2026-12-06.png)

Das Budget ist die am intensivsten bearbeitete Datei der IT-Abteilung: eine Zeile je Ausgabe, eine Spalte je Jahr oder je Monat.

**Eine einzige Datei für OPEX und CAPEX.** Die Spalte `nature` gibt die Art jeder Zeile an. Die Beträge werden als Jahressummen oder Monat für Monat angegeben, für die fünf Budgetspalten: Budget, Revision, Prognose, Ist-Werte und erwarteter Endwert (standardmäßig; die Spalten sind konfigurierbar).

**Fehlende Lieferanten werden beim Laden angelegt**, wenn Sie **Fehlende Lieferanten anlegen** anhaken, nur einmal für zwei Schreibweisen desselben Namens. Neue Werte der Analysedimensionen werden ebenfalls angelegt, und ein in einer anderen Sprache geschriebener Wert wird zugeordnet: `Hardware` für `Matériel`.

**Ungewöhnliche Werte werden gemeldet.** Ein Betrag, der zehnmal höher oder niedriger ist als der vergleichbarer Zeilen, ein Startdatum nach den Jahren der Beträge, eine Währung, die nicht die der zahlenden Gesellschaft ist, ein Betrag auf einem Konto, das eine Erfassung nach Menge und Preis erwartet. Das sind Warnungen: Das Laden bleibt möglich.

**Was die Datei nicht anlegt.** Gesellschaften, Konten, Kostenstellen und Benutzer müssen vor dem Laden existieren. Ein unbekannter Wert ist ein Zeilenfehler, der sagt, wo er anzulegen ist.

Siehe [Ein Budget aus einer Tabellenkalkulation laden](https://doc.kadratis.com/de/budget-file/) im Handbuch. Sobald die Zeilen geladen sind, übernimmt die Serie [Das IT-Budget aufbauen](/de/blog/opex-erwarteter-endwert).

## Excel bleibt ein Arbeitswerkzeug

Importieren ist keine Einbahnstraße. Viele Budgetrunden finden in einer Tabellenkalkulation statt, und es gibt keinen Grund, das zu ändern.

**Exportieren, überarbeiten, wieder importieren.** Jede Liste lässt sich als CSV oder Excel exportieren. Beim Rückweg vergleicht Kadratis jede Zelle der Datei mit dem, was es enthält, und schreibt nur, was sich geändert hat. Eine exportierte und unverändert wieder importierte Datei ändert nichts.

**Eine Regel für alle Zellen.** Eine leere Zelle behält den gespeicherten Wert. Ein einzelnes `-` leert ihn. Eine Spalte, die in der Datei fehlt, wird nie geschrieben: Eine Datei kann nur die Referenz der Datensätze und die zu ändernden Spalten enthalten.

**Zwischenzeitliche Änderungen werden gemeldet.** Hat jemand eine Budgetzeile nach Ihrem Export geändert, listet die Prüfung sie unter **Seit dem Export geändert** auf, mit Autor und Datum.

**Jeder in seinem Bereich.** Eine Person, deren Zugriff auf eine Gesellschaft oder eine Kostenstelle begrenzt ist, exportiert die Zeilen, die sie sieht, und ändert nur die ihres Bereichs. Eine Tochtergesellschaft bearbeitet ihre Datei, ohne das Budget der Gruppe zu sehen.

Siehe [Leere Zellen und `-`](https://doc.kadratis.com/de/csv-files/#empty-cells-and-clearing) im Handbuch.

## Fünfzehn Minuten, in welcher Reihenfolge

Eine Budgetzeile verweist in der Regel auf eine Gesellschaft, ein Konto und einen Lieferanten. Es ist daher effizienter, in einer bestimmten Reihenfolge zu laden.

**Für ein kleines Team vier Schritte:**

1. **Der Kontenplan.** Aktivieren Sie eine Vorlage für einen Standardkontenplan (sie sind beim Anlegen Ihres Arbeitsbereichs vorgeladen), oder importieren Sie Ihren eigenen Kontenplan.
2. **Die Gesellschaften.** Eine erste Gesellschaft wird automatisch mit Ihrem Arbeitsbereich angelegt.
3. **Die Budgetdatei**, mit angehaktem **Fehlende Lieferanten anlegen**.
4. **Der Anwendungsbestand**.

**Eine größere Organisation** fügt vor dem Budget die Benutzer, die Kostenstellen, die Lieferanten und die Werte der Analysedimensionen hinzu.

**Fünfzehn Minuten, wofür?** Für eine Datei: sie anhängen, die Vorschau prüfen, genehmigen. Bei unserem Demo-Anwendungsbestand mit zwölf Anwendungen liefert Kad seine Vorschau in weniger als zwanzig Sekunden; der Rest der Viertelstunde ist Ihre Prüfung. Den gesamten Datenbestand einer Gruppe zu übernehmen, braucht mehr Zeit, aber diese Zeit verbringen Sie mit Entscheidungen (welche Dublette behalten, welches Konto wählen), nicht mit erneuter Erfassung.

**Jeder Import hinterlässt eine Spur.** Das Audit-Protokoll verzeichnet den Dateinamen und die Zahl der Zeilen, und der **Verlauf** jedes Datensatzes sagt, von wem und wann er angelegt oder geändert wurde.

Siehe [Ein ganzes Budget laden](https://doc.kadratis.com/de/budget-file/#ein-ganzes-budget-laden) im Handbuch.

## Die Grenzen

- **Unterstützte Formate.** Arbeitsmappen im Format `.xlsx` und CSV-Dateien. Eine alte `.xls`-Datei oder eine OpenDocument-Tabelle `.ods` wird abgelehnt, mit einer Meldung, die sagt, wie sie neu zu speichern ist.
- **Ein einziges Blatt.** Kadratis liest nur das erste Blatt der Arbeitsmappe, und die Prüfung sagt, welches.
- **Größe.** 20.000 Zeilen je Datei und 5 MB für eine an Kad angehängte Datei.
- **Rechte.** Man braucht das Recht, in die Liste zu importieren, in der Regel die Stufe Administrator des Moduls. Ohne dieses Recht nennt Kad das fehlende Recht und bereitet keine Vorschau vor.
- **Ohne Kad.** Die Benutzer importieren über die gewohnte Oberfläche, Schaltfläche Importieren.
- **Ohne Import.** Standorte, Schnittstellen und Verbindungen werden am Bildschirm erfasst. Für einige Dutzend Einträge bleibt das der schnellste Weg, und Sie lernen dabei die Oberfläche von Kadratis kennen.
- **Menge und Preis.** Die Budgetdatei enthält die Summen und die Monate. Die Berechnungszeilen nach Menge und Preis werden im Tab **Budget** der Zeile erfasst.

## Zum Ausprobieren

Nehmen Sie eine Ihrer Arbeitsmappen, hängen Sie sie an Kad an und lesen Sie die Vorschau: Nichts wird vor Ihrer Genehmigung geschrieben. Eine kostenlose 14-tägige Testphase unserer gehosteten Version genügt, mit den Beispieldaten der fiktiven Gruppe Fromage & Co, um die Zuordnungen in Aktion zu sehen. Kadratis ist vollständig Open Source: Sie können es auch kostenlos auf Ihren eigenen Servern installieren.
