# Portfolio-Planung

Die Roadmap zeigt, wann Projekte mit dem verbleibenden Aufwand und der verfügbaren Kapazität enden können. Unter **Simulation** testen Sie eine andere Reihenfolge oder andere Einstellungen. Im **Zeitstrahl** verschieben Sie Termine von Hand.

## Erste Schritte

Navigieren Sie zu **Portfolio > Planung**.

**Berechtigungen**:
- Sie benötigen `portfolio_planning:reader` und `portfolio_projects:reader`, um die Seite, die Roadmap und den Zeitstrahl zu öffnen. Mit der Planung allein nennt die Seite das fehlende Recht und zeigt sonst nichts an.
- Mit `portfolio_reports:reader` nennt die Roadmap die Personen: die Auslastung jeder Person, die kritische Ressource jedes Projekts, den Personenbereich. Ohne dieses Recht wird die Auslastung nach Team angezeigt, auch für ein Team aus einer Person.
- Wenn Sie nur die Projekte lesen, an denen Sie beteiligt sind, zeigt die Roadmap die übrigen Projekte als **Projekt, das Sie nicht einsehen können**: Ihre Termine und ihre Auslastung zählen weiterhin, aber Name, Referenz und Priorität bleiben verborgen. `portfolio_reports:reader` hebt diese Maske auf, da die Berichte bereits jedes Projekt nennen.
- Zum Verschieben von Terminen im Zeitstrahl benötigen Sie `portfolio_projects:contributor`.
- Sie benötigen `portfolio_projects:member`, um die Teamarbeit eines Projekts zu ändern.
- Wer die Roadmap öffnen kann, kann auch eine Simulation starten. Zur Freigabe benötigen Sie sowohl `portfolio_planning:admin` als auch `portfolio_projects:member`.

Wenn Sie Planung nicht im Menü sehen, bitten Sie Ihren Administrator, den erforderlichen Zugriff zu gewähren.

---

## Planungsansichten

Verwenden Sie den Umschalter oben auf der Seite:
- **Roadmap** (Standard): die berechnete Roadmap, ihre Kennzahlen und ihre Bereiche
- **Zeitstrahl**: manuelle Terminbearbeitung im Gantt-Diagramm

Die Ansicht ist Teil der Seitenadresse, sodass die Zurück-Schaltfläche des Browsers zur vorherigen Ansicht zurückführt.

---

## Roadmap

### Die vier Kennzahlen

Eine Zeile aus vier Blöcken fasst die Roadmap zusammen:
- **Verspätete Projekte**: wie viele Projekte ein berechnetes Ende nach ihrem geplanten Ende haben, bezogen auf die Projekte mit einem Ende, und das späteste davon.
- **Kritische Ressourcen**: die Personen, deren Auslastung das Ende der verspäteten Projekte bestimmt, die mit den meisten Projekten zuerst. Klicken Sie auf einen Namen, um den Bereich dieser Person zu öffnen. Ohne die Portfolio-Berichte die Teams.
- **Ende der Roadmap**: das späteste berechnete Ende und die Projekte, deren Frist verfehlt wird.
- **Zu vervollständigen**: was der Berechnung fehlt, etwa Projekte ohne Aufwand, Projekte nur mit benannter Leitung, Projekte ohne benannte Person, Personen ohne Mitwirkendenprofil und Verfügbarkeiten auf dem Standardwert. Klicken Sie darauf, um die Liste in einem Seitenbereich zu öffnen.

### Einstellungen und Version

Beim Öffnen sind die drei Einstellungen schreibgeschützt. Die Einstellungen sind **Gleichzeitige Projekte pro Person** (1, 2 oder 3), **Pausieren eines Projekts erlauben** (um besser platzierte Projekte vorzulassen) und **Fachbereichs-Aufwand berücksichtigen**. Wenn der fachliche Aufwand nicht gezählt wird, stehen die ausgelassenen Tage daneben. Die Versionszeile nennt die geltende Version oder gibt an, dass noch keine validiert wurde. Mit **Simulation** können Sie die Einstellungen ändern.

### Einen Plan simulieren

Beim Öffnen der Roadmap können Projekte, die noch nicht begonnen haben, frühestens zum geplanten Starttermin beginnen. Mit **Simulation** können Sie diese Projekte vorziehen. Abhängigkeiten, Fristen und festgelegte früheste Starttermine gelten weiterhin. Sie können mehrere Pläne ausprobieren, ohne die Projekte zu ändern. Die Übersicht zeigt, wie viele Projekte früher, später oder in derselben Woche enden und wie viele Fristen der Plan einhält.

