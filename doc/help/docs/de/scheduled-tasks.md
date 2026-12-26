# Geplante Aufgaben

Die Seite Geplante Aufgaben listet jeden wiederkehrenden Hintergrundjob auf, den Kadratis nach einem Cron-Zeitplan ausführt: Bereinigungen, periodische Synchronisierungen, Zusammenfassungs-E-Mails, Aufbewahrungsdurchsetzung und so weiter. Von hier aus können Sie einen Job anhalten, den Ausführungszeitpunkt ändern, ihn auf Anforderung auslösen und den Verlauf jeder kürzlichen Ausführung einsehen.

## Wo Sie es finden

- Modul: **Administration**
- Pfad: **Administration → Installation → Geplante Aufgaben**
- Route: `/admin/installation/scheduled-tasks` (die frühere Adresse `/admin/scheduled-tasks` führt dorthin)
- Zugriff: auf einer On-Premise-Installation die Rolle **Administrator** mit Zugriff auf alle Daten; im gehosteten Dienst der Plattformadministrator, auf dem Plattform-Host. Alle anderen sehen die Seite Zugriff verweigert.

## Die Aufgabenliste

Die Seite ist eine einzelne Tabelle, die sich alle 15 Sekunden automatisch aktualisiert, sodass Sie sie geöffnet lassen können, während Sie einen Job abwarten.

**Spalten**:

- **Name**: die interne Kennung der Aufgabe (zum Beispiel `purge-stale-conversations`), darunter eine kurze Zusammenfassung dessen, was die Aufgabe tut
- **Zeitplan**: der Cron-Ausdruck, in einem bearbeitbaren Feld. Häufige Muster werden unter dem Feld in Klartext angezeigt („Täglich um 3 Uhr", „Alle 15 Minuten", „Sonntags um 4 Uhr").
- **Aktiviert**: schaltet die Aufgabe ein oder aus, ohne den Zeitplan zu ändern
- **Letzte Ausführung**: wann die Aufgabe zuletzt gestartet wurde, darunter die Dauer dieser Ausführung (`ms`, `s` oder `m` je nach Länge)
- **Status**: farbiger Indikator für die letzte Ausführung: **Erfolgreich**, **Fehlgeschlagen**, **Läuft** oder **Nie ausgeführt**
- **Aktionen**: pro Zeile verfügbare Steuerelemente (siehe unten)

Änderungen werden von selbst gespeichert. Oben auf der Seite steht **Wird gespeichert…**, dann **Gespeichert**, oder **Nicht gespeichert**, wenn eine Änderung abgelehnt wurde.

### Einen Zeitplan bearbeiten

Geben Sie einen Standard-Cron-Ausdruck mit 5 Feldern (`Minute Stunde Tag-des-Monats Monat Wochentag`) in das Feld **Zeitplan** ein.

- Der Zeitplan wird kurz nach dem Ende der Eingabe gespeichert, wenn Sie das Feld verlassen oder wenn Sie **Enter** drücken.
- Ein Ausdruck, den der Server ablehnt, wird nicht gespeichert: Der Grund erscheint unter dem Feld, und das Feld zeigt wieder den vorherigen Zeitplan. Die Aufgabe läuft weiter nach diesem.
- Ein leeres Feld wird nicht gespeichert.

Wenn der Ausdruck einem bekannten Muster entspricht, erscheint die Klartext-Bezeichnung unter dem Feld.

### Eine Aufgabe aktivieren und deaktivieren

Schalten Sie den Schalter **Aktiviert** um, um eine Aufgabe anzuhalten oder fortzusetzen. Deaktivierte Aufgaben werden nicht mehr nach dem Cron-Zeitplan ausgeführt, können aber weiterhin manuell aus der Aktionen-Spalte ausgelöst werden. Kann die Änderung nicht gespeichert werden, springt der Schalter in seine vorherige Stellung zurück und der Grund erscheint unter dem Namen der Aufgabe.

### Eine Aufgabe auf Anforderung ausführen

Die Aktion **Jetzt ausführen** (Wiedergabesymbol) löst die Aufgabe sofort aus, unabhängig vom Zeitplan. Eine Bestätigung erscheint am unteren Bildschirmrand und die Zeile wird aktualisiert, sobald die Ausführung beginnt und abgeschlossen ist. Kann die Aufgabe nicht gestartet werden, erscheint der Grund über der Tabelle.

Dies ist das richtige Steuerelement für:

- Validierung einer gerade bereitgestellten Korrektur
- Erzwingen einer Synchronisierung nach einem Datenimport
- Smoke-Test eines Jobs vor dem erneuten Aktivieren

### Den Ausführungsverlauf anzeigen

Die Aktion **Verlauf anzeigen** (Uhrsymbol) öffnet einen Dialog mit den letzten Ausführungen dieser Aufgabe.

Jede Ausführungszeile zeigt:

- **Gestartet**: wann die Ausführung begann
- **Status**: Erfolgreich, Fehlgeschlagen oder Läuft
- **Dauer**: wie lange die Ausführung dauerte
- **Details**: eine kurze strukturierte Zusammenfassung bei Erfolg oder die Fehlermeldung bei Fehler. Lange Fehlermeldungen werden in der Tabelle abgeschnitten; der vollständige Text bleibt im zugrunde liegenden Datensatz erhalten.

Eine Paginierung erscheint unter der Liste, wenn es mehr als 20 Ausführungen gibt. **Schließen**, das X-Symbol in seiner Kopfzeile oder **Escape** schließt den Dialog.

## Aufgaben der externen Datenquellen

Die Aufgabe `vulnerability-feed` (die NVD, die CVE.org-Liste und die von Herstellern angekündigten Korrekturen) und die Aufgabe `vulnerability-signals` (CISA, ENISA und EPSS) stehen immer in der Liste, auch auf einer On-Premise-Installation. Solange die Schwachstellen unter [Externe Datenquellen](external-feeds.md) ausgeschaltet sind, endet eine Ausführung der einen oder anderen, geplant oder über **Jetzt ausführen**, sofort als Erfolg, mit Details, die sagen, dass der Schwachstellen-Abruf ausgeschaltet ist, und liest nichts.

## Tipps

- **Vor dem Debuggen anhalten**: Wenn sich eine Aufgabe falsch verhält, deaktivieren Sie sie zuerst, damit sie nicht weiter ausgeführt wird, während Sie untersuchen. Verwenden Sie **Jetzt ausführen**, um Korrekturen zu testen, ohne auf den nächsten geplanten Tick zu warten.
- **Lesen Sie die Ausführungsdetails**: Fehler enthalten oft genug Kontext (Datensatzanzahlen, Fehlermeldungen), um auf die Grundursache hinzuweisen, ohne in Server-Logs einzutauchen. Öffnen Sie den Ausführungsverlauf, bevor Sie sich per SSH auf einem Server anmelden.
- **Nutzen Sie Klartext-Prüfungen**: Wenn eine Zeitplan-Bezeichnung nicht dem entspricht, was Sie erwarten, ist der Cron-Ausdruck wahrscheinlich falsch. Die freundliche Übersetzung greift nur bei bekannten Mustern, sodass eine ungewohnte Bezeichnung eine nützliche Plausibilitätsprüfung Ihrer eigenen Eingabe ist.
