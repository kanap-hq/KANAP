# Portfolio-Projekte

Portfolio-Projekte sind die Ausführungs-Arbeitsbereiche für genehmigte Initiativen. Hier wird die Lieferung geplant, der Fortschritt verfolgt, die Arbeitslast gemessen, Aufgaben koordiniert und projektspezifisches Wissen mit dem Rest von Kadratis verbunden.

Projekte stammen normalerweise aus genehmigten Anfragen, können aber auch direkt als **Schnellstart**- oder **Legacy**-Projekte erstellt werden, wenn die Anfragephase nicht Teil des Prozesses ist.

Für portfolio-weite Sequenzierung und Roadmap-Arbeit verwenden Sie [Portfolio-Planung](portfolio-planning.md). Der Projekte-Bereich ist für die Durchführung der Arbeit, sobald ein Projekt existiert.

## Wo Sie es finden

- Modul: **Portfolio**
- Pfad: **Portfolio > Projekte**

## Berechtigungen

- `portfolio_projects:reader`: die Liste öffnen und Projekt-Arbeitsbereiche anzeigen
- `portfolio_projects:contributor`: das verwaltete Dokument **Zweck** aktualisieren, die geplanten Termine ändern, Zeit auf dem Projekt erfassen (Projekt-Overhead-Einträge und Einträge auf Projektaufgaben) und im Reiter **Beziehungen** verknüpfte Datensätze, Links und Dateien pflegen (Abhängigkeiten erfordern `portfolio_projects:member`)
- `portfolio_projects:member`: Projekte erstellen und Projektdaten, Status, Team, Beziehungen, Zeitleiste, Aufwand, Aufgaben, Bewertung, Kommentare und Entscheidungen verwalten
- `portfolio_projects:admin`: enthält die Member-Funktionen und kann auch importieren und exportieren, Prioritäts-Überschreibungen speichern und Projekt-Overhead-Zeiteinträge anderer Benutzer pflegen
- `portfolio_costs:reader`: den Reiter [Kosten](#costs) der Projekte sehen, die Sie öffnen können
- `portfolio_costs:member`: den Anteil der Budgetzeilen, die von ihnen abgedeckten Mitglieder und die erfassten Kosten im Reiter **Kosten** festlegen und das Budget eines laufenden Projekts einfrieren. Eine Budgetzeile dort zu verknüpfen und die Verknüpfung zu lösen, erfordert zusätzlich `budget:reader`
- `portfolio_costs:admin`: zusätzlich das Budget eines Projekts neu einfrieren
- Die Anzeige von Wissen erfordert auch Zugriff auf Wissen
- Das Erstellen oder Verknüpfen von eigenständigem Wissen erfordert auch eine Wissens-Erstellungsrolle

Wenn Projekte nicht in der Navigation erscheint, fragen Sie einen Administrator nach Zugriff.

## Arbeiten mit der Liste

Die Projektliste ist darauf ausgelegt, zwei Fragen schnell zu beantworten: „Worauf sollte ich achten?" und „Was bewegt sich?"

**Bereichsauswahl**

- **Meine Projekte** zeigt Projekte, in denen Sie ausdrücklich als Sponsor, Leiter oder Mitwirkender beteiligt sind
- **Projekte meines Teams** erweitert diese Ansicht auf Projekte, die Mitglieder Ihres Portfolio-Teams einbeziehen
- **Alle Projekte** entfernt den Beteiligungsfilter
- Wenn Sie keinem Portfolio-Team zugewiesen sind, ist der Team-Bereich nicht verfügbar
- Die Liste öffnet sich mit **Alle Projekte**. Ihre Bereichswahl wird gespeichert, sodass die Liste so zurückkommt, wie Sie sie verlassen haben

**Standardspalten**

| Spalte | Was sie zeigt |
|--------|---------------|
| **#** | Referenznummer (z. B. PRJ-42). Klicken zum Öffnen des Arbeitsbereichs |
| **Projektname** | Der Projektname |
| **Priorität** | Berechneter Prioritätswert |
| **Status** | Aktueller Ausführungszustand mit einem farbigen Punkt |
| **Herkunft** | Anfrage, Schnellstart oder Legacy |
| **Fortschritt** | Ausführungsfortschritt als Balken |
| **Quelle** | Portfolio-Quellklassifizierung |
| **Kategorie** | Portfolio-Kategorie |
| **Stream** | Portfolio-Stream |
| **Unternehmen** | Unternehmensklassifizierung |
| **Start** | Geplantes Startdatum |
| **Ende** | Geplantes Enddatum. Es darf nicht vor dem Start liegen, weder beim Projekt noch bei seinen Phasen |
| **Erstellt** | Erstellungsdatum |

**Zusätzliche Spalten** (standardmäßig ausgeblendet):

- **Zuletzt geändert**: Wann das Projekt zuletzt aktualisiert wurde

**Standardverhalten**

- Projekte werden nach Prioritätswert sortiert, es sei denn, Sie ändern die Sortierung
- Projekte im Status **Erledigt** sind standardmäßig ausgeblendet
- Die Suche funktioniert über Textinhalt
- Filter für Status, Herkunft, Quelle, Kategorie, Stream und Unternehmen sind direkt im Raster verfügbar

**Massenverwaltung**

- **Neues Projekt** ist mit `portfolio_projects:member` verfügbar
- **Importieren** und **Exportieren** sind für Administratoren verfügbar

Das Öffnen eines Projekts aus der Liste bewahrt den aktuellen Listenkontext. Der Projekt-Arbeitsbereich verwendet denselben Kontext für die **Vorherige**- und **Nächste**-Navigation, sodass Sie einen gefilterten Satz überprüfen können, ohne Ihren Platz zu verlieren.

## Ein Projekt erstellen { #creating-a-project }

Die direkte Projekterstellung ist für Arbeit gedacht, die ohne separate Anfragenaufzeichnung in die Ausführung gehen soll.

1. Klicken Sie auf **Neues Projekt**. Die Seite des Projekts öffnet sich auf **Zusammenfassung** mit einem leeren Titel in der Kopfzeile. Der Rest der Seite ist abgeblendet.
2. Geben Sie den Namen des Projekts ein.
3. Drücken Sie die Eingabe- oder Tabulatortaste, oder klicken Sie auf **Erstellen**. Kadratis erstellt das Projekt sofort, mit der Herkunft **Fast-track**. Seine Referenz (`PRJ-12`) erscheint und alle Reiter öffnen sich.

Füllen Sie dann den Eigenschaftenbereich und den **Zweck** aus. Der Name wird nur in der Kopfzeile bearbeitet. Escape im Titel, ein Klick auf **Abbrechen** oder das Verlassen der Seite erstellt nichts, auch wenn Sie schon einen Namen eingegeben haben.

Ein so erstelltes Projekt kann im Eigenschaftenbereich zwischen **Fast-track** und **Altbestand** wechseln. Ein aus einer Anfrage umgewandeltes Projekt behält die Herkunft **Anfrage** und seine Quellverknüpfung.

Verwenden Sie **Fast-track** für Arbeit, die wirklich direkt in die Lieferung eingeführt wird. Verwenden Sie **Altbestand** für Arbeit, die bereits außerhalb der normalen Erfassungshistorie existiert. Diese Unterscheidung wirkt sich auf die Berichterstattung aus und macht spätere Portfolio-Analysen weitaus weniger verwirrend.

### Erstellen oder abbrechen { #cancelling-a-creation }

Solange das Projekt erstellt wird, zeigt seine Kopfzeile **Erstellen** und **Abbrechen**. Beide bleiben, bis Sie das Projekt verlassen. **Strg+S** wirkt wie die angezeigte Schaltfläche.

- **Erstellen** wirkt wie die Eingabetaste: Es erstellt das Projekt und lässt es geöffnet, mit seiner Referenz. Bei leerem Titel verlangt der Titel einen
- Sobald das Projekt erstellt ist, wird **Erstellen** zu **Fertig**. **Fertig** speichert, was Sie gerade eingeben, und bringt Sie dorthin zurück, wo Sie begonnen haben: zur Liste oder zum vorherigen Bildschirm
- **Abbrechen** schließt, ohne etwas zu behalten. Ein bereits erstelltes Projekt wird gelöscht. Wenn Sie mehr als den Namen eingegeben haben, nennt eine Bestätigung, was gelöscht wird. Sie können Ihre eigene Erstellung auch ohne jedes Löschrecht abbrechen
- Sobald eine andere Person etwas daran geändert oder kommentiert hat oder ein anderer Datensatz damit verknüpft ist, wird **Abbrechen** abgelehnt: Setzen Sie stattdessen seinen Status auf **Abgebrochen**

Nur mit **Abbrechen** lässt sich ein Projekt löschen. Sobald Sie das Projekt verlassen, bleibt es bestehen: Setzen Sie seinen Status auf **Abgebrochen**, wenn es nicht zustande kommt. Ein mit einer Anfrage verknüpftes Projekt kann nicht gelöscht werden. Die Referenz eines abgebrochenen Projekts wird nicht wiederverwendet.

## Mentales Modell des Arbeitsbereichs

Der Projekt-Arbeitsbereich hat zwei Schichten:

- Den **Hauptinhaltsbereich** für die operativen Reiter: **Zusammenfassung**, **Aufgaben**, **Zeitstrahl**, **Aufwand**, **Kosten** (mit dem Recht Portfolio-Kosten), **Bewertung**, **Beziehungen**, **Wissen** und **Verlauf** (die Änderungen am Projekt, siehe [Verlauf der Datensätze](record-history.md))
- Einen persistenten **Eigenschaftenbereich** am rechten Rand für Kerneigenschaften, Teamzuweisung und Quell-Anfragen

Öffnen oder schließen Sie den Eigenschaftenbereich mit der vertikalen Registerkarte am rechten Rand.

Bei vorhandenen Projekten werden Änderungen im Eigenschaftenbereich sofort gespeichert. Der Hauptreiterinhalt folgt dem üblichen **Speichern**- / **Zurücksetzen**-Workflow, wenn dieser Reiter Entwurfsänderungen enthält. Wenn Sie Reiter wechseln oder zum vorherigen oder nächsten Projekt mit ungespeicherten Arbeitsbereichsänderungen wechseln, fragt Kadratis, ob zuerst gespeichert werden soll.

## Kopfzeile und Metadaten

Die Arbeitsbereichs-Kopfzeile ist eine Steuerungsleiste, keine Dekoration.

- Ein kopierbarer **PRJ-...**-Referenz-Chip
- Der Projekttitel (klicken zum Bearbeiten, wenn Sie Verwaltungsrechte haben)
- Eine kompakte Metadatenzeile: **Status**, **Bewertung**, **Fortschritt**, **IT-Leiter**, **Geplantes Ende** und **Herkunft** (oder die Quell-Anfragen-Referenz für Projekte mit Anfragenherkunft)
- **Vorherige** und **Nächste** bewegen sich durch das aktuelle Listenergebnis, nicht durch jedes Projekt im System
- Das Roadmap-Symbol öffnet **Planung** mit diesem Projekt in der Roadmap ausgewählt und seinem Bereich „Warum dieses Datum“ geöffnet. Es erscheint, wenn Sie die Planung und die Projekte lesen dürfen, für ein Projekt, das weder abgeschlossen noch abgebrochen ist
- **Teilen** sendet die aktuelle Projekt-URL per E-Mail mit einer optionalen Nachricht
- **Erstellen** (dann **Fertig**) und **Abbrechen**, solange das Projekt erstellt wird. Siehe [Erstellen oder abbrechen](#cancelling-a-creation)

Das Senden eines Links gewährt keinen Zugriff. Es teilt nur den Standort. Berechtigungen bleiben genau so, wie sie vor dem Versenden der E-Mail waren.

Das Ändern des Status aus der Metadatenleiste öffnet einen Statusänderungs-Dialog, sodass der Übergang ordnungsgemäß aufgezeichnet werden kann. Hier können Sie die Änderung als formale Entscheidung protokollieren, Kontext erfassen und die Begründung mit dem Übergang speichern, anstatt sie im Flurgespräch verschwinden zu lassen.

Der Workflow ist absichtlich kontrolliert:

- **Warteliste** kann zu **Geplant**, **Pausiert** oder **Abgebrochen** wechseln
- **Geplant** kann zu **In Bearbeitung**, **Pausiert** oder **Abgebrochen** wechseln
- **In Bearbeitung** kann zu **Im Test**, **Erledigt**, **Pausiert** oder **Abgebrochen** wechseln
- **Im Test** kann zurück zu **In Bearbeitung** oder vorwärts zu **Erledigt**, **Pausiert** oder **Abgebrochen** wechseln
- **Pausiert** kann zu **Warteliste**, **Geplant** oder **In Bearbeitung** zurückkehren oder **Abgebrochen** werden
- **Erledigt** und **Abgebrochen** sind Endzustände

## Eigenschaftenbereich

Behandeln Sie den Eigenschaftenbereich als die persistente Identitätskarte des Projekts. Er ist in drei Gruppen gegliedert.

### Kerneigenschaften

- Status
- Herkunft: **Fast-track** oder **Altbestand** für ein direkt erstelltes Projekt. Ein aus einer Anfrage umgewandeltes Projekt behält die Herkunft **Anfrage**
- Quelle, Kategorie, Stream
- Unternehmen, Abteilung

Diese Felder treiben Berichterstattung, Filterung und den standardmäßigen Portfolio-Kontext an. Klassifizierungswahlen sind besonders wichtig, weil sie beeinflussen, wo das Projekt in der portfolio-übergreifenden Analyse erscheint.

Die Daten des Projekts stehen im Reiter [Zeitstrahl](#timeline), seine **Teamarbeit** im Reiter [Aufwand](#effort).

Ein Stream gehört zu seiner Kategorie und eine Abteilung zu ihrem Unternehmen, auf dieser Seite, in Importen und mit Kad: Ein allein angegebener Stream bringt seine Kategorie mit, und ein Stream einer anderen Kategorie wird abgelehnt, ebenso eine Abteilung eines anderen Unternehmens. Wird nur die Kategorie geändert, wird ein Stream einer anderen Kategorie geleert, und wird nur das Unternehmen geändert, wird eine Abteilung eines anderen Unternehmens geleert.

### Team

Die Teamzuweisung liegt im Eigenschaftenbereich, sodass sie verfügbar bleibt, während Sie an Zeitplan, Aufwand oder Aufgaben arbeiten.

- **Fachbereichssponsor** / **IT-Sponsor** erfassen die Verantwortlichkeit auf Führungsebene
- **Fachbereichsleiter** / **IT-Leiter** identifizieren die tägliche Führung
- **Fachbereichs-Mitwirkende** / **IT-Mitwirkende** definieren das breitere Arbeitsteam

Diese Zuweisungen tun mehr, als Felder auszufüllen:

- sie bestimmen, was in **Meine Projekte** und **Projekte meines Teams** erscheint
- sie speisen den Projektkontext in Zusammenfassung und Berichterstattung ein
- sie definieren, wer für die Aufwandszuweisung im Reiter **Aufwand** verfügbar ist

Wenn Leiter und Mitwirkende falsch sind, ist auch Ihre Aufwandsplanung falsch.

### Quell-Anfragen

Eine schreibgeschützte Liste der Anfragenaufzeichnungen, die das Projekt erzeugt haben. Klicken Sie auf einen Eintrag, um zum Quell-Anfragen-Arbeitsbereich zu navigieren.

Dieselben Anfragen erscheinen auch im Reiter **Beziehungen**, zusammen mit den Abhängigkeiten, den verknüpften Budgetzeilen, Anwendungen, Assets, Technologien und Geschäftsprozessen sowie den Links und Dateien des Projekts.

## Zusammenfassung

Der Reiter **Zusammenfassung** ist das Cockpit des Projekts. Er soll den aktuellen Zustand des Projekts in einem Durchgang beantworten, nicht jedes Feld im Eigenschaftenbereich duplizieren.

### Zweck

Der Bereich **Zweck** ist ein verwaltetes Projektdokument, kein einfaches Notizfeld.

- Verwenden Sie ihn für die narrative Kurzbeschreibung des Projekts: Absicht, erwartetes Ergebnis, Umfangsgrenzen und jeden Rahmen, der mit dem Projekt reisen sollte
- Zweck-Änderungen folgen dem **Speichern**- / **Zurücksetzen**-Fluss des Arbeitsbereichs
- Mitwirkende können den Zweck aktualisieren, auch wenn sie den Rest des Projekts nicht verwalten können

Diese Aufteilung ist absichtlich. Sie erlaubt die narrative Verantwortlichkeit breiter zu sein als die strukturelle Projektverwaltung.

Der Zweck-Editor enthält Dokumentimport und -export:

- **Importieren** akzeptiert eine `.docx`-Datei und konvertiert sie in das interne Markdown-Format. Wenn der Zweck bereits Inhalt hat, fragt Kadratis vor dem Ersetzen um Bestätigung.
- **Exportieren** ermöglicht es Ihnen, den aktuellen Zweck als PDF, DOCX oder ODT herunterzuladen.

Diese Werkzeuge sind nützlich, wenn ein Projekt-Brief in Word entsteht oder wenn Stakeholder eine formatierte Kopie außerhalb von Kadratis benötigen.

Das verwaltete Zweck-Dokument unterscheidet sich vom Reiter **Wissen**:

- **Zweck** ist der eingebettete, projektgesteuerte Brief
- **Wissen** ist für eigenständige Dokumente, die möglicherweise ihren eigenen Lebenszyklus, ihre eigene Wiederverwendung oder Beziehungen benötigen

### Aktivität

Unter Zweck enthält der Reiter Zusammenfassung den Projektaktivitäts-Stream: Kommentare für Diskussion, kontextbezogene Notizen und formale Entscheidungen.

Die Änderungen am Projekt stehen im Reiter **Verlauf**: Statuswechsel, Feldänderungen, Team- und Beziehungsänderungen, Änderungen am Dokument Zweck und der Erstellungseintrag (wer das Projekt erstellt hat und wann).

Benutzer mit `portfolio_projects:member` können Projektkommentare hinzufügen und bearbeiten. Kommentare können auch als formale Entscheidungen aufgezeichnet werden, mit einem Ergebnis und einer optionalen Statusänderung. Verwenden Sie das, wenn die Diskussion selbst den Verlauf des Projekts ändert.

Bilder können in Aktivitätskommentaren enthalten sein, wenn visuelle Beweise nützlich sind: Architekturskizzen, Screenshots oder Review-Beweise.

Verwenden Sie den Reiter **Verlauf**, wenn Sie wissen müssen, was sich geändert hat. Verwenden Sie die Kommentare, wenn Sie wissen müssen, warum.

## Aufgaben

Der Reiter **Aufgaben** ist die Ausführungswarteschlange des Projekts. Das Reiter-Badge zeigt die Anzahl der Projektaufgaben.

- hier erstellte Aufgaben werden automatisch mit dem Projekt verknüpft
- **Aufgabe hinzufügen** wird Personen angeboten, die Aufgaben erstellen (`tasks:member`) und zum Projekt beitragen (`portfolio_projects:contributor`). Ein Business Contributor trägt nur zu den Projekten bei, an denen er beteiligt ist.
- Aufgaben können auch aus einer Zeitleisten-Phase erstellt werden, was sie sowohl mit dem Projekt als auch mit der ausgewählten Phase verknüpft
- die Filter **Status** und **Phase** nehmen jeweils einen oder mehrere Werte an; **Aktiv (nicht erledigt)** oben in der Statusliste hakt die vier nicht abgeschlossenen Status auf einmal an
- der Reiter öffnet sich mit allen Status und allen Phasen

Dieser Reiter ist für die Verwaltung von projektbezogenen Aufgaben im Kontext, nicht für den Ersatz des vollständigen Aufgaben-Arbeitsbereichs. Das Öffnen einer Aufgabe führt Sie zu ihrem eigenen Arbeitsbereich, wo aufgabenspezifische Details und Zeiterfassung fortgesetzt werden.

Aus Projektsicht ist die wichtige Konsequenz folgende: Aufgabenstatus und Aufgabenzeit sind nicht isoliert. Sie fließen zurück in Zusammenfassung und Aufwand, sodass vernachlässigte Aufgaben das gesamte Projektbild weniger vertrauenswürdig machen.

## Zeitstrahl { #timeline }

Der Reiter **Zeitstrahl** ist der Ort, an dem die Lieferstruktur explizit wird.

### Zeitplan

Der obere Teil des Reiters zeichnet die Daten des Projekts auf einer Linie, über die Monate, die sie abdecken. Eine Legende darunter benennt jede Markierung.

- Der Balken zeigt das Projekt, wie es steht. Vor dem Start reicht er vom geplanten Start bis zum geplanten Ende. Nach dem Start ist sein bereits verlaufener Teil dunkel: vom tatsächlichen Start bis heute, oder bis zum tatsächlichen Ende, sobald das Projekt abgeschlossen ist. Der noch kommende Teil behält die Farbe des Geplanten, bis zum geplanten Ende.
- Nach der **Frist** ist der Balken schraffiert und die Raute der Frist gefüllt. Bewegen Sie den Mauszeiger über die Raute, um zu sehen, welches Datum die Zeitleiste mit der Frist vergleicht. Die Roadmap verwendet ihr berechnetes Ende, das vom geplanten Ende abweichen kann.
- Eine dünne Linie unter dem Balken zeigt die beim Start geplanten Daten (siehe unten).
- Eine Klammer markiert das Datum **Nicht vor**, eine senkrechte Linie den heutigen Tag.

Ein nicht gesetztes Datum zeichnet nichts. Zeigen Sie auf eine Markierung, um ihre Daten zu lesen.

Unter der Linie bearbeiten Sie **Geplanter Start**, **Geplantes Ende**, **Nicht vor** und **Frist**. **Nicht vor** ist der erste Tag, an dem das Projekt beginnen darf. **Frist** ist das Datum, bis zu dem es abgeschlossen sein muss. Ein Datum „Nicht vor“ nach der Frist wird abgelehnt. Diese Felder erfordern `portfolio_projects:member`; andere Personen können sie lesen.

### Tatsächliche und beim Start geplante Daten

Der untere Teil des Reiters zeigt diese Zeilen:

- **Tatsächlich**: Daten, die durch Ausführungsereignisse erfasst werden (wann das Projekt zu In Bearbeitung wechselte und wann es Erledigt erreichte). Schreibgeschützt im Arbeitsbereich.
- **Beim Start geplant**: die geplanten Daten, wie sie waren, als das Projekt zu **In Bearbeitung** wechselte, mit dem Tag dieses Wechsels. Die Spalte **Abweichung beim Ende** vergleicht das geplante Ende mit diesem, als `N T zu spät` oder `N T zu früh`.
- **Roadmap**: Beginn und Ende, die die Roadmap heute für das Projekt berechnet, und in **Abweichung beim Ende** ihr Ende gegenüber dem geplanten Ende. Sie erscheint, wenn Sie die Planung und die Projekte lesen dürfen und die Roadmap das Projekt berechnet. Die Beschriftung öffnet die Roadmap mit dem ausgewählten Projekt.

Bei der Bestätigung der Roadmap bleiben Phasen und Meilensteine unverändert. Eine Warnung neben dem Namen kennzeichnet einen Termin vor dem geplanten Projektbeginn oder nach dem geplanten Projektende. Ohne Zieldatum gilt für einen Meilenstein das Ende der verknüpften Phase.

### Phasen

Projekte können mit einer Phasenvorlage oder einem vollständig benutzerdefinierten Phasenplan beginnen.

- wenn noch keine Phasen existieren, wählen Sie eine Vorlage und klicken Sie auf **Vorlage anwenden**, um die Anfangsstruktur zu erstellen
- sobald Phasen existieren, können sie neu sortiert werden (Griff ziehen), umbenannt, datiert und statusverwaltet werden
- jede Phasenzeile enthält ein Meilenstein-Kontrollkästchen; das Aktivieren erstellt einen Phasen-Abschluss-Meilenstein für diese Phase
- jede Phase hat eine Verknüpfung zum Erstellen einer Aufgabe, die bereits mit dieser Phase und diesem Projekt verknüpft ist
- **Phase hinzufügen** fügt eine neue leere Phase an
- **Mit Vorlage ersetzen** baut die Phasenstruktur aus einer Vorlage neu auf. Verwenden Sie es nur, wenn Sie wirklich „das Phasenmodell von vorne anfangen" meinen

Das Phasenmodell beeinflusst mehr als die Zeitleiste:

- die aktive Phase erscheint zurück in der Zusammenfassung und in der Metadatenleiste
- phasenverknüpfte Aufgaben erben den Lieferkontext sofort
- Phasen-Meilensteine bieten Abschlussmarkierungen, ohne ein separates Verfolgungsschema zu erstellen

### Meilensteine

Eigenständige Meilensteine leben in ihrem eigenen Bereich unter den Phasen. Verwenden Sie **+ Meilenstein hinzufügen**, um sie zu erstellen. Jeder Meilenstein hat einen Namen, ein Zieldatum, einen Status und (wenn aus einer Phase ausgelöst) eine Verknüpfung zur Phase, die er repräsentiert.

Phasen-Abschluss-Meilensteine folgen der Phase, an die sie angehängt sind. Eigenständige Meilensteine sind für Kontrollpunkte gedacht, die außerhalb der Phasenstruktur existieren sollten.

### Tabellen- und Gantt-Ansichten

Über der Phasenliste wechseln Sie zwischen den Ansichten **Tabelle** und **Gantt**:

- verwenden Sie die **Tabellen**-Ansicht, wenn Sie die Struktur gestalten
- verwenden Sie die **Gantt**-Ansicht, wenn Sie Überlappung, Sequenzierung und Datumsverteilung sehen müssen

Nur Phasen mit verwendbaren Start- und Enddaten erscheinen sinnvoll im Gantt. Wenn die Daten vage sind, ist das Diagramm gleichermaßen vage. In der Gantt-Ansicht können Sie Phasenbalken ziehen, um Start-/Enddaten anzupassen (mit Verwaltungsberechtigung).

## Aufwand { #effort }

Der Reiter **Aufwand** kombiniert Ausführungsfortschritt, Arbeitslastplanung und tatsächlichen Zeitverbrauch. Diese Kombination ist wichtig, weil ein Projekt, das 80 % Fortschritt mit 20 % verbrauchtem Aufwand meldet, nicht unbedingt effizient ist; es kann einfach schlecht geschätzt sein.

### Fortschritt und Arbeitslast

- **Fortschritt** ist das Gesamtabschluss-Signal für das Projekt
- **Arbeitslastverbrauch** vergleicht den tatsächlichen Aufwand mit dem geplanten Aufwand

Halten Sie diese beiden Zahlen mit der Realität abgestimmt. Wenn der Fortschritt ohne entsprechenden Aufwand voranschreitet oder Aufwand ohne Lieferbewegung anwächst, sagt Ihnen die Diskrepanz normalerweise etwas Wichtiges über Umfang, Schätzung oder Berichtsdisziplin.

### Geschätzter Aufwand und Zuweisungen

Der Reiter **Aufwand** trennt den geschätzten Aufwand in:

- **IT-Aufwand**
- **Fachbereichs-Aufwand**

Jede Seite kann auf den entsprechenden Leiter und die Mitwirkenden verteilt werden. Zuweisungen hängen vom Team ab, das im Eigenschaftenbereich konfiguriert ist, sodass Teamänderungen auch hier Planungskonsequenzen haben.

**Teamarbeit** oberhalb der Zuweisung legt fest, wie die Mitwirkenden die Arbeit teilen: Bei **Gemeinsam**, der Vorgabe für ein neues Projekt, arbeiten sie gleichzeitig daran; bei **Jeder für sich** bearbeitet jeder seinen Anteil, sobald er verfügbar ist. Die Roadmap berücksichtigt diese Einstellung (siehe [Portfolio-Planung](portfolio-planning.md#teamwork)). Sie erfordert `portfolio_projects:member`.

### Tatsächlicher Aufwand und Zeitprotokoll

Der tatsächliche Aufwand wird aus zwei Quellen berechnet:

- **Projekt-Overhead**: direkt am Projekt protokollierte Zeit
- **Aufgabenzeit**: aus den Aufgaben des Projekts protokollierte Zeit

Das Zeitprotokoll fügt beide in eine Ansicht zusammen und identifiziert die Quelle für jeden Eintrag. Dies ist absichtlich: Projektaufwand sollte als der gesamte Lieferfußabdruck verstanden werden, nicht als ein Kampf zwischen „Projektarbeit" und „Aufgabenarbeit".

Wichtige Konsequenzen:

- Aufgabenzeit trägt automatisch zum tatsächlichen Projekt-Aufwand bei
- Aufgabenzeit ist hier sichtbar, muss aber im Aufgaben-Arbeitsbereich korrigiert werden
- Projekt-Overhead-Einträge werden vom Reiter Aufwand aus gepflegt
- Mitwirkende können ihre eigenen Projekt-Overhead-Einträge pflegen
- Administratoren können Projekt-Overhead-Einträge benutzerübergreifend pflegen

### Baseline-Aufwand

Wenn das Projekt zu **In Bearbeitung** wechselt, erfasst Kadratis Baseline-Aufwandswerte. Spätere Änderungen werden als Abweichung gegenüber dieser Baseline angezeigt, was nützlich ist, um normale Lieferaktualisierungen vom stillen Scope-Creep zu unterscheiden.

## Kosten { #costs }

Der Reiter **Kosten** zeigt, was das Projekt kostet, in der Berichtswährung. Er erscheint für Personen mit dem Recht **Portfolio-Kosten** (siehe [Rollen](roles.md)). Die Kosten haben drei Quellen: die Zeit des Teams, die mit dem Projekt verknüpften Budgetzeilen und von Hand erfasste Kosten. Drei Beträge je Geschäftsjahr:

- **Schätzung**: der geschätzte Aufwand zu den Tageskosten jeder Person, plus der Anteil der Budgetzeilen und die erfassten Kosten
- **Ist**: die auf dem Projekt und seinen Aufgaben erfasste Zeit, mal die Tageskosten der Person, die sie erfasst hat. Acht Stunden zählen als ein Tag. Einkäufe werden nicht verfolgt: Die Budgetzeilen und die erfassten Kosten tragen hier nichts bei
- **Erwartete Gesamtkosten**: die Kosten der Zeit, wenn die Arbeit erledigt ist, plus der Anteil der Budgetzeilen und die erfassten Kosten. Die erfasste Zeit verbraucht zuerst die Schätzung: Die erwarteten Gesamtkosten der Arbeitszeit einer Person liegen nur dann über ihrer Schätzung, wenn ihre erfasste Zeit darüber liegt

Oben sehen Sie [Budget und Abweichung](#cost-budget) für das gesamte Projekt. Wählen Sie ein Jahr, um die Tabelle zu filtern. **Gesamtes Projekt** zeigt alle Jahre zusammen.

Die Beträge werden bei jedem Öffnen des Reiters berechnet. Ändern Sie Tageskosten oder überarbeiten Sie eine Budgetzeile, und die Beträge folgen, auch für vergangene Jahre.

### Das Budget und die Abweichung { #cost-budget }

Das Budget wird eingefroren, wenn das Projekt zum ersten Mal zu **In Bearbeitung** wechselt, zugleich mit dem Baseline-Aufwand. Es behält die Schätzung dieses Tages: die Zeit, die Budgetzeilen mit ihrem Anteil und die erfassten Kosten. Neue Tageskosten oder eine überarbeitete Zeile verändern danach die erwarteten Gesamtkosten, das Budget bleibt. Das Infosymbol neben dem Budget zeigt das Datum, wer es eingefroren hat und wie:


- **Beim ersten Wechsel zu In Bearbeitung eingefroren**: durch den Statuswechsel
- **Manuell eingefroren**: ein bereits laufendes Projekt hatte kein Budget
- **Neu eingefroren**: ein Administrator der Kosten hat es ersetzt

Ein Projekt ohne Budget friert es beim nächsten Wechsel zu **In Bearbeitung** ein, gleich aus welchem Status. Ein Projekt mit Budget behält es bei jedem späteren Statuswechsel. Wenn Sie die Kosten einsehen können, zeigt die Bestätigung, wann die aktuelle Schätzung zum Budget wird und ob geschätzte Tage mit null bewertet werden.

Klappen Sie in der Detailansicht **Nicht bewertete Tage** auf. Dort sehen Sie die Gründe und gelangen je nach Berechtigung zum Profil oder zur Aufwandsverteilung. Gibt es in Ihrem Bereich keine aktive Budgetzeile, können Sie mit der entsprechenden Berechtigung eine in einem neuen Tab anlegen. Sie wird mit dem Projekt verknüpft.

Solange das Budget nicht eingefroren ist, zeigt das Band die heutige Schätzung, gefolgt von **(nicht eingefroren)**, und keine Abweichung. Das Infosymbol daneben sagt, warum: Das Projekt ist noch nicht zu **In Bearbeitung** gewechselt, es lief schon, bevor das Budget eingefroren werden konnte (zum Beispiel ein als laufend importiertes Projekt), oder es wurde ohne Budget beendet. Mit der Stufe **Mitglied** bei Portfolio-Kosten friert **Budget einfrieren** die heutige Schätzung ein. Dabei geht nichts verloren, daher gibt es keine Rückfrage. Die Schaltfläche erscheint bei einem Projekt in Bearbeitung, im Test oder pausiert.

Mit der Stufe **Administrator** friert der Pfeil neben dem Budget es nach einer kurzen Bestätigung neu ein, bei denselben Status. Das neue Budget ersetzt das alte, das im **Verlauf** bleibt. Baseline-Daten und Baseline-Aufwand ändern sich nicht.

Ein Warnsymbol neben dem Budget bedeutet, dass es am Tag des Einfrierens nicht alles zählen konnte: Eine Budgetzeile ohne Wechselkurs oder geschätzte Tage ohne Tageskosten wurden mit 0 gezählt. Sein Tooltip sagt, was davon. Frieren Sie das Budget neu ein, sobald der Kurs oder die Tageskosten festgelegt sind.

Die **Budgetabweichung** vergleicht die erwarteten Gesamtkosten mit dem eingefrorenen Budget. Wählen Sie den Betrag, um die Ursachen zu sehen. Jede Zeile vergleicht einen Kostenpunkt mit seinem ursprünglichen Budget.

- eine Budgetzeile, mit Referenz und Name
- ein erfasster Kostenposten, mit seiner Bezeichnung
- die Zeit einer Vertragsart, oder ab der Stufe **Detaillierter Leser** die Zeit jeder Person. Die Stufe **Leser** sieht nie eine Person
- die Zeilen außerhalb Ihres Zugriffs, zusammen in einer Ursache mit ihrer Anzahl
- eine inzwischen gelöschte Person erscheint als **Gelöschte Person**

Eine mit **neu** markierte Ursache war nicht im Budget; eine mit **entfernt** markierte ist nicht mehr in den Kosten. Die Ursachen ergeben zusammen die Abweichung. Die Liste zeigt jede mit ihrem Budget, ihren erwarteten Gesamtkosten und ihrem Betrag samt Vorzeichen, die größte zuerst.

**Sonstige Abweichungen** fasst Erhöhungen und Senkungen von weniger als 0,1 % des eingefrorenen Budgets der jeweiligen Position zusammen. Neue Positionen und Positionen mit einem Budget von null bleiben einzeln sichtbar. Klappen Sie die Gruppe auf, um statt der Summe die Einzelbeträge zu sehen.

Das Budget behält die Berichtswährung des Tages, an dem es eingefroren wurde. Ändert Ihre Organisation später ihre Berichtswährung, erscheint das Budget in seiner eigenen Währung und ein Hinweis ersetzt die Abweichung: Zwei Währungen werden nie verglichen. Frieren Sie das Budget neu ein, um in der neuen Währung zu vergleichen.

Eine Anfrage hat kein Budget: Ihr Reiter **Kosten** zeigt nur die Schätzung.

### Die Übersicht

**Team** fasst die Zeitkosten für Leser nach Vertragsart zusammen. Detaillierte Leser sehen eine Zeile pro Person. Klappen Sie den Namen auf, um geplante und erfasste Tage, den Tagessatz und den Restbetrag jedes Einzelvertrags nach Abzug der Arbeitszeit zu sehen.

**Weitere Ausgaben** umfasst manuelle Eingaben und Budgetzeilen ohne sichtbare Einzelzuordnung. Der Restbetrag eines gemeinsamen Vertrags zählt einmal. Zeilen außerhalb Ihres Zugriffs erscheinen als Gesamtbetrag.

Die Tageskosten einer Person sind die in ihrem Mitwirkendenprofil, sonst die ihrer Vertragsart (siehe [Portfolio-Einstellungen](portfolio-settings.md#daily-cost)). Für die erfasste Zeit eines abgedeckten Mitglieds hat der Preis der in seiner Liste **Tagessatz** gewählten Zeile Vorrang (siehe [Von einer Zeile abgedeckte Mitglieder](#von-einer-zeile-abgedeckte-mitglieder)). Die Schätzung wird gleichmäßig auf die geplanten Daten verteilt, vom geplanten Start bis zum geplanten Ende. Was von der Schätzung bleibt, sobald die erfasste Zeit gezählt ist, wird von heute (oder vom geplanten Start, falls später) bis zum geplanten Ende verteilt.

### Budgetzeilen

Wählen Sie unter **Quelle** eine Referenz, um Projektanteil, abgezogene Arbeitszeit und angerechneten Betrag je Jahr zu sehen. Der Abzug kann Zeit aus einem anderen Jahr enthalten. Mit Budgetzugriff sehen Sie auch den Lieferanten und können die Budgetzeile öffnen.

Die gelesene Spalte wird unter [Budgetspalten](budget-operations.md#budgetspalten) gewählt. Standardmäßig ist es die Standardspalte des Budgets, und sie folgt dieser Spalte, wenn sie sich ändert. Die Beträge sind in der Berichtswährung. Ein Warnsymbol markiert ein Jahr ohne Wechselkurs für die Währung der Zeile: Dieser Betrag wird nicht gezählt.

Eine Zeile zählt ganz, solange kein Anteil erfasst ist, und die Jahre vor dem ersten Anteil zählen weiterhin ganz. Der Anteil wird pro Jahr erfasst, in Prozent oder als Betrag, und beide werden zusammen angezeigt: Die Eingabe des einen berechnet den anderen. Der zuletzt eingegebene Wert gilt:

- **Ein Prozentsatz** folgt der Zeile: Überarbeiten Sie die Zeile, und die Kosten des Projekts ändern sich mit ihr. Er gilt auch für die späteren Jahre ohne eigenen Anteil
- **Ein Betrag** bleibt fest, was auch immer mit der Zeile geschieht. Er ändert nur sein Jahr: Die späteren Jahre behalten ihren bisherigen Prozentsatz

Ein Jahr ohne Anteil übernimmt den letzten Prozentsatz, der für ein früheres Jahr erfasst wurde. Mit 5 % für 2026 und ohne Angabe für 2027 zählt das Projekt zum Beispiel auch 2027 5 % der Zeile. Das Fenster des Anteils zeigt diesen Prozentsatz in Grau, und das Infosymbol neben dem Jahr nennt das Jahr, aus dem er stammt. Wenn Sie danach für 2026 oder 2027 einen Betrag erfassen, behalten die anderen Jahre ihre 5 %.

Leeren Sie das Feld, um diesen früheren Prozentsatz wieder zu übernehmen. Um die Zeile ab einem Jahr ganz zu zählen, geben Sie 100 % ein. Ein Jahr, in dem die Zeile keinen Betrag hat, zählt null, auch mit einem Anteil als Betrag.

Eine Zeile, die das Projekt in der Budgetdatei nennt, zählt ganz. Ein Infosymbol sagt es, und ihr Anteil kann hier nicht geändert werden: Ändern Sie stattdessen die Budgetdatei.

Mit der Stufe **Mitglied** bei Portfolio-Kosten und einem Leserecht auf das Budget fügt **Budgetzeile verknüpfen** eine Zeile hinzu, die Sie im Budget lesen können, und das Kreuz in einer Tabellenzeile entfernt sie. Es ist dieselbe Verknüpfung wie im Reiter **Beziehungen**, der die Änderung sofort zeigt.

### Von einer Zeile abgedeckte Mitglieder

Ein externer Dienstleister wird oft über eine Budgetzeile bezahlt und erfasst zugleich Zeit auf dem Projekt. Damit diese Person nicht doppelt gezählt wird, kreuzen Sie im Fenster des Anteils die Personen an, die eine Zeile abdeckt. Das Fenster listet jede Person des Projektteams (die Verantwortlichen und die Teammitglieder) mit ihrer Vertragsart.

Für eine abgedeckte Person gilt:

- Hat sie für das Jahr Tageskosten, wird ihre Zeit wie bei allen anderen in ihrer eigenen Zeitzeile bewertet (Schätzung, Ist und erwartete Gesamtkosten), und die Budgetzeile zählt nur den Rest ihres Anteils: ihren Anteil abzüglich der Schätzung der Person, nie unter null. Was ein Jahr der Zeile nicht abziehen kann, wird von ihren anderen Jahren abgezogen, das nächstgelegene zuerst. Die Tabelle **Budgetzeilen** zeigt weiterhin den vollen Anteil
- Ohne Tageskosten für das Jahr tragen ihre Schätzung und ihre Restarbeit nichts bei: Die Zeile zählt an ihrer Stelle, und ihre erfasste Zeit bleibt im Ist
- Decken mehrere Zeilen dieselbe Person ab, wird ihre Zeit nur von einer Zeile abgezogen: der Zeile ihres gewählten Tagessatzes, sonst der zuerst verknüpften Zeile

Im Fenster des Anteils erhält jedes abgedeckte Mitglied außerdem eine Liste **Tagessatz**. Behalten Sie die Kosten seines Mitwirkendenprofils, oder wählen Sie eine Zeile nach Menge und Preis der Budgetzeile mit Preis pro Tag (siehe [Menge und Preis](budget-lines.md#menge-und-preis)). Seine erfasste Zeit wird dann für jedes Geschäftsjahr zum Preis dieser Zeile bewertet. Ist diese Zeile in einem Jahr nicht vorhanden, nimmt seine Zeit seine eigenen Tageskosten, dann die seiner Vertragsart, und der Hinweis neben dem Namen zeigt den verwendeten Satz auch für Jahre mit ausschließlich geplanter Arbeit. Ein Mitglied hat pro Projekt nur einen gewählten Tagessatz: Eine andere verknüpfte Zeile kann ihm keinen zweiten geben. Wird die Zeile gefunden, hat ihre Währung aber keinen Wechselkurs für das Jahr, bleibt seine Zeit unbewertet.

Verlässt eine Person das Team, gilt wieder ihr eigener Tagessatz.

### Finanzierte Tage mit dem Aufwand vergleichen

Öffnen Sie unter **Quelle** die Budgetzeile einer Person. Die Differenzen vergleichen geplante und erfasste Tage pro Jahr mit den für dieses Projekt budgetierten Tagen. Positive Werte zeigen eine Überschreitung. Unter **Beträge** sehen Sie, was nach Anrechnung der Arbeitszeit zum Projektaufwand hinzukommt.

- **Aufwand anpassen** übernimmt die finanzierten Tage für das gesamte Projekt. Bei teilweiser Deckung geben Sie die Gesamtzahl der Tage der Person einschließlich der Arbeit außerhalb des Zeitraums an. Prüfen Sie vor der Bestätigung den neuen Aufwand der Person und die Summe des Teams. Die Aufteilung wird manuell. Die übrigen Personen behalten ihre Tage. Die nächste Berechnung der Roadmap berücksichtigt den neuen Aufwand.
- **Budget anpassen** ändert den Projektanteil für ein Jahr. Wählen Sie das Jahr und die geplanten oder erfassten Tage. Prüfen Sie den Betrag vor der Bestätigung. Der Tagessatz muss bekannt sein und der verfügbare Betrag ausreichen. Vertrag, andere Projekte und Zeiteinträge bleiben unverändert.

Sie benötigen Zugriff auf das Projekt, die Kostendetails und das Budget. Jede Aktion erfordert das entsprechende Bearbeitungsrecht für Aufwand oder Kosten.

### Erfasste Kosten

Mit **Hinzufügen** verknüpfen Sie eine Budgetzeile oder erfassen Kosten. Erfasste Kosten sind für das gedacht, was weder Zeit noch eine Budgetzeile ist, zum Beispiel eine Schulung, die eine andere Abteilung bezahlt. Ein Kostenposten hat eine Bezeichnung, einen Wert der Dimension **Kostenart** (wenn Ihre Organisation sie hat) und einen Betrag pro Geschäftsjahr. Das Fenster bietet die Jahre des Projekts an; eine Schaltfläche mit dem nächsten Jahr im Namen, zum Beispiel **2028 hinzufügen**, fügt ein weiteres Jahr hinzu. Ein leerer Betrag lässt sein Jahr weg.

### Wer was sieht und ändert

- **Leser**: die Übersicht, die Budgetzeilen mit ihrem Anteil, die erfassten Kosten und die Summen. Keine Person und keine Tageskosten
- **Detaillierter Leser**: zusätzlich die Personen, ihre Tageskosten und die Mitglieder, die jede Zeile abdeckt
- **Mitglied**: ändert zusätzlich die Anteile, die abgedeckten Mitglieder und die erfassten Kosten und friert das Budget eines laufenden Projekts ein. Eine Zeile zu verknüpfen und die Verknüpfung zu lösen, erfordert zusätzlich ein Leserecht auf das Budget, und nur Zeilen, die Sie lesen können, werden angeboten
- **Administrator**: friert zusätzlich das Budget neu ein und legt die Tageskosten fest (siehe [Portfolio-Einstellungen](portfolio-settings.md#daily-cost))

Sie brauchen kein Recht auf das Budget, um die Zeilen mit ihrem Anteil zu lesen: Der Reiter **Kosten** nennt sie für alle, die die Kosten lesen. Mit eingeschränktem Datenzugriff bleiben die Zeilen außerhalb Ihres Zugriffs in ihrer eigenen Tabellenzeile, und die Summe bleibt vollständig. Das Budget enthält jede Zeile, auch wenn eine Person mit eingeschränktem Datenzugriff das Projekt zu **In Bearbeitung** wechselt, und alle Leser sehen es auf dieselbe Weise maskiert.

Die Änderungen an Anteilen, abgedeckten Mitgliedern und erfassten Kosten erscheinen im Reiter **Verlauf**, für die Personen mit der passenden Stufe. Jedes eingefrorene Budget erscheint dort ebenfalls, mit der Art, wie es eingefroren wurde, und seiner Summe. Wenn eine Anfrage zu einem Projekt wird, gehen ihre Verknüpfungen mit ihren Anteilen und ihre erfassten Kosten in das Projekt über. Übernommen werden nur die Verknüpfungen, die die umwandelnde Person lesen kann.

Kad, der Assistent, liest diese Kosten so, wie der Reiter sie Ihnen zeigt, und legt mit der Stufe **Mitglied** nach Ihrer Genehmigung einen Anteil fest oder fügt erfasste Kosten hinzu (siehe [Kad](ai-assistant.md#tool-calls)).

## Bewertung

Der Reiter **Bewertung** hält die Lieferung an die Priorisierung gebunden.

- für Projekte mit Anfragenherkunft bleibt die Quell-Anfrage als Bewertungsreferenz sichtbar
- für Schnellstart- und Legacy-Projekte wird die Bewertung direkt am Projekt gepflegt
- Benutzer mit `portfolio_projects:member` können die Bewertung überprüfen oder aktualisieren; das Speichern einer Prioritäts-Überschreibung erfordert `portfolio_projects:admin`

Der resultierende Prioritätswert ist außerhalb dieses Reiters wichtig:

- er erscheint in der Projekt-Kopfzeile
- er ist in der Liste sichtbar
- er beeinflusst, wie Projekte rangiert werden, wenn die Liste nach Priorität sortiert ist

Wenn die Bewertung von der Lieferrealität abdriftet, werden Portfolio-Diskussionen schwieriger als nötig.

## Beziehungen

Der Reiter **Beziehungen** bringt die Verknüpfungen zusammen, die erklären, wie das Projekt in den Rest des Portfolios passt: zuerst die Abhängigkeiten, dann eine Tabelle je Typ verknüpfter Datensätze, dann die Links und Dateien. Das Reiter-Badge zählt die Abhängigkeiten, die verknüpften Datensätze, die Sie sehen, die Weblinks und die Dateien.

### Abhängigkeiten

Verfolgen Sie Lieferabhängigkeiten von anderen Anfragen oder Projekten. Verwenden Sie das Suchfeld, um ein verwandtes Element zu finden und hinzuzufügen; entfernen Sie Verknüpfungen, die Sie nicht mehr möchten, mit dem Lösch-Symbol des Chips.

Abhängigkeiten sind operativ, nicht kosmetisch. Sie prägen, wie Verzögerungen und Sequenzierungen zu interpretieren sind.

### Verknüpfte Datensätze

Unter den Abhängigkeiten hat jeder Datensatztyp seine eigene Tabelle. Klicken Sie auf eine Zeile, um den Datensatz zu öffnen.

| Abschnitt | Spalten |
|---|---|
| **Budgetzeilen** | Referenz (`BL-4`), Name, Typ (OPEX oder CAPEX), Lieferant, Betrag des Jahres in der Standard-Budgetspalte. Ab zwei Zeilen erscheint eine Summenzeile |
| **Anwendungen** | Referenz (`APP-3`), Name, Lebenszyklus, Geschäftskritikalität |
| **Assets** | Referenz (`AST-12`), Name, Typ, Umgebung, Status |
| **Technologien** | Referenz (`TEC-5`), Name, Familie, Hersteller |
| **Geschäftsprozesse** | Name, Prozessverantwortlicher. Fahren Sie über den Namen eines Unterprozesses, um seinen Pfad von der Spitze des Baums zu sehen |
| **Quellanfragen** | Referenz (`REQ-2`), Name, Status. Schreibgeschützt: Die Umwandlung einer Anfrage in dieses Projekt schreibt diese Verknüpfung |

Ein Abschnitt fehlt, wenn Sie sein Modul nicht lesen dürfen: Budgetzeilen erfordern das Budget, Anwendungen die Anwendungen, Assets und Technologien die Infrastruktur, Geschäftsprozesse die Geschäftsprozesse, Quellanfragen die Anfragen. Ein Fachbereichs-Mitwirkender sieht nur die Anwendungen und Anfragen, an denen er beteiligt ist. Eine deaktivierte Budgetzeile oder ein deaktivierter Prozess sowie eine deaktivierte oder ausgemusterte Anwendung oder ein solches Asset bleiben mit ausgegrautem Namen aufgeführt.

**Verknüpfungen hinzufügen und entfernen** (`portfolio_projects:contributor`): **Hinzufügen** rechts neben einem Abschnitt öffnet eine Suche unter der Schaltfläche. Geben Sie einen Namen oder eine Referenz ein und wählen Sie ein Ergebnis: Die Verknüpfung wird sofort gespeichert. Um eine Verknüpfung zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz am Zeilenende. Es gibt keine Bestätigung, und das Entfernen einer Verknüpfung löscht nichts anderes. Das Verknüpfen einer Technologie erfordert zusätzlich Leserechte auf die Infrastruktur. Das Verknüpfen eines Geschäftsprozesses erfordert zusätzlich `business_processes:member`. Leser sehen die Tabellen schreibgeschützt.

Die Umwandlung einer Anfrage in ein Projekt kopiert die Geschäftsprozesse der Anfrage auf das Projekt. Danach sind beide Listen unabhängig: Ein vom Projekt entfernter Prozess bleibt bei der Anfrage.

Verknüpfungen mit Budgetzeilen, Anwendungen, Assets und Geschäftsprozessen werden im Reiter **Verlauf** des Projekts erfasst.

### Links und Dateien

**Links und Dateien** schließt den Reiter ab: die Weblinks des Projekts und seine Dateien, je eine Zeile mit Name, der Domain des Links oder der Größe der Datei und dem Datum, an dem sie hinzugefügt wurden. Klicken Sie auf einen Link, um ihn in einem neuen Tab zu öffnen, oder auf eine Datei, um sie herunterzuladen. Mit `portfolio_projects:contributor`:

- **Link hinzufügen** öffnet einen Dialog für eine URL und einen optionalen Namen; der Link wird sofort gespeichert. Um einen Link zu ändern, fahren Sie mit der Maus über seine Zeile und klicken Sie auf den Stift.
- **Datei anhängen** öffnet die Dateiauswahl. Sie können Dateien auch auf den Abschnitt ziehen.
- Um einen Link oder eine Datei zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz. Das Entfernen eines Links zeigt eine Meldung und bietet **Rückgängig** an, womit der Link wieder angelegt wird. Das Löschen einer Datei fragt zuerst nach einer Bestätigung.

## Wissen

Der Reiter **Wissen** verbindet das Projekt mit eigenständigen Wissensdokumenten. Das Reiter-Badge zeigt die Anzahl der verwandten Wissensdokumente.

Er unterscheidet zwischen:

- **Verknüpfte Dokumente**: Dokumente, die direkt am Projekt angehängt sind
- **Verwandte Dokumente**: Dokumente, die durch andere verknüpfte Entitäten wie Quell-Anfragen, Abhängigkeiten oder verbundene Elemente entdeckt werden

Diese Unterscheidung ist wichtig:

- direkte Verknüpfungen repräsentieren Dokumentation, die das Projekt explizit besitzt oder verwendet
- verwandte Verknüpfungen bieten Kontext, ohne vorzugeben, dass alles direkt zum Projekt gehört

Je nach Ihren Wissens-Berechtigungen können Sie:

- ein neues leeres Dokument erstellen, das bereits mit dem Projekt verknüpft ist
- ein verknüpftes Dokument aus einer Vorlage erstellen
- ein vorhandenes Dokument verknüpfen
- direkt verknüpfte Dokumente entkoppeln
- jedes verknüpfte oder verwandte Dokument in Wissen öffnen

Wenn Sie das Projekt öffnen können, aber keine Wissensanzeige-Rechte haben, sagt Kadratis Ihnen, dass Wissen existiert, ohne den Dokumentinhalt offenzulegen. Das ist erwartetes Verhalten, kein defekter Reiter.

## CSV-Import und -Export

**Exportieren** und **Importieren** sind auf der Listenseite für Administratoren verfügbar.

### Export

Die Datei enthält die Projekte, die die Liste zeigt, mit ihren Filtern, ihrer Suche und ihrer Sortierung. **Format**: **CSV** oder **Excel (.xlsx)**, im Dialog gewählt und von Ihrem Browser gespeichert. Die Arbeitsmappe enthält dieselben Spalten wie die CSV-Datei auf einem Blatt, mit Zahlen und Datumsangaben als Werte, die Excel sortieren und filtern kann. Der Import liest beides; in einer Arbeitsmappe liest er das erste Blatt. Siehe [CSV- und Excel-Dateien](csv-files.md).

**Spalten**: Die Datei beginnt mit `id` und `reference` (`PRJ-12`), dann folgen die Spalten dem Arbeitsbereich, Registerkarte für Registerkarte. Der Import ignoriert `reference`. Tragen mehrere Projekte den Namen einer Zeile, wählt die Spalte `id` eines aus.

Exporte unterstützen:

- **Vollständiger Export**
- **Datenanreicherung**
- **Benutzerdefinierte Auswahl**

Verwenden Sie **Datenanreicherung**, wenn Sie exportieren, ausgewählte Felder extern anpassen und das Ergebnis mit minimalem Drama wieder in Kadratis importieren möchten.

### Import

Importe sind für kontrollierte Massenänderungen ausgelegt:

- laden Sie zuerst eine Vorlage herunter, wenn Sie die korrekte Struktur benötigen, oder ein Beispiel, um Beispielprojekte und die Werte jeder Spalte zu sehen ([Beispieldateien](csv-files.md#example-files))
- validieren Sie vor dem Import
- wählen Sie, ob die Datei Projekte anlegt, sie aktualisiert oder beides
- bei einem Projekt, das die Datei aktualisiert, behält eine leere Zelle den gespeicherten Wert, und `-` leert ihn, auch den `purpose`. `-` kann die Herkunft nicht leeren: Die Zeile wird abgelehnt. Siehe [Leere Zellen und `-`](csv-files.md#empty-cells-and-clearing)
- die Spalten `deadline`, `not_before` und `scheduling_mode` enthalten die Frist, das Datum „Nicht vor“ und die Teamarbeit (`collaborative` für Gemeinsam, `independent` für Jeder für sich, oder den Namen in einer der vier Sprachen). Eine neue Zeile ohne Teamarbeit arbeitet Gemeinsam. Eine Zeile, deren Datum „Nicht vor“ nach ihrer Frist liegt, wird abgelehnt
- eine neue Zeile ohne Herkunft wird als Altbestand gespeichert. Eine neue Zeile mit der Herkunft `standard` wird abgelehnt: Die Herkunft Anfrage entsteht durch die Umwandlung einer Anfrage. Ein Projekt, das diese Herkunft bereits hat, behält sie, wenn die Datei die Zeile aktualisiert

Massenimport ist nützlich für die Pflege großer Portfolios, aber er ist keine Abkürzung um die Projekt-Governance herum. Phasenplanung, Aufgaben, Wissen und laufende Lieferkontrolle gehören weiterhin in den Arbeitsbereich.

## Einen Link senden

Verwenden Sie **Teilen** aus der Arbeitsbereichs-Kopfzeile, um einen direkten Projekt-Link an interne oder externe Empfänger zu senden.

- Sie können ihn an Plattformbenutzer oder an jede E-Mail-Adresse senden
- Sie können eine optionale Nachricht einfügen
- der kopierte oder per E-Mail gesendete Link verweist direkt auf den Projekt-Arbeitsbereich

Erneut: Das Senden eines Links gewährt keinen Zugriff. Es erspart den Leuten nur das selbständige Suchen nach dem Projekt.

## Praktische Anleitung

- Verwenden Sie den Eigenschaftenbereich für strukturelle Daten, die sichtbar bleiben sollen, während Sie arbeiten.
- Verwenden Sie **Zusammenfassung** für die Projekterzählung, die neueste Aktivität und das übergeordnete Betriebsbild.
- Verwenden Sie **Zeitstrahl**, um die Lieferstruktur zu definieren, bevor das Aufgabenvolumen wächst.
- Verwenden Sie **Aufwand** regelmäßig, sonst kommt die Aufwandsabweichung als Überraschung, obwohl die Daten Sie bereits gewarnt haben.
- Verwenden Sie **Wissen** für wiederverwendbare oder gesteuerte Dokumentation, nicht als zweite Kopie des Zweck-Briefs.
- Verwenden Sie **Importieren** im Zweck-Editor, wenn ein Projekt-Brief bereits als Word-Dokument existiert, anstatt ihn von Hand neu zu formatieren.