- Ziehen Sie ein Projekt an einen anderen Rang oder fokussieren Sie die Zeile und drücken Sie **Alt + ↑** oder **Alt + ↓**. Die Termine werden neu berechnet. Die Linie unter jedem Balken zeigt die geplanten Termine zum Vergleich.
- Um den Plan ohne ein Projekt zu prüfen, ziehen Sie dessen Zeile in den Bereich **Aus der Simulation entfernen**. Er erscheint beim Ziehen oberhalb der Übersicht. Dieselbe Aktion finden Sie auch im Seitenbereich des Projekts. Mit **wieder aufnehmen** oberhalb der Übersicht fügen Sie das Projekt wieder hinzu.
- Ändern Sie die Einstellungen oder wählen Sie **Vergleichen**. Sie sehen, wie sich jede Einstellung auf das Ende der Roadmap, die durchschnittliche Projektdauer, eingehaltene Fristen, pausierte Projekte und ungenutzte Kapazität bei anstehender Arbeit auswirkt. Bei jedem Vergleich ändert sich nur eine Einstellung.

Wählen Sie ein Projekt aus und tragen Sie unter **Termin testen** ein Datum ein. Prüfen Sie, welche Projekte zu spät enden. Sie können jeweils einen Termin testen. **Datum löschen** stellt den ursprünglichen Termin wieder her. Die übrigen Einstellungen der Simulation bleiben erhalten.

Wählen Sie **Link kopieren**, um Ihre Annahmen mit demselben Konto erneut zu öffnen. Fügen Sie zuvor alle entfernten Projekte wieder hinzu. Der Link funktioniert, solange Ihre Rechte es erlauben und Woche, Version und Ergebnis unverändert sind.

Mit **Zurück zu den geplanten Terminen** verwerfen Sie die Simulation. Um sie zu übernehmen, nehmen Sie alle entfernten Projekte wieder auf, wählen Sie **Freigeben** und bestätigen Sie die Änderung. Damit aktualisieren Sie die geplanten Termine im gesamten Portfolio. Die Simulation wird zur aktuellen Version der Roadmap. Beim nächsten Öffnen verwendet die Berechnung die Projektreihenfolge und die drei Einstellungen aus der Simulation. Laufende Projekte behalten ihren geplanten Start, es sei denn, er liegt nach dem vorgeschlagenen Ende. Projekte ohne berechneten Start behalten ihre Termine. Ergibt die Berechnung einen Start, aber kein Ende, wird das geplante Ende gelöscht.

Wenn sich die Woche, die Version oder die berechneten Termine geändert haben, starten Sie die Simulation erneut und prüfen Sie das Ergebnis vor der Freigabe.

Sie können Kad in einer Nachricht bitten, eine Variante zu simulieren und zur Freigabe vorzulegen. Sie können auch einen persönlichen Link einfügen oder direkt auf eine Simulation von Kad antworten. Wählen Sie im Gespräch oder im Freigabebereich **Simulation öffnen**, um die Reihenfolge, die Einstellungen und die vorgeschlagenen Termine in einem neuen Tab zu prüfen. Wenn Sie den Vorschlag ablehnen, speichert Kad keine Version und die Projekttermine bleiben unverändert. Eine simulierte Anfrage, eine vorläufige Frist oder ein entferntes Projekt verhindert die Freigabe. Die Änderung einer Projektfrist erfordert eine eigene Freigabe.

### Eine Anfrage simulieren

Wählen Sie **Anfrage simulieren** und suchen Sie nach Name oder Referenz. Sie können auch das Roadmap-Symbol in der Anfrage verwenden. Sie benötigen Lesezugriff auf die Anfrage. Umgewandelte und abgelehnte Anfragen sind ausgeschlossen.

Die Roadmap ordnet die Anfrage nach ihrer Prioritätsbewertung ein und übernimmt die Verantwortlichen, das Team und die Projektabhängigkeiten. Der Aufwand entspricht der Mitte des jeweiligen Bereichs oder dem 1,5-Fachen des Schwellenwerts bei einem nach oben offenen Bereich. Eine Schätzung von 10 bis 20 Tagen ergibt beispielsweise 15 Tage. Mit dem angestrebten Liefertermin prüfen Sie die Lieferwoche, ohne die Priorität zu ändern.

