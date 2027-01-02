# Kad

Kad ist der integrierte Chat-Assistent von Kadratis. Er ist mit denselben Daten verbunden, mit denen Sie ohnehin arbeiten (Anwendungen, Assets, Technologien, Vorfälle, Projekte, Anfragen, Aufgaben, Verträge, Wissensdokumente und Stammdaten), sodass Sie Fragen in natürlicher Sprache stellen können, anstatt sich durch mehrere Bildschirme zu klicken, um eine Antwort zu finden.

Kad ersetzt nicht den Rest der Anwendung. Es ist ein schnellerer Weg, um Kontext zusammenzufassen, Datensätze zu finden, Text zu entwerfen oder Änderungen vorzubereiten. Sensible Vorgänge werden immer als Vorschauen angezeigt, die Sie genehmigen müssen, bevor etwas in Kadratis zurückgeschrieben wird.

!!! note "Kad vs. KI-Agenten"
    Kad ist der interaktive Assistent, den **Sie** steuern: Sie fragen, er antwortet, und Sie genehmigen eine Änderung nach der anderen. **KI-Agenten** sind etwas anderes: sie sind autonome Helfer, die Ihren Service-Desk überwachen und Ticket-Arbeit eigenständig vorschlagen oder erledigen, innerhalb der von Ihnen festgelegten Freigabegrenzen. Siehe [KI-Agenten: Übersicht](agents-overview.md).

## Wo Sie es finden

- Modul: **Kad** (obere Navigation)
- Route: `/ai`
- Berechtigung: `ai_chat:reader` erlaubt Ihnen, den Chat-Arbeitsbereich zu öffnen und Konversationen zu beginnen
- Feature-Flag: Die Chat-Oberfläche muss auf Ihrer Instanz aktiviert sein. Ist sie deaktiviert, zeigt der Arbeitsbereich einen Hinweis anstelle der Chat-Oberfläche.

Der Arbeitsbereich steht auch Administratoren mit `ai_chat:admin` zur Verfügung, die alles sehen und moderieren können, was normale Benutzer tun.

### Bevor das inklusive Modell akzeptiert ist { #included-model-acceptance }

Im gehosteten Dienst kann Kad mit dem inklusiven Kadratis-Modell arbeiten. Vorher akzeptiert ein Administrator den Anbieter und den Ort, an dem er die Daten verarbeitet. Neue Arbeitsbereiche in der Testphase beginnen in diesem Zustand, mit ausgeschaltetem Kad.

Bis dahin öffnet sich die Seite von Kad wie gewohnt mit ihren Vorschlägen. Ein Kästchen nimmt den Platz des Nachrichtenfelds ein: *Ich bin einverstanden, dass {Anbieter} ({Ort}) meine Fragen und die Daten, die sie betreffen, für die Antworten von Kad verarbeitet. Sie werden nicht zum Training seiner Modelle verwendet.*, gefolgt von *Anderes Modell oder Deaktivierung: Administration › Kad*.

- Ein Administrator der Kad-Einstellungen setzt das Häkchen. Damit wird Kad eingeschaltet und die Zustimmung gespeichert, mit Person und Zeitpunkt. Danach erscheint das Nachrichtenfeld.
- Alle anderen lesen *Kad wartet darauf, dass eine Administratorin oder ein Administrator es aktiviert.*