Prüfen Sie unter **Aufwand der Anfrage** die Tage für IT und Fachbereich. Mit Leserechten für Portfolioberichte können Sie Mitwirkende hinzufügen oder entfernen und ihre Anteile ändern. Der Rest verteilt sich auf die übrigen Personen. **Gleichmäßig verteilen** hebt die manuelle Aufteilung auf. **Zurücksetzen** stellt die Werte der Anfrage wieder her.

Wählen Sie **Zur Simulation hinzufügen**, auch wenn ein Team fehlt. Sind die Tage eines Teams niemandem zugewiesen, lässt sich die Arbeit des anderen Teams dennoch planen. Das Enddatum bleibt offen. Ist niemand zugewiesen, erscheint die Anfrage unter **Zu vervollständigen**. Die Tage des Fachbereichs wirken sich nur auf die Termine aus, wenn die Roadmap sie berücksichtigt.

Mit **Aufwand anpassen** ändern Sie die Simulation. Die Anfrage bleibt unverändert. Wählen Sie vor der Freigabe des Plans **Anfrage entfernen**. Die Simulation erstellt kein Projekt.

### Die Übersicht

Die Projekte sind nach Rang aufgelistet, mit ihrer Priorität und der Abweichung zwischen berechnetem und geplantem Ende. Jeder Balken zeigt die Arbeitswochen, die Wochen, in denen ein Projekt verschoben oder pausiert ist (schmal), die geplanten Termine (eine Linie unter dem Balken) und die Frist (eine Raute, gefüllt, wenn sie verfehlt wird). Schraffierte Balken markieren ein verspätetes Projekt. Unter den Projekten zeigt das Auslastungsband die Auslastung jedes Teams im Verhältnis zu seiner Kapazität pro Woche, und die jeder Person, wenn Sie die Portfolio-Berichte lesen. Wechseln Sie mit dem Maßstab-Umschalter zwischen **Wochen** und **Monate**.

**Vorrang wegen Frist**. Würde ein Projekt auf seinem regulären Rang die Frist verfehlen, teilt ihm der Planer vorrangig Arbeitszeit zu. Der Rang bleibt gleich. Reicht die Zeit nicht aus, zeigt die Übersicht die verbleibende Verspätung.

### Gespeicherte Versionen ansehen

Öffnen Sie nach der ersten Bestätigung **Versionen** in der Roadmap. Wählen Sie eine Version, um die gespeicherte Reihenfolge, die Einstellungen und die Termine der weiterhin zugänglichen Projekte zu sehen. **Vor der ersten Bestätigung** zeigt die ursprünglichen Plantermine. Ein Strich bedeutet, dass die Version keinen Termin für dieses Projekt enthält.

**Spätere Endtermine** zeigt Projekte, deren heute geplantes Ende nach dem gespeicherten Ende liegt. Beide Termine müssen vorliegen. Der Filter gilt nur für die Tabelle.

**Mit dieser Version simulieren** übernimmt die gesamte Reihenfolge und die Einstellungen mit aktuellen Projekten und Verfügbarkeiten. Prüfen Sie die neuen Termine vor der Bestätigung. Kad kann auch Versionen auflisten und Projekte mit verschobenem Endtermin seit der Bestätigung nennen.

Bitten Sie Kad, eine Frist zu testen, ein Projekt vorzuziehen, eine Anfrage hinzuzufügen oder eine Einstellung zu ändern. Welche Projekte würden etwa später enden, wenn jede Person nur ein Projekt gleichzeitig bearbeitet? Kad vergleicht zwei Simulationen derselben Woche. Öffnen Sie den persönlichen Link, um das Ergebnis zu prüfen. Die Simulation speichert keine Termine.

### Seitenbereiche

Klicken Sie auf ein Projekt, eine Person oder die Kennzahl **Zu vervollständigen**, um den Eigenschaftenbereich rechts auf der Seite zu öffnen, wie auf einer Datensatzseite. Die Übersicht nimmt die verbleibende Breite ein und bleibt bedienbar: Klicken Sie auf eine andere Zeile, um sie zu erklären. Ziehen Sie den Rand des Bereichs, um ihn zu verbreitern; die Breite bleibt erhalten. Schließen Sie den Bereich mit seinem Reiter, seinem Kreuz oder mit **Esc**.

- **Warum dieses Datum** (ein Projekt): Rang, Priorität (**—**, wenn das Projekt keine hat), Status, Teamarbeit, Beginn, erste Arbeitswoche und Ende; seine kritische Ressource, mit den noch zu leistenden Tagen und ihren Tagen pro Woche; die Wochen, um die es verschoben oder pausiert wurde, und durch welche Projekte; die Wartezeit zwischen Beginn und erster Arbeitswoche; ob es wegen seiner Frist Vorrang hat; seine Frist, eingehalten oder verfehlt (ein Projekt ohne berechnetes Ende verfehlt sie), und was ihm fehlt; sein geplantes Ende, eingehalten oder um eine Anzahl Wochen verspätet; die Projekte, auf die es wartet; und die Auslastung jeder Person darauf. Der Projektname führt zum Projekt. Ohne die Portfolio-Berichte ist die kritische Ressource ein Team.
- **Person** (mit den Portfolio-Berichten): Verfügbarkeit in Tagen pro Woche, die Projekte, an denen die Person arbeitet, mit ihren Tagen und dem Datum, an dem ihre Arbeit an jedem endet, die Woche, ab der wieder mehr als die Hälfte ihrer Verfügbarkeit frei ist, und jedes Projekt, dessen kritische Ressource sie ist, die verspäteten mit **(verspätet)** markiert. Projekte, an denen die Person nicht arbeitet, werden in der Übersicht abgeblendet, solange sie ausgewählt ist. Ohne die Portfolio-Berichte lässt sich eine Teamzeile nur auf- und zuklappen.
- **Zu vervollständigen**: eine Zeile pro Art von Lücke, mit den betroffenen Projekten oder Personen. Ein Projekt ohne Aufwand führt zu seinem Reiter **Aufwand**, ein Projekt ohne benannte Personen zu seinem Team und eine Verfügbarkeit auf dem Standardwert zum Mitwirkenden (wenn Sie Mitwirkende öffnen dürfen). Neben einer Person ohne Mitwirkendenprofil öffnet **Erstellen** die Seite der Mitwirkenden mit dem Dialog zum Hinzufügen für diese Person, sofern Sie Mitwirkende hinzufügen dürfen. Projekte, die Sie nicht einsehen können, erscheinen als Anzahl.

### Die Roadmap von einem Projekt oder Mitwirkenden aus öffnen

Das Roadmap-Symbol in der Kopfzeile eines Projekts oder eines Mitwirkenden öffnet diese Seite mit diesem Datensatz ausgewählt und seinem Bereich geöffnet. Ist das Projekt nicht in der Roadmap, sagt die Seite das, und auch warum, wenn es pausiert oder nicht berechnet ist (zum Beispiel ohne Aufwand).

### Teamarbeit { #teamwork }

Bei gemeinsamer Arbeit sind die Beteiligten gleichzeitig am Projekt tätig. Bei getrennter Arbeit kann jede Person ihren Anteil beginnen, sobald sie Zeit hat.

### Auslastung exportieren

Mit Leserechten für Portfolioberichte wählen Sie neben der Zeitskala **Auslastung exportieren**. Für CSV wählen Sie Personen oder Teams. Excel enthält beide Tabellen und die Einstellungen. Jeder Montag steht für eine Woche. Der Prozentsatz gibt den Anteil der verplanten an den verfügbaren Tagen an. Ohne Kapazität bleibt die Zelle leer. In einer Simulation übernimmt der Export Ihre Auswahl, ohne sie zu speichern.

---

## Zeitplan-Modus

Verwenden Sie den Zeitplan-Modus für direkte Planungsbearbeitungen.

### Was Sie tun können
- Projekte, Abhängigkeiten und optionale Meilensteine anzeigen
- Nach einer oder mehreren Kategorien und Status filtern
- Zeitfenster wählen: 1 Monat, 3 Monate, 6 Monate oder 1 Jahr
- Zeitlich vor-/zurücknavigieren oder auf **Heute** zurücksetzen
- Wählen Sie **Als Bild exportieren** für eine PNG-Datei mit Datum für den gesamten gewählten Zeitraum. Sie enthält alle gefilterten Projekte, ihre Abhängigkeiten und die eingeblendeten Meilensteine.
- Projektbalken ziehen, um geplante Start- und Endtermine zu aktualisieren. Dafür ist `portfolio_projects:contributor` erforderlich. Mit `portfolio_projects:reader` bleiben die Balken an ihrem Platz und ein Doppelklick öffnet das Projekt.

### Anzeigeverhalten
- Das Diagramm zentriert sich um heute mit etwa **25 % Vergangenheit / 75 % Zukunft**, wenn es auf den aktuellen Zeitraum zurückgesetzt wird.
- Meilensteine werden angezeigt, sind aber nicht ziehbar.