Administratoren können auch auf der Seite [Kad-Einstellungen](ai-settings.md#das-inklusive-kanap-modell-bestatigen) zustimmen. Organisationen mit einem eigenen Modell sehen dieses Kästchen nie.

!!! note "Chat ausgeschaltet"
    Wenn ein Administrator den Chat unter **Administration › Kad** ausschaltet, öffnet eine Person mit dem Chat-Recht weiterhin diese Seite, und der Eintrag Kad bleibt in der oberen Navigation. Die Seite zeigt *Kad ist für diesen Arbeitsbereich ausgeschaltet.* Ein Administrator des Assistenten sieht außerdem *Schalten Sie ihn unter Administration › Kad ein*, einen Link zu den Kad-Einstellungen. Alle anderen sehen *Bitten Sie einen Administrator, ihn einzuschalten.* Eine Person ohne das Chat-Recht sieht die Seite Zugriff verweigert. Solange das inklusive Modell auf seine Zustimmung wartet, zeigt die Seite stattdessen das Kästchen zur Zustimmung, auch bei ausgeschaltetem Chat: siehe [Bevor das inklusive Modell akzeptiert ist](#included-model-acceptance).

## Eine Konversation beginnen

Wenn Sie Kad zum ersten Mal öffnen, gelangen Sie auf einen Begrüßungsbildschirm mit:

- Einem kurzen Slogan („Kad ist bereit“) und einer Beschreibung dessen, was Sie fragen können
- Einem Abschnitt **Versuchen Sie** mit Beispiel-Prompts, die Sie zum Senden anklicken können
- Dem Eingabefeld am unteren Rand, bereit für Ihre erste Nachricht

Klicken Sie auf einen beliebigen Vorschlag, um ihn entweder direkt zu senden oder (bei Prompts, die einen `@`-Platzhalter enthalten) den Vorschlag in das Eingabefeld einzufügen, damit Sie ihn vervollständigen können.

Wurde beim ersten Öffnen des Arbeitsbereichs, während der Testphase, ein Pfad gewählt, beginnen die Vorschläge mit dessen zwei Fragen, soweit Sie sie lesen dürfen, dann folgen die üblichen, höchstens fünf:

| Pfad | Fragen |
|---|---|
| IT-Budget | *Wo liegen die größten Einsparpotenziale bei den IT-OPEX?*, *Welche Budgetzeilen haben keine verantwortliche Person?* |
| IT-Landkarte | *Welche Technologien erreichen in den nächsten sechs Monaten ihr Supportende?*, *Welche kritischen Anwendungen haben keinen Wiederanlaufplan?* |
| Portfolio | *Welche Projekte überschreiten ihr Budget?*, *Welche Anfragen warten auf eine Entscheidung?* |

Geben Sie eine Nachricht ein und drücken Sie **Eingabe** zum Senden. **Umschalt+Eingabe** fügt eine neue Zeile ein. Die Sende-Schaltfläche ist deaktiviert, solange nichts zu senden ist, und verwandelt sich in eine rote **Stopp**-Schaltfläche, während Kad antwortet.

## Die Konversationsliste

Die linke Seitenleiste listet Ihre vergangenen Konversationen auf. Verwenden Sie das Menüsymbol oben links im Chat-Bereich, um sie ein- oder auszuklappen.

Die Liste enthält:

- Eine Schaltfläche **Neue Konversation** oben
- Ein Suchfeld, das erscheint, sobald Sie mindestens eine Konversation haben
- Nach Datum gruppierte Konversationen: **Heute**, **Gestern**, **Letzte 7 Tage**, **Älter**

Jede Zeile zeigt den Konversationstitel (oder **Ohne Titel**, wenn noch keiner festgelegt wurde). Fahren Sie mit der Maus über eine Zeile oder fokussieren Sie sie, um Folgendes einzublenden:

- Ein Stiftsymbol: die Konversation **Umbenennen**. Ein Doppelklick auf den Titel bewirkt dasselbe.
- Ein Papierkorbsymbol: die Konversation **Löschen**. Die Konversation und ihre Nachrichten werden gelöscht. Dies kann nicht rückgängig gemacht werden. Wenn Sie die aktuell geöffnete Konversation löschen, wechselt Kad zu einem neuen, leeren Chat.

Die Suche filtert die Liste während der Eingabe nach Titel. Umbenennen und Löschen werden sofort gespeichert.

## Eine Nachricht schreiben

Das Eingabefeld ist das zentrale Bedienelement des Arbeitsbereichs. Es unterstützt:

- Mehrzeiligen Text mit bis zu 10 sichtbaren Zeilen, bevor gescrollt wird
- Anhänge: Bilder (PNG, JPG, GIF, WEBP) und Tabellen (.xlsx, CSV)
- `@`-Erwähnungen von Kadratis-Datensätzen
- Einen Tastatur-Hinweis („Eingabe zum Senden · Umschalt+Eingabe für neue Zeile“)

### Bilder und Tabellen anhängen

Sie können Bilder (PNG, JPG, GIF, WEBP) und Tabellen anhängen: Excel-Arbeitsmappen (.xlsx) und CSV-Dateien. Es gibt drei Arten, sie hinzuzufügen:

- Klicken Sie auf das Büroklammer-Symbol (**Datei anhängen**) und wählen Sie Dateien von Ihrem Computer aus
- Ziehen Sie Dateien per Drag-and-drop auf das Eingabefeld (eine eingeblendete Hilfe bestätigt das Ablageziel)
- Fügen Sie eine Datei direkt aus der Zwischenablage ein

Jedes noch nicht gesendete Bild erscheint als Miniaturansicht über dem Text. Jede noch nicht gesendete Tabelle erscheint als kleine Kachel mit ihrem Namen und ihrer Größe. Klicken Sie auf das kleine **X**, um einen Anhang zu entfernen. Eine Nachricht enthält höchstens 8 Anhänge, Bilder und Tabellen zusammen. Sobald das Limit erreicht ist, ist die Büroklammer deaktiviert, bis Sie die aktuellen Anhänge entfernen oder senden.

Bilder werden zusammen mit Ihrer Nachricht hochgeladen, damit Kad sie beschreiben, vergleichen oder Details daraus extrahieren kann.

Kadratis liest eine Tabelle, wenn Sie die Nachricht senden:

- Eine Datei darf bis zu 5 MB und 20.000 Zeilen umfassen. Von einer Arbeitsmappe wird nur das erste Blatt gelesen.
- Eine Datei, die nicht gelesen werden kann (beschädigt, leer, altes .xls-Format, zu groß), wird sofort mit Angabe des Grundes abgelehnt. Die Nachricht wird nicht gesendet.
- Kad erhält eine Zusammenfassung der Datei: die Spaltenüberschriften, den Typ jeder Spalte (Text, Zahl oder Datum), die ersten zehn Zeilen mit ihrer Zeilennummer in Ihrer Datei und die Anzahl der Zeilen. Bei einer längeren Datei erhält Kad auch die Werte, die sich in den Textspalten wiederholen, etwa Lieferanten oder Kategorien, in begrenzter Zahl. Kad kann die Datei beschreiben, sagen, was jede Spalte enthält, und Probleme in den ersten Zeilen erkennen. Die übrigen Zellen der Zeilen nach den ersten zehn sieht Kad nicht.
- Die Zusammenfassung bleibt für den Rest der Unterhaltung an die Nachricht angehängt.

### Eine Tabelle importieren

Hängen Sie eine Tabelle an und bitten Sie Kad, sie in eine Kadratis-Liste zu importieren: Anwendungen, Assets, Projekte, Anfragen, Aufgaben, Vorfälle, Budgetzeilen, Verträge, Lieferanten, Kontakte, Unternehmen, Abteilungen, Kostenstellen, Konten, Werte von Analysedimensionen, Geschäftsprozesse, Arbeitstagekalender oder die Verknüpfungen von Technologien mit Servern und Anwendungen. Sie brauchen das Recht, in diese Liste zu importieren. Ohne dieses Recht nennt Kad das fehlende Recht mit den Begriffen von **Administration › Rollen** und bereitet keine Vorschau vor. Es legt die Zeilen Ihrer Datei auch nicht einzeln an. Einen Datensatz, den Sie schriftlich beschreiben, legt Kad wie gewohnt an. Mit diesem Recht ordnet Kad die Spalten Ihrer Datei den Spalten des Imports der Liste zu und zeigt eine Vorschau:

- Jede Spalte des Imports mit der Dateispalte, die sie liest (oder einem Wert für jede Zeile), wie sicher sich Kad ist und wie viele Werte es gelesen hat. Danach die Werte, die es nicht lesen konnte, die Dateispalten, die es nicht verwendet, seine Annahmen und die ersten Zeilen so, wie sie importiert werden. In einer Aufgabendatei gibt die Spalte **Verantwortlich** die zuständige Person an, sofern die Datei nicht auch eine Spalte **Zugewiesen an** hat.
- Die **Prüfung des Imports**: dieselbe Prüfung wie beim Import der Liste. Sie zählt die anzulegenden und zu aktualisierenden Zeilen, nennt jeden Datensatz, den eine Zeile aktualisiert, mit der Zeile Ihrer Datei und seiner Referenz sowie jedem geänderten Wert, vorher und nachher, und listet die Fehler und Warnungen mit den Zeilennummern Ihrer Datei.
- Bei Budgetzeilen und Anwendungen wird eine neue Zeile, die einer Budgetzeile oder Anwendung ähnelt, die Sie lesen können, standardmäßig ausgelassen. Die Vorschau listet diese Zeilen unter **Ähnelt einer bestehenden Zeile** oder **Ähnelt einer bestehenden Anwendung** auf, wie der Import der Liste: Wählen Sie **Trotzdem anlegen**, **BL-12 aktualisieren** oder **APP-12 aktualisieren** für eine Zeile oder für alle. Jede Referenz öffnet ihren Datensatz, und Kad nennt diese Zeilen, bevor Sie genehmigen. Siehe [Zeilen, die einer bestehenden Zeile ähneln](budget-file.md#lookalike-lines) und [Zeilen, die einer bestehenden Anwendung ähneln](applications.md#lookalike-applications).
- Wenn die Datei nichts anlegt und nichts ändert, etwa eine bereits importierte Datei oder eine Datei, deren Zeilen alle ausgelassen werden, zeigt die Vorschau „Nichts zu importieren.“ und **Genehmigen** ist nicht verfügbar. Die Vorschau bleibt offen: Sie können für eine ausgelassene Zeile noch **Trotzdem anlegen** wählen.
- Findet die Prüfung Fehler, ist **Genehmigen** nicht verfügbar, und **Alle genehmigen** lässt die Vorschau aus. Sagen Sie Kad, wofür ein Wert steht, oder korrigieren Sie Ihre Datei und hängen Sie sie erneut an. Kad bereitet eine neue Vorschau vor, die die vorherige ersetzt.
- **Genehmigen** führt den Import mit Ihren eigenen Rechten aus, wie es der Import der Liste täte. Das Recht ist das, welches dieser Import verlangt, so wie **Administration › Rollen** es nennt: zum Beispiel **Administrator** auf **Anwendungen**, um Anwendungen zu importieren, **Mitwirkender** auf **Vorfälle**, um Vorfälle zu importieren. Die Vorschau zeigt danach, was angelegt und aktualisiert wurde. Der Tab **Verlauf** jedes angelegten oder aktualisierten Datensatzes zeigt die Änderung als von Kad für Sie vorgenommen.
- Jeder Import findet die Datensätze, die Ihre Datei nennt, wie der Import der Liste, zum Beispiel einen Lieferanten, der mit anderen Akzenten geschrieben ist. Siehe [Namen von Datensätzen](csv-files.md#names-of-records). Eine Budgetdatei ordnet außerdem einen Wert einer empfohlenen Dimension zu, der in einer anderen Sprache geschrieben ist. Kad kann einen vorhandenen Datensatz für einen Namen vorschlagen, den Ihre Datei anders schreibt. Die Prüfung übernimmt den Vorschlag nur, wenn der Datensatz existiert und Sie ihn lesen dürfen. Die Prüfung zeigt die Zuordnungen unter **N Werte zugeordnet**, mit **Rückgängig** bei jeder, und markiert mit **Von Kad vorgeschlagen** einen Datensatz, den die Prüfung allein nicht gefunden hätte. Ein Wert, den die Prüfung selbst zuordnet, zum Beispiel `Logiciel` für `Software`, erscheint als Zuordnung der Prüfung, auch wenn Kad denselben Datensatz vorgeschlagen hat. Ein Vorschlag, den die Prüfung nicht übernimmt, wird als abgelehnt aufgeführt. Siehe auch [Prüfen, dann laden](budget-file.md#prufen-dann-laden).
- Wenn Sie das Recht haben, Lieferanten anzulegen (**Mitglied** auf **Lieferanten**), zeigt die Vorschau das Kästchen **Fehlende Lieferanten anlegen**, beim Öffnen angehakt. Die Prüfung listet die Lieferanten auf, die die Genehmigung anlegt. Ist das Kästchen nicht angehakt oder fehlt das Recht, ist ein fehlender Lieferant ein Fehler. Eine neue Zeile ohne Gesellschaft wird von der Gesellschaft ihrer Kostenstelle bezahlt, oder von der einzigen Gesellschaft des Arbeitsbereichs.
- Jede Wahl, die Sie in einer Vorschau treffen, prüft die Datei erneut und ergibt eine neue Vorschau an derselben Stelle: eine Zuordnung, die Sie rückgängig machen, oder **Trotzdem anlegen** oder **Aktualisieren** für eine ausgelassene Zeile. Die neue Vorschau hat keine **Annahmen** mehr: Kad hat sie vor Ihrer Wahl geschrieben. Bei einer Budgetdatei verliert eine Spalte, deren Zuordnung Sie rückgängig machen, die Notiz von Kad; mit **Wieder zuordnen** erscheint sie wieder.
- Bei jedem Import behält eine leere Zelle oder eine Spalte, die Ihrer Datei fehlt, den Wert, der auf einem Datensatz gespeichert ist, den die Datei aktualisiert. `-` leert ihn, wie beim Import der Liste. Bei Anwendungen, Assets, Projekten, Anfragen, Aufgaben und Vorfällen behält auch ein Name, den Kadratis nicht findet, den gespeicherten Wert, mit einer Warnung. Außer bei Budgetzeilen liest Kad jede Spalte Ihrer Datei, die der Import der Liste lesen würde, es sei denn, Sie bitten Kad, sie wegzulassen. Bitten Sie Kad, einen Wert zu leeren, und Kad schreibt `-` für Sie. Die Prüfung zählt die Werte, die die Genehmigung leert, zum Beispiel „3 Werte werden geleert“. Siehe [Leere Zellen und `-`](csv-files.md#empty-cells-and-clearing).
- Bei Unternehmen, Abteilungen, Lieferanten und Kontakten bezeichnet eine Spalte mit Referenzen, wie ihr Export sie schreibt (`COMP-12`, `DEPT-4`, `SUP-12`, `CTCT-4`), den Datensatz, den jede Zeile aktualisiert, wie beim Import der Liste. Die Prüfung listet jeden Datensatz, der umbenannt wird oder zu einem anderen Unternehmen wechselt, und jeden Kontakt, dessen E-Mail-Adresse sich ändert. Fehlt einem Wert dieser Spalte das Präfix, wie in einer Spalte mit Zeilennummern, liest Kad keinen ihrer Werte und ordnet die Zeilen nach dem Namen zu, Kontakte nach der E-Mail.
- Bei Verträgen bezeichnet eine Spalte mit Referenzen (`CTR-12`) ebenso den Vertrag, den jede Zeile aktualisiert. Die Prüfung meldet jeden Vertrag, der umbenannt wird oder zu einem anderen Lieferanten wechselt. Ohne das Präfix ordnet Kad die Zeilen nach Name und Lieferant zu.
- Bei Vorfällen bezeichnet die Spalte **Ref.** eines Exports (`INC-12`) den Vorfall, den jede Zeile aktualisiert, sodass ein exportiertes und wieder importiertes Register keinen Vorfall anlegt. Ohne das Präfix liest Kad keinen ihrer Werte, und jede Zeile legt einen Vorfall an. Eine Referenz, die keinen Vorfall bezeichnet, den Sie sehen dürfen, lehnt die Zeile ab, wie beim Import der Liste.
- Die Uhrzeiten einer Vorfalldatei werden in der Zeitzone gelesen, die die Kopfzeile ihrer Spalte nennt, wie der Export sie schreibt (`Erkannt (Europe/Paris)`). Eine Kopfzeile ohne Zeitzone wird in Ihrer eigenen Zeitzone gelesen, und die Vorschau sagt das unter **Annahmen**.
- Bei den Technologien von Servern und Anwendungen wird ein Server, eine Anwendung oder eine Technologie nur mit Präfix über ihre Referenz bezeichnet (`AST-12`, `APP-3`, `TEC-5`). In einer Spalte mit Zeilennummern liest Kad keinen der Werte und findet jeden Datensatz über seinen Namen.
- Wird einer Spalte für E-Mail-Adressen eine Spalte mit Personennamen zugeordnet, sagt die Vorschau es einmal: „Diese Spalte enthält Namen: Der Import erwartet Adressen“. Geben Sie Kad die Adressen dieser Personen, oder bitten Sie Kad, die Spalte leer zu lassen. Der Import findet Personen nur über ihre Adresse.
- Eine Liste, die Ihre Datei auf mehrere Spalten verteilt, zum Beispiel drei Spalten **Labels**, füllt eine einzige Spalte des Imports. Kad führt die Werte jeder Zeile in der Reihenfolge der Datei zusammen, jeden nur einmal. Das gilt für die Spalten, die mehrere Werte annehmen: die Labels einer Aufgabe, die Aliase und Cluster eines Assets, die Zugriffsmethoden, die Datenresidenz, die Unternehmen, die Abteilungen und die Bereitstellungen einer Anwendung sowie die erwarteten Einheiten eines Kontos.
- Die Schaltfläche **Datei herunterladen (.xlsx)** neben **Ablehnen** liefert die von Kad vorbereitete Datei als .xlsx im Format des Imports der Liste: die Spalten des Imports, Ihre Werte so, wie der Import sie liest (Listencodes, Datumsangaben), eine Zeile je Zeile Ihrer Datei. Sie können sie ergänzen und mit der Schaltfläche **Importieren** der Liste importieren. Das [Audit-Protokoll](audit-log.md) verzeichnet jeden Download, wie bei jedem Export.
- Bei Budgetzeilen legt jede Zeile der Datei eine neue Budgetzeile an, außer den ausgelassenen Zeilen und denen, die die Budgetzeile aktualisieren sollen, der sie ähneln. Bei Anwendungen folgt eine Zeile, die eine Anwendung anlegen würde, denselben Wahlmöglichkeiten.
- Das [Audit-Protokoll](audit-log.md) verzeichnet jeden Import über Kad mit dem Dateinamen und den Zeilenzahlen, unter der Quelle **KI-Assistent**.
- Das KI-Modell erhält nur die Zusammenfassung der Datei (Überschriften, Spaltentypen, erste zehn Zeilen, Werte, die sich in den Textspalten wiederholen) und die Zahlen der Prüfung, mit dem Code und der Spalte jedes Fehlers. Bei Budgetzeilen erhält es auch die Werte der Dimensionen des Arbeitsbereichs, die Zeilennummern und Referenzen der Zeilen, die bestehenden Zeilen ähneln, und die Werte, die die Prüfung zugeordnet hat oder nicht zuordnen konnte, mit den ähnlichsten Namen im Arbeitsbereich. Bei Anwendungen erhält es die Zeilennummern und Referenzen der Zeilen, die bestehenden Anwendungen ähneln. Bei allen Listen außer den Budgetzeilen erhält es die Zeilennummer, die Referenz und den Namen jedes Datensatzes, den eine Zeile aktualisiert, sowie die Namen der geänderten Spalten. Die übrigen Zellen und die Meldungen des Imports bleiben in der Vorschau.

### Datensätze mit `@` erwähnen

Die Eingabe von `@` öffnet die **Erwähnungsauswahl** über dem Eingabefeld. Damit können Sie auf jeden Kadratis-Datensatz verweisen, auf den Sie Zugriff haben: mit zwei sich ergänzenden Modi:

- **Typ-Token-Präfix**: Kurzcodes, die einer einzelnen Entitätsfamilie zugeordnet sind. Beispiele:
  - `@T-5`: Aufgabe mit der Referenz T-5
  - `@DOC`: aktuelle Wissensdokumente
  - `@APP backup`: Anwendungen, die zu „backup“ passen
  - `@BL-12`: die Budgetzeile mit der Referenz BL-12. `@BL` allein listet Budgetzeilen beider Typen auf. Die früheren Nummern funktionieren weiterhin: `@OPX-12` oder `@CPX-3` findet seine Zeile
  - `@SUP-3`, `@COMP-1`, `@CTCT-2`, `@DEPT-4`, `@CTR-2`: der Lieferant, das Unternehmen, der Kontakt, die Abteilung oder der Vertrag mit dieser Referenz
  - `@MEM-4`: der Mitwirkende mit dieser Referenz. `@MEM` allein listet die Mitwirkenden auf
  - `@PRJ`, `@REQ`, `@INC`, `@TEC`, `@AST`, `@CONN`, `@INT`, `@LOC`, `@CTR`, `@COMP`, `@CTCT`, `@DEPT`, `@SUP`, `@BP`
- **Klartext**: alles andere (`@payroll`, `@server-2`) startet eine typübergreifende Suche, sortiert nach Relevanz. Sie findet auch Budgetzeilen über die Namen ihrer Analysewerte.

Verwenden Sie die Pfeiltasten, um durch die Vorschläge zu navigieren, **Eingabe** oder **Tab** zum Bestätigen und **Escape**, um die Auswahl zu schließen. Die Ergebnisse sind nach Entitätstyp gruppiert (Wissen, Aufgaben, Projekte, Anwendungen, Assets, Verträge usw.), sodass Sie auf einen Blick erkennen, welche Art von Datensatz Sie einfügen.

Wenn Sie einen Vorschlag bestätigen, zeigt das Eingabefeld weiterhin eine lesbare Bezeichnung an (`@DOC-152`, `@SAP S/4HANA`). Beim Senden der Nachricht wird jede Erwähnung in einen echten Link umgewandelt, dem Kad zurück zum Quelldatensatz folgen kann.

### Eine Nachricht bearbeiten oder neu generieren

Fahren Sie mit der Maus über eine Ihrer vorherigen Nachrichten, um Aktionen auf Nachrichtenebene zu erhalten:

- **Kopieren**: den Nachrichtentext in die Zwischenablage kopieren
- **Bearbeiten**: die Nachricht in einem Inline-Editor erneut öffnen; beim Speichern wird die neue Version gesendet und alles danach abgeschnitten (die Konversation läuft ab diesem Punkt neu)
- **Neu generieren** (bei Assistentenantworten): Kad bitten, eine weitere Antwort auf denselben Prompt zu erzeugen

Bearbeiten ist die richtige Wahl, wenn Sie feststellen, dass Ihre frühere Frage unklar war. Neu generieren ist die richtige Wahl, wenn die Frage in Ordnung war, die Antwort aber nicht.

## Wie Kad antwortet

Kad streamt seine Antwort Zeichen für Zeichen. Während des Streamings:

- Das Eingabefeld bleibt nutzbar, sodass Sie eine Anschlussfrage vorbereiten können
- Die Sende-Schaltfläche zeigt ein rotes **Stopp**-Symbol: ein Klick darauf bricht die laufende Antwort ab
- Ein kleiner Indikator „Tools werden verwendet…“ erscheint, wenn Kad Kadratis durchsucht, ein Dokument abruft oder einen anderen Tool-Aufruf ausführt
- Anzahl und Art der verwendeten Tools werden unter der Antwort zusammengefasst, sobald sie fertig ist

Wenn der Stream endet, springt der Fokus zurück zum Eingabefeld, sodass Sie die Konversation fortsetzen können, ohne zur Maus zu greifen.

In Kadratis gespeicherte Bilder, etwa Anhänge, werden wie gewohnt angezeigt. Ein Bild, das auf einer anderen Website liegt, wird nicht von selbst geladen, weder in einer Antwort noch in Ihren eigenen Nachrichten oder in der Vorschau einer vorgeschlagenen Änderung. Es erscheint als Link mit einem Bildsymbol: Klicken Sie darauf, um das Bild in einem neuen Tab zu öffnen. Bis zu Ihrem Klick wird nichts von dieser Website abgerufen.

### Tool-Aufrufe { #tool-calls }

Kad verwendet eine kleine Auswahl interner Tools, um Fragen zu beantworten: `Search all`, `Search knowledge`, `Get document`, `Get entity context` und einige weitere. Jeder Tool-Aufruf erscheint als kompakte Zeile unter der Nachricht („Alles durchsuchen verwendet · 8 Ergebnisse“). In der Regel müssen Sie die Tool-Details nicht lesen, aber sie sind vorhanden, falls Sie genau sehen möchten, auf welchen Datensätzen die Antwort beruht.

Wenn Sie fragen, wo eine Einstellung festgelegt wird, sucht Kad sie zuerst unter den Einstellungsseiten (`Einstellung suchen`). Es nennt die Seite mit ihrem Menüpfad in Ihrer Sprache und sagt, ob Sie sie öffnen und ihre Einstellungen ändern können. Wenn Sie sie öffnen können, verlinkt es die Seite. Wenn nicht, nennt es die Seite, das Recht, das Sie brauchen, und dass ein Administrator Ihres Arbeitsbereichs es vergibt, ohne Link zur Seite. Eine Einstellung der Installation, die der Plattformbetreiber außerhalb Ihrer Organisation verwaltet, wird als solche genannt, ohne Bildschirm. Wenn keine Einstellungsseite die gefragte Einstellung nennt, sagt Kad, dass es sie nicht gefunden hat, und kann eine Seite zum selben Thema als Hinweis nennen. Das Suchen einer Einstellung ändert nichts. Wenn Sie Kad bitten, eine Einstellung zu ändern, für die es keine Aktion hat, nennt es Ihnen die Seite, auf der Sie es tun können.

Wenn Sie fragen, wie etwas in Kadratis geht, etwa welche Schritte eine Einstellungsseite oder eine Aufgabe hat, liest Kad das Benutzerhandbuch Ihrer Kadratis-Version in Ihrer Sprache (`Benutzerhandbuch durchsuchen`, `Benutzerhandbuch lesen`). Es beschreibt die Bildschirme so, wie das Handbuch es tut, und verlinkt den gelesenen Abschnitt auf doc.kadratis.com. Zielt die Frage nicht eindeutig auf einen Bildschirm von Kadratis, zum Beispiel wie man eine Druckwarteschlange leert, sucht Kad auch in den Dokumenten Ihres Arbeitsbereichs, die Sie lesen können, und nennt das Dokument mit der Antwort.

`Search all` findet Budgetzeilen über die Namen ihrer Analysewerte und teilt Kad mit, welche Werte jede Zeile hat. Kad nennt eine Budgetzeile mit ihrer Referenz `BL-12`, und seine Links öffnen die Zeile. Eine Zahl allein, etwa 21, bedeutet `BL-21`. Die früheren Nummern funktionieren weiterhin: `OPX-12` oder `CPX-3` findet seine Zeile.

Kad liest OPEX- und CAPEX-Zeilen zusammen. Eine Frage, die keinen der beiden Typen nennt, gilt für beide, und Kad kann die Zeilen nach Typ filtern oder gruppieren.

Kad listet und liest Technologien für Benutzer, die die Infrastruktur lesen dürfen. Es kann sie nach Familie, Hersteller, Version, Verantwortlichem, Supportende, Anzahl der Server oder fehlender Schwachstellenkennung filtern und die Versionen, Server, Anwendungen, Verantwortlichen, Support-Kontakte, Weblinks und die Einstellung der Schwachstellenwarnungen einer Technologie lesen. Es nennt den Katalogeintrag, dem eine von Hand erfasste Technologie ähnelt, und die Verknüpfungen, die auf eine Katalogversion verschoben werden können. Es liest auch die beiden Ansichten des Berichts [Supportende](end-of-support.md#den-assistenten-fragen) sowie die Version und die Daten jeder Anwendung. Wird es zu einem Server, einer Anwendung oder einer Technologie über den Namen ohne Referenz gefragt, liest es auch die verknüpften Datensätze. Fragen Sie zum Beispiel: „Welche Technologien haben keinen IT-Verantwortlichen?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.

Wenn Schwachstellen verfolgt werden, listet, zählt und liest Kad auch die Schwachstellen, für Benutzer, die die Infrastruktur lesen dürfen. Ein Element ist eine CVE auf einer Version einer Technologie, wie auf der Seite [Schwachstellen](vulnerabilities.md). Kad kann sie nach Schweregrad, Ausnutzung, Status, Warnungen, Technologie, Veröffentlichungsdatum, Asset oder Anwendung filtern. Es kann auch die im Bestand eingesetzten Technologien behalten oder die Zeilen, die nicht mehr passen. Es zählt sie nach Schweregrad, Technologie oder Version, in Zeilen und in eindeutigen CVE, wie die Seite: „117 Zeilen (112 CVE)“. Sofern Sie nichts anderes verlangen, behält Kad die noch zu prüfenden Schwachstellen in den Warnungen, wie die Seite. Es sagt auch, wann Kadratis die NVD, CVE.org und die von Herstellern angekündigten Korrekturen zuletzt gelesen hat und ob das letzte Lesen fehlgeschlagen ist. Bei einer Technologie meldet es nur nach einer erfolgreichen Suche, dass keine Schwachstelle bekannt ist. Andernfalls nennt es den Grund, zum Beispiel dass die Technologie keine Kennung hat. Es liest auch die veröffentlichten Schwachstellen der nicht verwendeten Versionen. Die Server und Anwendungen, die eine Schwachstelle erreicht, folgen den direkten Verknüpfungen, so wie die Seite sie zählt (siehe [Was Kadratis zählt](vulnerabilities.md#what-kanap-counts)). Bei Assets und Anwendungen liest Kad, wie viele Schwachstellen noch zu prüfen sind und wie viele davon kritisch oder hoch sind. Es sagt auch, was zuerst zu aktualisieren ist, wie die Registerkarte [Zu aktualisieren](vulnerabilities.md#to-update): die Version, auf die Sie wechseln, und wie viele Schwachstellen sie behebt. Es sagt, wo eine genaue Nummer fehlt und welche Schwachstellen sie klären könnte, und vergleicht zwei Datensätze derselben Version, CVE für CVE. Fragen Sie zum Beispiel: „Welche kritischen Anwendungen sind von einer ausgenutzten CVE betroffen?“ oder „Was sollten wir zuerst aktualisieren?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad listet, zählt und liest Vorfälle. Es filtert sie nach Asset, Anwendung oder Technologie, gruppiert sie nach verknüpftem Datensatz oder nach Monat und liest die Behebungsdauer. Ein eingeschränkter Vorfall, den Sie nicht sehen dürfen, erscheint nirgends. Siehe [Den Assistenten fragen](incidents.md#den-assistenten-fragen).

Kad liest Verträge so, wie die Liste der [Verträge](contracts.md) sie zeigt: den Zustand der laufenden Periode (zu entscheiden, laufend, verlängert, endet ohne Verlängerung, abgelaufen), die nächste Frist und den Kündigungstermin, mit dem Entscheidungszeitraum Ihres Arbeitsbereichs und den bereits erfassten Verlängerungsentscheidungen. Es liest auch, was ein Vertrag abdeckt: seine Anwendungen, Assets, Technologien und Budgetzeilen. Fragen Sie zum Beispiel: „Welche Verträge sind zu entscheiden, und welche Anwendungen decken sie ab?“ oder „Welche Verträge decken APP-8 ab?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad liest Schnittstellen nach Instanz, wie auf dem Reiter **Instanzen** einer Schnittstelle. In Listen filtert und zählt Kad die Schnittstellen nach der Umgebung ihrer Instanzen oder nach den tatsächlich genutzten Umgebungen. So finden Sie etwa QA-Instanzen, die Produktionsbereitstellungen nutzen. In der Detailansicht einer Schnittstelle liest Kad jede Instanz Fluss für Fluss. Sie erfahren, welche beiden Bereitstellungen der Fluss verbindet und ob die Umgebungen voneinander abweichen. Auch die Jobs mit ihrem Ort, ihren Einstellungen und den verknüpften Nachrichten gibt Kad an. Mit Leserechten für die Infrastruktur sehen Sie auch die Netzwerkverknüpfungen. Kad liest außerdem den Inhalt der Zuordnungsregeln und findet eine Schnittstelle über den Namen eines ihrer Jobs. Die Quell- und Zieladressen und die Monitoring-URL eines Jobs werden nicht an Kad übermittelt: Sie finden sie im Fenster des Jobs auf dem Reiter **Instanzen**. Über MCP angebundene Assistenten liefern dieselben Antworten.

Kad nennt einen Datensatz bei seiner Referenz, etwa `APP-8`, `BL-14` oder `COMP-3`, oder bei seinem Namen, wenn er keine hat, etwa einen Geschäftsprozess. Die Referenz oder der Name führt zur Seite des Datensatzes, wenn Sie sie öffnen können. Sie können einen Datensatz auch über seine Referenz erfragen, zum Beispiel „Zeig mir COMP-3.“

Kad nennt einen Vertrag bei seiner Referenz, etwa `CTR-5`, mit einem Link zu seiner Seite, wenn Sie die Verträge lesen dürfen.

Nennen Sie Kad für eine Verlängerungsaufgabe die Vertragsreferenz und das gewünschte Erinnerungsdatum. Prüfen Sie beide Angaben auf der Freigabekarte. Nach der Freigabe erscheint die Aufgabe mit diesem Fälligkeitsdatum beim Vertrag.

Kad nennt einen Datensatz, der mit dem erfragten verknüpft ist, nur dann, wenn Sie sein Modul lesen dürfen, wie die Seite des Datensatzes: Die Anwendungen eines Projekts erfordern die Anwendungen, seine Assets die Infrastruktur, seine Geschäftsprozesse die Geschäftsprozesse, seine Ursprungsanträge die Anträge. Ein Business Contributor erhält nur die Projekte, Anträge und Anwendungen, an denen er beteiligt ist. Die Server, auf denen eine Anwendung läuft, sind die Ausnahme: Sie gehören zur Anwendung, wie auf ihrem Reiter **Bereitstellungen**. Auf eine Person angesprochen, gibt Kad wieder, was Ihnen die Benutzerliste zeigt: Ein Benutzeradministrator erhält das vollständige Profil, alle anderen Name, E-Mail und Status. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Ein Benutzeradministrator mit Zugriff auf alle Daten liest mit Kad, was **Administration › Rollen** und **Administration › Datenzugriff** zeigen. Ein Leser der Organisation mit Zugriff auf alle Daten liest die Rollen ebenfalls. Kad listet die Rollen, die Zahl ihrer Personen und die Rechte, die jede Rolle gibt, mit den Begriffen der Seite Rollen. Es sagt, wer auf welche Unternehmen, Kostenstellen oder Gruppen begrenzt ist, mit Lesen oder Bearbeiten, wer ohne Knoten begrenzt ist und wer ein Unternehmen sieht. Die Benutzerliste enthält außerdem alle Rollen einer Person und ihren Zugriff. Fragen Sie zum Beispiel: „Wer ist auf Alpha Spain begrenzt, und mit welchem Zugriff?“ oder „Welche Rollen geben die Stufe Administrator auf Budget?“ Eine Person, deren eigener Zugriff begrenzt ist, liest diese Angaben nicht, auch als Benutzeradministrator, und Kad sagt es. Kad ändert nichts davon: Der Datenzugriff einer Person, ihre Rollen, die Rechte einer Rolle sowie das Anlegen oder Deaktivieren einer Person bleiben auf den Seiten unter **Administration**. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad liest den [Verlauf](record-history.md) eines Datensatzes, wie ihn sein Tab **Verlauf** zeigt, für alle, die den Datensatz öffnen können. Fragen Sie zum Beispiel: „Wer hat die Beträge von BL-12 geändert?“ Ein Datensatz ohne Tab Verlauf hat in Kadratis keinen Verlauf: Kad sagt es und rekonstruiert keinen aus anderen Daten. Den Verlauf einer Person oder einer Rolle liest ein Benutzeradministrator mit Zugriff auf alle Daten, so wie ihn der Tab **Verlauf** des Benutzerfensters und die Schaltfläche **Verlauf** der Seite Rollen zeigen. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Wenn Kad Budgetbeträge addiert, bleibt eine Zeile, deren Währung für das Jahr keinen Wechselkurs hat, außerhalb der Summe. Kad nennt dann die ausgelassenen Währungen und Jahre. Über MCP verbundene Assistenten erhalten dieselbe Antwort.

Kad liest die Personalzahlen des Berichts [Kosten pro VZÄ](reports.md#kosten-pro-vza) für jedes Jahr und jede Budgetspalte: Kosten und VZÄ der Zeilen in Personen oder Tagen, die Kosten der pro Tag bepreisten Zeilen und die Tage, die sie einkaufen. Kadratis berechnet die Kosten pro VZÄ und den durchschnittlichen Tagessatz pro Lieferant, Unternehmen, Kostenstelle oder jede andere Gruppierung, wie der Bericht, und Kad nennt sie. Fragen Sie zum Beispiel: „Wie viele externe VZÄ und welchen durchschnittlichen Tagessatz pro Lieferant gibt es 2026?“ Wenn Sie weder OPEX noch CAPEX nennen, antwortet Kad für beide Typen. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad liefert auch die Zahlen weiterer Budgetberichte. Mit Leserecht auf Konten summiert es das Budget nach Konsolidierungskonto, wie der Bericht [Konsolidierungskonten](reports.md#konsolidierungskonten). Ohne dieses Recht sagt Kad, dass dafür das Recht auf Konten nötig ist. Es misst mehrere Spalten oder Jahre in einer Antwort und fügt eine zweite Gruppierung hinzu, zum Beispiel Budget, Revision und erwarteten Endwert jedes Unternehmens oder jeden Lieferanten über drei Jahre. Es findet die stärksten Anstiege oder Rückgänge zwischen zwei Spalten, standardmäßig 10, wie der Bericht [Top Anstieg / Rückgang](reports.md#top-anstieg-ruckgang). Es gibt die VZÄ Monat für Monat mit dem Durchschnitt und dem höchsten Monat an, wie [Personal nach Monat](reports.md#personal-nach-monat). Fragen Sie zum Beispiel: „Welche Zeilen steigen vom Budget 2026 zur Revision am stärksten?“ oder „Wie hoch ist das Budget jedes Lieferanten 2025, 2026 und 2027?“ Kad liest alle Budgetzeilen, während die Berichte die Zeilen lesen, die am 1. Januar des Jahres vor dem ersten angezeigten Jahr noch aktiv sind. Eine früher beendete Zeile kann daher eine Zahl vom Bericht abweichen lassen. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad liest die Einstellungen **Erfassung nach Menge und Preis** und **Erwartete Einheiten** eines Kontos und nennt die Einheiten wie der Tab **Budget**. Mit dem Recht, Konten zu bearbeiten, ändert es sie nach Ihrer Genehmigung. Es findet die Budgetzeilen, deren Spalte **Zu prüfen** **Menge und Preis**, **Konto nicht im Kontenplan des Unternehmens**, **Run oder Build** oder **Verknüpfte Werte** enthält, und sagt für eine Zeile, welches Konto eine Erfassung nach Menge und Preis erwartet und welche Spalten zu prüfen sind, zu welchem Kontenplan ihr Konto gehört und welchen Kontenplan ihr zahlendes Unternehmen verwendet, oder welcher Wert vorschlägt, was die Zeile nicht enthält. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Mit Leserecht auf Berichtswesen liest Kad die Leistungsverrechnung so, wie die Berichte [Globale Leistungsverrechnung](reports.md#globale-leistungsverrechnung) und [Leistungsverrechnung pro Unternehmen](reports.md#leistungsverrechnung-pro-unternehmen) sie zeigen: den Betrag, der jedem begünstigten Unternehmen und jeder Abteilung verrechnet wird, was jedes Unternehmen zahlt, den Saldo, die Kennzahlen pro Benutzer und zum Umsatz sowie die einem Unternehmen verrechneten Zeilen. Wenn Sie weder OPEX noch CAPEX nennen, deckt es beide Typen ab. Kad wiederholt die Warnungen des Berichts, etwa eine Zeile, die es nicht verteilen konnte, eine Zeile ohne zahlendes Unternehmen oder einen Betrag ohne Wechselkurs. Wenn Ihr Datenzugriff begrenzt ist, beziehen sich die Zahlen auf die Zeilen, die Sie lesen können, ohne die Gesamtsumme der Gruppe, und Kad listet die einem Unternehmen verrechneten Zeilen nur für die Unternehmen Ihres Zugriffs auf. Über MCP verbundene Assistenten erhalten dieselben Antworten.

Kad liest vier Arten von Stammdaten, so wie ihre Bildschirme sie zeigen. Es ändert keine davon.

- **Kostenstellen**, mit Leserecht auf Kostenstellen: der Baum der Kostenstellengruppen und Kostenstellen, das Unternehmen und der Budgetverantwortliche jedes Knotens und die Zahl der OPEX- und CAPEX-Zeilen, die ihn verwenden. Kad listet alle Knoten unter einer Gruppe auf allen Ebenen auf oder nur die Knoten direkt darunter.
- **Arbeitstagekalender**, mit Leserecht auf Arbeitstagekalender: die Arbeitstage eines Jahres, Monat für Monat, und die Feiertage eines Standardkalenders. Kadratis berechnet die Summe des Jahres, und Kad zitiert sie. Ein Land ohne Kalender in Ihrem Arbeitsbereich hat keinen, und Kad berechnet seine Tage nicht.
- **Analysedimensionen**, mit Leserecht auf Analytik: die Einstellungen jeder Dimension (die Zeilenarten, für die sie gilt, ob ein Wert Pflicht ist, ob jeder einen Wert hinzufügen kann), die Zahl ihrer Werte und die Zeilen, die sie verwenden. Eine Pflichtdimension gilt nur als Pflicht, solange sie aktiviert ist.
- **Wechselkurse und Reporting-Währung**, mit Leserecht auf das Budget: die Reporting-Währung, die Standardwährung, die zulässigen Währungen, der Kurs jeder Währung für jedes Jahr mit seiner Quelle, die von Hand eingegebenen Kurse und die fehlenden Kurse.

Ein Kurs ist der Betrag in der Reporting-Währung für 1 Einheit der Währung. In einem Arbeitsbereich, der in Euro berichtet, bedeutet ein Kurs von 0,89 für USD: 1 USD = 0,89 EUR. Kadratis berechnet den Kehrwert und den Kurs zwischen zwei anderen Währungen, etwa von USD nach CHF, und Kad zitiert sie.

Ohne das Recht, das eine Art von Stammdaten verlangt, nennt Kad das fehlende Recht. Wenn Ihr Datenzugriff begrenzt ist, lesen Sie alle Stammdaten, wie auf den Bildschirmen. Nur die Zahlen der Budgetzeilen decken Ihren Zugriff ab, und die mit ihren Kursen aufgeführten Währungen sind die der Zeilen und Verträge, die Sie lesen können.

Kad liest den Verlauf einer Kostenstelle, eines Kalenders oder einer Dimension, wie ihn der Tab **Verlauf** zeigt. `Search all` findet eine Kostenstelle, einen Kalender oder eine Dimension über Code oder Namen. Wechselkurse durchsucht es nicht: Kad listet sie stattdessen auf.

Fragen Sie zum Beispiel: „Welche Kostenstellen liegen unter Group IT?“, „Wer ist der Budgetverantwortliche von FR-TRV-600?“, „Wie viele Arbeitstage hat Frankreich 2026?“, „Welche Dimensionen sind Pflicht?“ oder „Wie hoch ist der USD-Kurs für 2026?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.

Mit Leserecht auf die Portfolioeinstellungen liest Kad die Mitwirkenden so, wie **Portfolio › Mitwirkende** sie zeigt: die Person, ihre Stellenbezeichnung, ihr Team, ihre Führungskraft und ihre Vertragsart, ihre Verfügbarkeit in Tagen pro Monat und pro Woche, ihre Kompetenzen mit ihrer Stufe, ihre Standardklassifizierung, ihre Notizen und die erfassten Projekttage. Kad findet einen Mitwirkenden über seine Referenz, etwa `MEM-4`, oder über den Namen. Das Standardunternehmen eines Mitwirkenden nennt Kad nur, wenn Sie die Unternehmen lesen dürfen. Wenn Sie das Portfolio lesen dürfen, aber keinen Zugriff auf die Einstellungen haben, können Sie Kad dennoch nach dem Verlauf Ihres eigenen Mitwirkendeneintrags fragen. Fragen Sie zum Beispiel: „Wer ist MEM-4?“ oder „Welche Mitwirkenden sind SAP-Experten?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.

Fragen Sie Kad oder einen über MCP verbundenen Assistenten „Welche Projekte enden voraussichtlich zu spät?“ oder „Wann hat das Infrastrukturteam die Hälfte seiner Kapazität frei?“ Die Antworten beruhen auf der [Roadmap des Portfolios](portfolio-planning.md) beim Öffnen der Seite. Sie zeigen die berechneten Endtermine, verpasste Fristen und die Projekte, die ein Team in einer bestimmten Woche beschäftigen. Als verfügbar gilt die Hälfte der Projektkapazität ab der ersten Woche, in der die geplante Auslastung auf Dauer höchstens 50 % beträgt. Sie brauchen Lesezugriff auf die Planung und die Projekte. Für Namen und die Auslastung einzelner Personen brauchen Sie zusätzlich Lesezugriff auf die Portfolioberichte.

Fragen Sie „Warum endet PRJ-5 an diesem Datum?“ und erfahren Sie, welche Abhängigkeiten, vorrangigen Projekte oder wöchentlichen Kapazitätsgrenzen die Prognose beeinflussen. Mit „Was fehlt noch in der Roadmap?“ finden Sie fehlende Schätzungen, nicht zugewiesene Arbeit und Profile von Mitwirkenden, die Sie prüfen sollten. Sie können auch fragen, welche Version gilt, wann sie bestätigt wurde und welche Einstellungen sie verwendet. Liegt noch keine bestätigte Version vor, nennt Kad die aktuellen Einstellungen.

Kad liest die Kosten eines Projekts oder einer Anfrage so, wie der Reiter **Kosten** sie Ihnen zeigt (siehe [Kosten](portfolio-projects.md#costs)): die Schätzung, die Ist-Kosten und den erwarteten Endwert pro Geschäftsjahr, die verknüpften Budgetzeilen mit ihrem Anteil und die erfassten Kosten. Bei einem Projekt liest es auch das Budget, die Abweichung und ihre Ursachen. Ein noch nicht eingefrorenes Budget wird als nicht eingefroren genannt, ohne Abweichung. Ohne das Recht **Portfolio-Kosten** sagt Kad, dass die Kosten mit Ihren Rechten nicht lesbar sind, und nennt den Aufwand in Tagen. Mit der Stufe **Leser** nennt es die Summen und die Zeit nach Vertragsart und sagt, dass die Kosten jeder Person die Stufe **Detaillierter Leser** erfordern. Ab **Detaillierter Leser** nennt es auch jede Person mit ihren Tageskosten. Wenn Ihr Datenzugriff eingeschränkt ist, zählen die Zeilen außerhalb Ihres Zugriffs in einem einzigen Betrag, ohne ihren Namen und ihre Referenz. Kad liest und ändert weder die Tageskosten einer Vertragsart noch die eines Mitwirkendenprofils (siehe [Portfolio-Einstellungen](portfolio-settings.md#daily-cost)). Fragen Sie zum Beispiel: „Wie hoch ist der erwartete Endwert von PRJ-5?“ oder „Warum liegt PRJ-5 über seinem Budget?“ Über MCP verbundene Assistenten erhalten dieselben Antworten.


Mit der Stufe **Mitglied** für die Portfolio-Kosten legt Kad den Anteil einer verknüpften Budgetzeile für ein Geschäftsjahr fest, in Prozent, als Betrag oder als ganze Zeile. Es kann das Jahr auch leeren, das dann den letzten Prozentsatz eines früheren Jahres übernimmt: Die Vorschau nennt das Jahr (siehe [Budgetzeilen](portfolio-projects.md#budgetzeilen)). Es fügt auch erfasste Kosten hinzu, mit ihrer Bezeichnung, ihrem Wert der Dimension **Kostenart** und einem Betrag pro Geschäftsjahr. Jede Änderung kommt als Vorschau, die Sie genehmigen. Fragen Sie zum Beispiel: „Setze den Anteil von BL-12 an PRJ-5 für 2026 auf 30 %.“ Kad verknüpft eine Budgetzeile mit einem Projekt oder einer Anfrage über die anderen Verknüpfungen des Datensatzes (siehe unten). Das Budget einfrieren oder neu einfrieren, erfasste Kosten ändern oder löschen, die Mitglieder ankreuzen, die eine Zeile abdeckt, und die Tageskosten bleiben im Reiter **Kosten**. Über MCP verbundene Assistenten lesen nur.

Summen kommen von Kadratis. Eine Liste von Budgetzeilen oder Verträgen enthält die Summe aller passenden Datensätze über alle Seiten hinweg, und die Summe der aufgelisteten Datensätze. Kad nennt eine der beiden oder lässt Kadratis eine Summe bilden. Fragen Sie nach den zehn größten Zeilen und ihrer Summe, nennt Kad die Summe dieser zehn Zeilen. Wenn Ihr Datenzugriff auf bestimmte Unternehmen oder Kostenstellen beschränkt ist, sagt Kad, dass seine Anzahlen und Summen Ihren Zugriff abdecken, und stellt sie nicht als Summe des Arbeitsbereichs dar.

Wenn Kad einen Filterwert versucht, den ein Feld nicht annimmt, etwa „aktiv“ für den Status einer Anwendung (der „aktiviert“ oder „deaktiviert“ ist), lehnt Kadratis ihn ab und listet die zulässigen Werte auf. Kad sucht dann erneut mit dem richtigen Wert.

Wenn Sie eine Änderung verlangen, die Ihre Rolle nicht erlaubt, nennt Kad das fehlende Recht, zum Beispiel „Sie benötigen das Recht, Projekte zu ändern“. Ein Administrator fügt es Ihrer Rolle hinzu.

Bei den Werten der Listen der [IT-Landschaft-Einstellungen](it-ops-settings.md), etwa der Kategorie oder den Zugriffsmethoden einer Anwendung, dem Typ eines Servers, dem Protokoll einer Verbindung oder der Rolle eines Servers in einer Bereitstellung, nimmt Kad den auf dem Bildschirm angezeigten Namen auf Englisch, Französisch, Deutsch oder Spanisch oder den Code an. Einen Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, lehnt Kad ab, außer der Datensatz hat ihn bereits, wie seine Seite. Einen unbekannten Wert lehnt Kad ebenfalls ab und listet die zulässigen Werte auf.

Kad nimmt nur die Änderungen vor, die Ihre Bildschirme Ihnen erlauben, an den Datensätzen, die Sie dort erreichen. Mit dem Recht, an Projekten mitzuwirken, können Sie Kad den Zweck eines Projekts und seine Verknüpfungen mit Anwendungen, Assets, Budgetzeilen und Geschäftsprozessen ändern lassen. Das Recht, an Anträgen mitzuwirken, deckt dieselben Verknüpfungen bei Anträgen ab. Ein Business Contributor nimmt diese Änderungen nur an den Projekten und Anträgen vor, an denen er beteiligt ist. Um einen Datensatz zu verknüpfen, brauchen Sie das Recht, sein Modul zu lesen, für einen Geschäftsprozess die Stufe Mitglied für die Geschäftsprozesse. Um ein Projekt umzubenennen oder seine anderen Felder zu ändern, brauchen Sie das Recht, Projekte zu ändern, wie auf der Projektseite. Wenn Kad eine Verknüpfung hinzufügt oder entfernt, etwa einen Kontakt, eine Anwendung oder einen Weblink, zeigt der Tab **Verlauf** jedes betroffenen Datensatzes die Änderung so, wie wenn Sie sie auf dem Bildschirm vornehmen, mit Kad für Sie als Urheber.

Mit der Stufe Mitwirkender für Vorfälle erfasst Kad einen Vorfall, ändert seine Felder, setzt seinen Status bis Geschlossen voran, fügt Notizen zum Journal hinzu und verknüpft Assets, Anwendungen und Technologien. Mit der Stufe Mitglied für Aufgaben legt es eine Folgeaufgabe zu einem Vorfall an. Mit der Stufe Administrator für Vorfälle öffnet es einen Vorfall wieder oder bricht ihn ab, mit einem Grund, und schaltet seine Beschränkung ein oder aus. Das Schließen friert den Vorfall ein. Gelöscht wird er auf seinem Bildschirm. Siehe [Den Assistenten fragen](incidents.md#den-assistenten-fragen).

Mit der Stufe Mitglied für Wissen erstellt Kad ein Dokument, ändert seinen Text und seine Eigenschaften, verknüpft es mit Datensätzen und veröffentlicht es. Bei einem veröffentlichten Dokument wartet eine Änderung von Titel, Zusammenfassung oder Text in den nicht veröffentlichten Änderungen: Der veröffentlichte Text bleibt gleich, bis Sie das Dokument veröffentlichen oder seine Veröffentlichung durch Kad genehmigen. Siehe [Wissen](knowledge.md).

Mit der Stufe Mitglied für die Infrastruktur legt Kad eine Technologie an, übernimmt sie aus dem Kadratis-Katalog, legt sie anhand eines auf CVE.org veröffentlichten Namens an oder vervollständigt eine von Hand erfasste Technologie, indem es sie mit ihrem Produkt aus dem Katalog oder von CVE.org verknüpft. Für einen Katalogeintrag, der schon unter Ihren Technologien steht, auch umbenannt, bereitet Kad keine zweite Technologie vor: Es nennt Ihre Technologie mit ihrer Referenz und ihrem aktuellen Namen und bietet an, sie zu öffnen oder zu ändern. Es ändert ihre Felder, fügt Versionen hinzu und ändert deren Daten, verknüpft sie mit Anwendungen und Servern, verschiebt die Verknüpfungen einer erfassten Version auf die Katalogversion, fügt ihre Verantwortlichen, Support-Kontakte und Weblinks hinzu oder entfernt sie und schaltet ihre Schwachstellenwarnungen ein oder aus, für die ganze Technologie oder für eine Version. Eine Anwendung zu verknüpfen erfordert zusätzlich das Recht, Anwendungen zu lesen. Einen Support-Kontakt hinzuzufügen erfordert das Recht, Kontakte zu lesen. Bitten Sie Kad, eine Änderung aus der Konversation rückgängig zu machen: Es bereitet eine Vorschau vor, die den vorherigen Stand wiederherstellt. Das Anlegen oder Übernehmen einer Technologie und das Verschieben von Verknüpfungen auf eine Katalogversion lassen sich nicht rückgängig machen, und eine dabei hinzugefügte Version bleibt. Das Löschen einer Technologie oder einer Version, Anhänge, Schwachstellenkennungen und der erneute Abgleich der Schwachstellen (**Aktualisieren**) bleiben auf den Bildschirmen. Siehe [Den Assistenten fragen](technologies.md#den-assistenten-fragen).

Kad liest auch die [Dienstprogramme](utilities.md) und die [verfolgte Software](applications.md#tracked-software) der Anwendungen und legt mit Ihrer Genehmigung ein Dienstprogramm an, ändert oder löscht es, verknüpft ein Dienstprogramm mit seinem Produkt, ändert den Typ eines Eintrags, wählt die verfolgte Software einer Anwendung und führt eine Technologie oder ein Dienstprogramm, das dasselbe Produkt ist, mit ihr zusammen. Tragen eine Anwendung und eine Technologie denselben Namen, fragt es, welche gemeint ist. Drei dieser Änderungen lassen sich nicht rückgängig machen: wenn eine Anwendung ihre verfolgte Software verlässt, eine Zusammenführung und wenn eine Anwendung zu einer Technologie oder einem Dienstprogramm wird.

Mit derselben Stufe ändert Kad, wenn Schwachstellen verfolgt werden, den Status von Schwachstellen auf **Zu prüfen**, **Behandelt** oder **Nicht betroffen**, mit einer Notiz, wenn Sie eine angeben. Nennen Sie eine CVE, um alle ihre Zeilen zu ändern, fügen Sie eine Technologie oder eine Technologie und eine Version hinzu, um einzugrenzen, oder beschreiben Sie die Zeilen mit den Filtern der Seite. Eine Änderung umfasst höchstens 5.000 Zeilen, wie auf der Seite. Die Vorschau sagt, wie viele Zeilen und CVE sich ändern. **Akzeptiert** ist kein Status: Kad bietet **Behandelt** mit einer Notiz an, oder **Nicht betroffen**. Bitten Sie Kad, die Änderung in der Konversation rückgängig zu machen. Fragen Sie zum Beispiel: „Setze CVE-2024-3094 auf TEC-3 auf nicht betroffen, das Paket ist nicht installiert“. Siehe [Den Assistenten fragen](vulnerabilities.md#den-assistenten-fragen).

Mit der Stufe **Mitglied** für Anwendungen können Sie Kad bitten, [Instanzen](interfaces.md#instances) und ihre Flüsse hinzuzufügen, zu ändern oder zu entfernen. Sie können eine Instanz in eine andere Umgebung verschieben und dabei ihre Bereitstellungen beibehalten. Die Vorschau zeigt, welche Zuordnungsregeln nun gelten oder entfallen und wo die Umgebungen voneinander abweichen.

Mit derselben Stufe fügt Kad einer Schnittstelle einen [Job](interfaces.md#jobs) hinzu, ändert oder entfernt ihn und verknüpft eine Nachricht oder hebt ihre Verknüpfung auf. Die Änderung eines Jobs gilt für alle Schnittstellen, die ihn verwenden, und die Vorschau nennt sie. Kad kann diese Änderungen nicht rückgängig machen: Verlangen Sie eine neue.

Geben Sie bei einer Routenänderung an, wie Kad mit den Zuordnungsregeln für die bisherigen Flüsse verfahren soll. Prüfen Sie auf der Genehmigungskarte, was entfernt wird. Über MCP angebundene Assistenten haben nur Lesezugriff.

Wenn Kad eine Budgetzeile anlegt, fragt es, ob die Zeile OPEX oder CAPEX ist, falls Sie es nicht gesagt haben. Den Typ einer bestehenden Zeile ändert es nicht: Verwenden Sie **Typ ändern...** im Arbeitsbereich der Zeile (siehe [Typ ändern](budget-lines.md#typ-andern)). Kad setzt den Vertrag nur bei OPEX-Zeilen. Eine CAPEX-Zeile erreicht ihre Verträge über die Verknüpfungen ihres Reiters **Verknüpfungen**.

Kad schreibt nur Gesamtbeträge. Wenn das Konto einer Zeile eine Erfassung nach Menge und Preis erwartet, warnen seine Vorschauen zum Budget vor der Genehmigung unter **Zu prüfen**, dass die Zeile danach zu prüfen ist: bei den Beträgen einer Zeile, einer neuen Zeile mit Beträgen, einem Wechsel des Kontos oder des Endes der Gültigkeit und einer Änderung in großer Zahl. Erwartet das Konto auch Einheiten, nennt die Warnung sie. Ein Wechsel des Kontos warnt auch bei einer Spalte, die aus Berechnungszeilen aufgebaut ist, von denen keine in diesen Einheiten ist. Ergänzen Sie die Zeilen unter Menge und Preis im Tab **Budget** der Zeile. Siehe [Wenn das Konto eine Erfassung nach Menge und Preis erwartet](budget-lines.md#quantity-and-price-expected).

### Datensätze in großer Zahl ändern { #changing-records-in-bulk }

Kad ändert ein Feld auf vielen Budgetzeilen oder Anwendungen auf einmal, wie **Auswahl ändern** in der Liste. Dafür braucht es dasselbe Recht: die Stufe Mitglied für das Budget oder für die Anwendungen. Benennen Sie die Datensätze mit einem Filter der Liste, etwa einem Lieferanten oder einer Kostenstelle, oder mit ihren Referenzen (`BL-3`, `APP-7`). Verwenden Sie in einer Anfrage das eine oder das andere. Zwei Datensätze, die denselben Wert erhalten, genügen: Kad erstellt eine einzige Vorschau für die ganze Änderung. Ein Filter nimmt die aktivierten Datensätze, es sei denn, er nennt einen Status. Anwendungen außer Betrieb bleiben außen vor, es sei denn, er nennt einen Lebenszyklus.

- Bei Budgetzeilen: die Kostenstelle, das Konto, das zahlende Unternehmen, den Lieferanten, den IT-Verantwortlichen, den Fachverantwortlichen, Run oder Build oder den Wert einer Dimension.
- Bei Anwendungen: die Fachverantwortlichen oder die IT-Verantwortlichen (die genannten Personen ersetzen die der Rolle), die Kategorie, den Lebenszyklus, die Geschäftskritikalität oder die Cyberkritikalität.

Fragen Sie zum Beispiel: „Setze die Zeilen des Lieferanten Acme auf die Kostenstelle IT-01“ oder „Mach Claire Martin zur IT-Verantwortlichen von APP-3 und APP-7“.

Die Vorschau zeigt die betroffenen Datensätze, das Feld und seinen neuen Wert, wie viele Datensätze geändert werden, wie viele diesen Wert bereits haben und wie viele abgelehnt werden, jeweils mit dem Grund. Bei Budgetzeilen nennt sie auch, wie viele Zeilen in der Spalte **Zu prüfen** erscheinen werden, zum Beispiel „Zu prüfen: 3“, und nennt es nach der Genehmigung erneut. Sie listet jeden Datensatz, den sie ändert, bis zu 200: seine Referenz, die den Datensatz öffnet, seinen Namen, seinen Wert vorher und seinen Wert nachher. Bei mehr als zehn Datensätzen zeigt der Link unter der Liste die übrigen. Datensätze, die Sie nicht ändern dürfen, stehen nicht in der Liste: Die Vorschau zählt sie mit dem Grund.

Jeder Datensatz der Liste hat ein Kästchen. Entfernen Sie das Häkchen, um den Datensatz auszuschließen. Der Datensatz bleibt in der Liste, und Sie können ihn wieder ankreuzen. Die Zählung über der Liste folgt jeder Änderung, etwa „2 von 3 behalten“. Sind seit der Vorschau weitere Datensätze in die Auswahl gekommen und würde sie mehr als 200 auflisten, wirken die Kästchen nicht mehr: Bitten Sie Kad um eine neue Vorschau. **Genehmigen** wendet die Änderung auf die behaltenen Datensätze an. Sind alle Datensätze ausgeschlossen, gibt es nichts zu genehmigen, und die Vorschau sagt es.

Bei mehr als 200 Datensätzen gibt die Vorschau die Zahl und die ersten Datensätze mit ihrer Referenz an, ohne Kästchen. Kad bietet an, die Auswahl einzugrenzen.

Nach der Genehmigung bleibt die Liste in der Vorschau und kennzeichnet jeden Datensatz als **Geändert**, **Nicht geändert** oder **Ausgeschlossen**. Eine Änderung lässt sich nicht rückgängig machen. Der Tab **Verlauf** jedes Datensatzes zeigt sie als von Kad für Sie vorgenommen.

Kad lehnt eine Änderung ab:

- Wenn die Anfrage keine Datensätze benennt oder einen Filter und Referenzen zusammen nennt
- Wenn es den genannten Wert oder die genannte Person nicht findet
- Über 5.000 Datensätze. Grenzen Sie den Filter ein
- Die das Konto, das zahlende Unternehmen, eine Pflichtdimension, die Kategorie oder den Lebenszyklus leeren würde

Ändert sich die Liste zwischen der Vorschau und Ihrer Genehmigung, schlägt die Vorschau fehl, und nichts wird geändert. Das gilt auch für einen Datensatz, der nicht in der Liste steht und den die Änderung inzwischen ändern würde. Bitten Sie Kad um eine neue. Solange ein anderer Budgetvorgang läuft, bleibt die Vorschau offen: Genehmigen Sie sie erneut, sobald dieser Vorgang beendet ist. Über MCP verbundene Assistenten lesen nur.

### Einen Datensatz löschen { #deleting-a-record }

Kad löscht einen Datensatz nach dem anderen: eine Aufgabe, einen Kontakt, einen Standort, ein Dokument, eine Budgetzeile (OPEX oder CAPEX), eine Verbindung oder eine Schnittstelle. Jede Löschung kommt als Vorschau, die Sie genehmigen. Eine Löschung lässt sich nicht rückgängig machen.

Die Vorschau listet, was mit dem Datensatz gelöscht wird, etwa Kommentare, Zeiteinträge, Anhänge, Versionen und Verknüpfungen. Sie nennt nur, was Sie lesen dürfen, und zählt den Rest zu den anderen Verknüpfungen. Ändert sich der Datensatz zwischen der Vorschau und Ihrer Genehmigung, lehnt Kadratis die Löschung ab. Bitten Sie Kad erneut darum, um eine neue Vorschau zu erhalten.

In einer Unterhaltung wartet immer nur eine Löschung auf Genehmigung. Wenn Sie mehrere Datensätze löschen lassen, bereitet Kad sie nacheinander vor.

Kad braucht die Stufe, die der Bildschirm verlangt:

| Datensatz | Stufe |
|---|---|
| Aufgabe | Administrator der Aufgaben |
| Kontakt | Administrator der Kontakte |
| Standort | Mitglied der Standorte |
| Dokument | Wissens-Administrator, mit dem Recht, in seine Bibliothek zu schreiben |
| Budgetzeile | Administrator des Budgets |
| Verbindung | Mitglied der Infrastruktur |
| [Dienstprogramm](utilities.md) | Administrator der Infrastruktur |
| Schnittstelle | Administrator der Anwendungen |

Wenn Ihr Datenzugriff auf bestimmte Unternehmen oder Kostenstellen beschränkt ist, löscht Kad weder Kontakte noch Budgetzeilen, wie die Bildschirme.

Kad lehnt ab, was die Bildschirme ablehnen:

- Eine Aufgabe, die eine Anfrage als ihren Ursprung nennt
- Eine Budgetzeile mit Beträgen in einer eingefrorenen Spalte
- Eine Schnittstelle mit Instanzen, außer Sie verlangen, diese mit ihr zu löschen
- Ein Dokument, das in einen Datensatz eingebettet ist. Es wird mit seinem Datensatz gelöscht.

Andere Datensätze, etwa Anwendungen, Assets, Verträge, Projekte, Anfragen, Vorfälle und Technologien, werden auf ihren Bildschirmen gelöscht. Kad sagt das und nennt den Bildschirm. Über MCP verbundene Assistenten lesen nur.

### Was Kad nicht liest { #what-plaid-does-not-read }

Kad liest nicht:

- Das Audit-Protokoll (**Administration › Audit-Protokoll**)
- KI-Agenten

Berührt eine Frage einen dieser Bereiche, sagt Kad, dass es ihn nicht lesen kann, und nennt die Seite, die ihn zeigt, so wie Ihre Menüs sie in der Sprache Ihres Profils nennen. Eine Suche ohne Ergebnis teilt Kad mit, was es nicht durchsucht hat, damit die Antwort nicht behauptet, der Datensatz fehle. Dasselbe gilt für ein Feld: Der Kontext eines Datensatzes enthält seine wichtigsten Felder, und Kad liest den vollständigen Datensatz, bevor es sagt, dass ein Feld leer ist. Über MCP verbundene Assistenten erhalten dieselben Antworten.

## Artefakte und Vorschauen

Einige Antworten bringen zusätzliches Material mit, das nicht natürlich in den Chat-Verlauf passt. Kadratis nennt diese **Artefakte**.

Häufige Fälle:

- Ein langer Text- oder Markdown-Block, den Kad für Sie vorbereitet hat
- Eine nebeneinander angeordnete **Vorher/Nachher**-Gegenüberstellung eines Datensatzes, den Kad aktualisieren möchte
- Ein Entwurf für einen Import oder ein Änderungspaket, das Ihre Bestätigung erfordert

Artefakte öffnen sich in einem seitlichen Panel rechts im Arbeitsbereich. Das Panel lässt sich über die Registerkarten-Schaltfläche **Artefakte** am rechten Bildschirmrand ein- und ausblenden.

Das Panel öffnet sich automatisch, wenn:

- Eine lange Vorschau während einer gestreamten Antwort eintrifft
- Eine ausstehende Vorschau Ihre Entscheidung erfordert (diese öffnen das Panel immer, da Sie darauf reagieren müssen)

Bei ausstehenden Änderungsvorschauen bietet das Panel zwei Schaltflächen:

- **Genehmigen**: bestätigt die Änderung und lässt Kad sie anwenden
- **Ablehnen**: verwirft die Änderung. Kad teilt mit, dass die Änderung abgelehnt wurde, und bereitet nichts an ihrer Stelle vor. Wenn Ihre Anfrage mehrere Änderungen umfasste, fährt es mit den übrigen fort.

Wenn mehrere Vorschauen ausstehen, wirken **Alle genehmigen** und **Alle ablehnen** auf alle zugleich.

Eine Vorschau und die Nachricht, die Kad nach Ihrer Genehmigung oder Ablehnung schreibt, sind in der Sprache Ihres Profils (der Ihres Browsers, wenn Ihr Profil keine festlegt), mit den Feldnamen und Werten der Bildschirme. Eine Budgetzeile, die mit einem Betrag angefragt wird, kommt als eine einzige Vorschau: Eine Genehmigung legt die Zeile, ihre Budgetversion für das Jahr und den Betrag an.

Wenn Sie eine Änderung anfragen, die Kad nicht vornehmen kann, etwa ein Projekt löschen oder den Abgleich der Schwachstellen erneut starten, sagt es das und nennt den Bildschirm, auf dem Sie sie vornehmen können. Es bereitet keine andere Änderung an ihrer Stelle vor.

Nichts, was Kadratis-Daten verändert, wird stillschweigend angewendet. Die Vorschau ist die Kontrollinstanz.

## Nutzungsanzeigen

Über dem Eingabefeld zeigt eine kleine Anzeige, wie viel vom inkludierten Monatsvolumen noch bleibt:

- **Integrierte Nutzung**: Wenn Kad mit dem inklusiven Kadratis-Modell arbeitet und nicht mit einem der eigenen Modelle Ihrer Organisation, zeigt dies, wie viele Nachrichten im aktuellen Monat verbleiben und an welchem Datum das Kontingent zurückgesetzt wird. Ein Administrator hat dieses Modell zuvor bestätigt (siehe [Kad-Einstellungen](ai-settings.md#das-inklusive-kanap-modell-bestatigen)). Ist das Limit erreicht, wird das Eingabefeld deaktiviert und ein Hinweistext fordert Administratoren auf, auf ein eigenes Modell zu wechseln; siehe [KI-Modelle](ai-models.md).

Personen, die **Administration > Kad** öffnen können, sehen außerdem einen schmalen Balken unter dem Eingabefeld, sobald die Konversation mindestens einen Austausch enthält. **Verarbeitetes Volumen** zählt die Eingabe- und Ausgabe-Tokens aller Nachrichten dieser Konversation zusammen. Jede Frage sendet die früheren Nachrichten erneut, daher wächst das Volumen schneller als die Zahl der Durchgänge. **Kontext der letzten Anfrage** ist die Eingabe der letzten Frage. Der Balken zeigt außerdem die Eingabe-Tokens und die Ausgabe-Tokens der Konversation.

## Tipps

- **Präfixe für Präzision nutzen**: `@T-`, `@DOC-`, `@PRJ-`, `@REQ-`, `@INC-`, `@TEC-`, `@COMP-`, `@DEPT-`, `@SUP-`, `@CTCT-` sind direkt nativen Kadratis-Referenzen zugeordnet. Sie sind der schnellste Weg, Kad auf einen bestimmten Datensatz zu lenken, und sie überstehen Kopieren und Einfügen, weil sie identisch mit dem aussehen, was Sie an anderer Stelle in der Anwendung sehen.
- **Auch Verträge**: `@CTR-` weist Kad auf dieselbe Weise auf einen Vertrag hin, zum Beispiel `@CTR-5`.
- **Pro Thema eine neue Konversation beginnen**: Wenn Sie unzusammenhängende Fragen in getrennten Konversationen halten, bleibt das Kontextfenster kleiner, die Antworten kommen schneller und die Token-Kosten sinken. Die Konversationsliste ist nach Datum gruppiert, sodass Sie sie leicht wiederfinden.
- **Bewusst genehmigen und ablehnen**: Vorschauen sind das Einzige, was zwischen Kad und Ihren Live-Daten steht. Nehmen Sie sich die zusätzliche Sekunde, um die Gegenüberstellung zu lesen, bevor Sie auf **Genehmigen** klicken.
- **Stoppen statt warten**: Wenn Kad mitten im Stream in die falsche Richtung läuft, drücken Sie die **Stopp**-Schaltfläche, statt auf das Ende zu warten. Sie sparen Tokens, und Ihre Anschlussnachricht kann den Kurs korrigieren.
- **Bilder direkt ablegen**: Einen Screenshot auf das Eingabefeld zu ziehen ist schneller als der Dateiauswahldialog, und das Einfügen aus der Zwischenablage funktioniert ebenfalls. Nutzen Sie das, wenn Sie ein UI-Problem beschreiben oder Kad bitten, ein Diagramm zu lesen.
