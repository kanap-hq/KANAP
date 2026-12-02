# Stammdaten einfrieren und Jahreskennzahlen kopieren

Zwei Werkzeuge der [Budget-Einstellungen](budget-operations.md) verwalten die Kennzahlen von Unternehmen und Abteilungen über Geschäftsjahre hinweg: **Stammdaten einfrieren** und **Jahreskennzahlen kopieren**. Nutzen Sie sie, um finalisierte Zahlen zu sperren, eine Baseline in die Planung des nächsten Jahres zu übernehmen oder zu prüfen, was eingefroren ist und was nicht.

Die Jahreskennzahlen sind Mitarbeiterzahl, IT-Benutzer und Umsatz der Unternehmen sowie die Mitarbeiterzahl der Abteilungen. Sie gehören zu den Stammdaten, und der Budgetzyklus friert sie ein und schreibt sie fort. Deshalb stehen die beiden Werkzeuge bei den anderen Budgetvorgängen.

## Wo Sie es finden

- Modul: **Budgetverwaltung**
- Pfad: **Budgetverwaltung > Einstellungen**, Abschnitt **Vorgänge**, Karten **Stammdaten einfrieren** und **Jahreskennzahlen kopieren**
- Berechtigungen:
  - Zugriff auf das Budget (Stufe Leser für Budget oder für Budgeteinstellungen und -operationen) sowie eines der Rechte `companies:admin`, `departments:admin` oder `budget_ops:admin`
  - Die Karten sind für andere Benutzer ausgeblendet

Die Stammdaten haben keinen eigenen Administrationseintrag.

---

## Stammdaten einfrieren

Verwenden Sie dieses Werkzeug, um Unternehmens- und Abteilungskennzahlen für ein bestimmtes Jahr zu sperren oder freizugeben. Das Einfrieren verhindert versehentliche Bearbeitungen, nachdem Daten finalisiert wurden: nützlich beim Jahresabschluss, während Audits oder vor dem Start des nächsten Budgetzyklus.

### Funktionsweise

1. Wählen Sie das **Jahr**, das Sie verwalten möchten (Bereich umfasst das Vorjahr bis fünf Jahre voraus)
2. Aktivieren Sie unter **Datenquellen** die Geltungsbereiche, auf die Sie wirken möchten: **Unternehmen**, **Abteilungen** oder beides
3. Klicken Sie auf **Daten einfrieren** zum Sperren. Eine Bestätigung nennt das Jahr und die Bereiche und weist darauf hin, dass ihre Kennzahlen nicht mehr erfasst oder geändert werden können, bis sie freigegeben werden. Bestätigen Sie mit **Daten einfrieren**
4. Klicken Sie auf **Daten freigeben** zum Entsperren. Die Freigabe gilt sofort, ohne Bestätigung

**Daten einfrieren** wirkt auf die aktivierten Bereiche, die noch bearbeitbar sind, und **Daten freigeben** auf die aktivierten Bereiche, die eingefroren sind: Jede Schaltfläche ist deaktiviert, wenn sich keiner der aktivierten Bereiche ändern würde. Ein bereits eingefrorener Bereich behält die Person und das Datum seines ersten Einfrierens.

Das Ergebnis erscheint neben den Schaltflächen. Unter den Optionen zeigt die Seite den Zustand jedes Bereichs für das Jahr:

- **Eingefroren von**, dann der Name der Person, die eingefroren hat, und das Datum: Daten sind für dieses Jahr schreibgeschützt. Nur **Eingefroren**, wenn die Person keinen Namen hat
- **Bearbeitbar**: Daten können noch geändert werden

Jedes Einfrieren und jede Freigabe wird im Audit-Protokoll erfasst. Das Einfrieren eines bereits eingefrorenen Bereichs erfasst nichts.

### Was das Einfrieren beeinflusst

Das Einfrieren sperrt die Jahreskennzahlen im **Details**-Tab von Unternehmen (Mitarbeiterzahl, IT-Benutzer, Umsatz) oder Abteilungen (Mitarbeiterzahl). Es beeinflusst nicht:

- Den Übersichts-Tab (Name, Beschreibung und andere allgemeine Felder)
- OPEX- oder CAPEX-Zeilen

### Berechtigungen

Sie benötigen Admin-Zugriff auf den relevanten Bereich zum Einfrieren oder Freigeben:

| Bereich | Erforderliche Berechtigung |
|---------|---------------------------|
| Unternehmen | `companies:admin` oder `budget_ops:admin` |
| Abteilungen | `departments:admin` oder `budget_ops:admin` |

Wenn Sie nur für einen Bereich Administrator sind, ist der andere Bereich ausgegraut. Der Einfrierstatus beider Bereiche bleibt sichtbar.

---

## Jahreskennzahlen kopieren

Kopieren Sie Unternehmens- und Abteilungskennzahlen von einem Geschäftsjahr in ein anderes. Die Seite zeigt vor dem Kopieren eine Vorschau jeder Zeile, sodass Sie immer wissen, was überschrieben wird.

### Funktionsweise

1. Wählen Sie ein **Quelljahr** (woher die Werte gelesen werden)
2. Wählen Sie **Datenquellen**: Unternehmen, Abteilungen oder beides
3. Wählen Sie ein **Zieljahr** (wohin die Werte geschrieben werden)
4. Wenn Unternehmen ausgewählt ist, wählen Sie, welche **Unternehmenskennzahlen** kopiert werden sollen: jede Kombination aus Mitarbeiterzahl, IT-Benutzer und Umsatz
5. Überprüfen Sie die Vorschau, die die Seite von selbst berechnet
6. Klicken Sie auf **Daten kopieren** und bestätigen Sie. Die Bestätigung wiederholt den Satz der Vorschau

Die Optionen bleiben gesperrt, solange das Kopieren läuft.

Das Ergebnis erscheint neben der Schaltfläche und bleibt, bis Sie eine Option ändern: wie viele Werte in das Zieljahr geschrieben wurden (**5 Werte in 2027 geschrieben.**), dann die übersprungenen Zeilen mit ihrem Grund, oder der Grund, warum das Kopieren abgelehnt wurde. Das Raster zeigt dann, was das Kopieren getan hat, und **Daten kopieren** bleibt deaktiviert, bis sich eine Option ändert.

### Die Vorschau

Die Seite berechnet die Vorschau, sobald die Optionen vollständig sind, und erneut bei jeder geänderten Option. Während der Berechnung sind die Zeilen abgeblendet, und der Satz über dem Raster zeigt **Berechnung…**. Schlägt sie fehl, sagt ein Satz dies, mit **Erneut versuchen**.

Ein Satz fasst die Vorschau zusammen, mit **Daten kopieren** rechts daneben, zum Beispiel „118 Werte werden in 2027 geschrieben, 102 davon anstelle eines vorhandenen Werts. 16 Zeilen werden nicht kopiert. Dies kann nicht rückgängig gemacht werden.“ Ein Wert, der bereits dem neuen entspricht, zählt nicht als ersetzt. Ohne Datenquelle oder ohne Unternehmenskennzahl fragt der Satz danach.

Unter dem Satz filtern Schaltflächen die Zeilen, jede mit ihrer Anzahl: **Alle**, **Zu kopieren**, **Zu ersetzen** und **Nicht kopiert**. Eine Gruppe ohne Zeilen erscheint nicht. Das Raster zeigt alle Zeilen, in der Reihenfolge der Seite (nach Unternehmen oder Abteilung, dann nach Kennzahl). Eine Zeile, die das Kopieren unverändert lässt, erscheint grau, und ein neuer Wert, der einen vorhandenen ersetzt, ist fett.

| Spalte | Was sie zeigt |
|--------|---------------|
| **Name** | Entitätsname |
| **Typ** | Unternehmen oder Abteilung |
| **Kennzahl** | Mitarbeiterzahl, IT-Benutzer oder Umsatz |
| **Quellwert** | Der Wert aus dem Quelljahr |
| **Aktuelles Ziel** | Der bestehende Wert im Zieljahr (falls vorhanden) |
| **Neuer Wert** | Der Wert, der geschrieben wird |
| **Status** | „Bereit zum Kopieren“, „Kopiert“ nach dem Kopieren, oder der Grund, warum die Zeile übersprungen wurde |

Zeilen werden übersprungen, wenn das Quelljahr keine Kennzahlen für das Unternehmen oder die Abteilung enthält (**Keine Daten für das Quelljahr**) oder wenn ihr Schreiben beim Kopieren fehlgeschlagen ist (**Die Kennzahlen konnten nicht kopiert werden**).

### Schutz eingefrorener Daten

Sie können keine Daten in ein eingefrorenes Jahr kopieren. Wenn das Zieljahr für Unternehmen oder Abteilungen eingefroren ist, erscheint ein Fehlerbanner, es wird keine Vorschau berechnet, und **Daten kopieren** ist deaktiviert. Geben Sie zuerst das Zieljahr mit **Stammdaten einfrieren** frei.

### Export

Die Export-Schaltfläche am Ende der Optionen lädt die Vorschau als CSV- oder Excel-Datei herunter: was das Kopieren mit den angezeigten Jahren, Quellen und Kennzahlen tun würde. Das ist praktisch für Offline-Überprüfung oder zum Teilen mit Kollegen vor dem Festschreiben. Nach dem Kopieren ist die Schaltfläche deaktiviert: Die Tabelle zeigt dann, was das Kopieren getan hat, was die Vorschau nicht mehr beschreibt. Die Dateien, die die Stammdatenseiten importieren, sind unter [CSV- und Excel-Dateien](csv-files.md) beschrieben.

### Berechtigungen

Es gelten die gleichen Regeln wie beim Einfrieren:

| Bereich | Erforderliche Berechtigung |
|---------|---------------------------|
| Unternehmen | `companies:admin` oder `budget_ops:admin` |
| Abteilungen | `departments:admin` oder `budget_ops:admin` |

Wenn Sie nur Zugriff auf einen Bereich haben, ist der andere in der Datenquellen-Auswahl ausgegraut.

---

## Häufige Szenarien

### Finalisierte Jahresend-Daten schützen

Ihr Budget 2025 ist genehmigt. Sperren Sie es, damit niemand versehentlich die Zahlen ändert.

1. Öffnen Sie **Budgetverwaltung > Einstellungen > Stammdaten einfrieren**
2. Wählen Sie Jahr **2025**
3. Aktivieren Sie **Unternehmen** und **Abteilungen**
4. Klicken Sie auf **Daten einfrieren** und bestätigen Sie

Alle Unternehmens- und Abteilungskennzahlen für 2025 sind jetzt schreibgeschützt, bis Sie sie freigeben.

### Budget des nächsten Jahres vorbereiten

Sie möchten die 2026-Planung mit der Mitarbeiterzahl und dem Umsatz von 2025 als Baseline starten.

1. Öffnen Sie **Budgetverwaltung > Einstellungen > Jahreskennzahlen kopieren**
2. Setzen Sie **Quelljahr** auf **2025** und **Zieljahr** auf **2026**
3. Wählen Sie unter **Datenquellen** **Unternehmen**
4. Wählen Sie unter **Unternehmenskennzahlen** **Mitarbeiterzahl** und **Umsatz** (deaktivieren Sie IT-Benutzer, wenn nicht benötigt)
5. Überprüfen Sie die Vorschau
6. Klicken Sie auf **Daten kopieren** und bestätigen Sie

Alle Unternehmen tragen jetzt die Mitarbeiterzahl und den Umsatz von 2025 ins Jahr 2026. Passen Sie einzelne Werte nach Bedarf an.

### Korrektur eingefrorener Daten

Sie haben 2025 eingefroren, aber einen Fehler in der Mitarbeiterzahl eines Unternehmens entdeckt.

1. Öffnen Sie **Budgetverwaltung > Einstellungen > Stammdaten einfrieren**
2. Wählen Sie Jahr **2025**, aktivieren Sie **Unternehmen** und klicken Sie auf **Daten freigeben**
3. Bearbeiten Sie die Mitarbeiterzahl des Unternehmens unter **Stammdaten > Unternehmen > Details**
4. Kehren Sie zu **Stammdaten einfrieren** zurück und frieren Sie 2025 Unternehmen erneut ein

---

## Häufig gestellte Fragen

**Was passiert, wenn ich versuche, ein eingefrorenes Jahr zu bearbeiten?**
Der Details-Tab für Unternehmen oder Abteilungen wird für dieses Jahr schreibgeschützt. Sie sehen eine Meldung, dass die Daten eingefroren sind. Geben Sie sie frei, um Änderungen vorzunehmen.

**Beeinflusst das Einfrieren OPEX- oder CAPEX-Zeilen?**
Nein. Das Einfrieren sperrt nur Jahreskennzahlen (Mitarbeiterzahl, IT-Benutzer, Umsatz) bei Unternehmen und Abteilungen. OPEX- und CAPEX-Zeilen sind nicht betroffen.

**Kann ich Daten in ein eingefrorenes Jahr kopieren?**
Nein. Das Kopier-Werkzeug zeigt einen Fehler und deaktiviert die Aktionsschaltflächen. Geben Sie zuerst das Zieljahr frei.

**Was passiert, wenn das Ziel bereits Werte hat?**
Die Kopieroperation überschreibt sie. Die Vorschau und die Bestätigung nennen, wie viele Werte ersetzt werden, und die Spalte **Aktuelles Ziel** zeigt jeden davon.

**Kann ich eine Kopie rückgängig machen?**
Nein. Kopieroperationen sind nicht umkehrbar. Wenn Sie ein Sicherheitsnetz benötigen, exportieren Sie die Daten des Zieljahres vor dem Kopieren als CSV oder Excel.

**Warum werden einige Zeilen übersprungen?**
Zeilen werden übersprungen, wenn das Quelljahr keine Kennzahlen für das Unternehmen oder die Abteilung enthält oder wenn ihr Schreiben beim Kopieren fehlgeschlagen ist. Die Zahl **Übersprungen** listet die Gründe auf, und die Spalte **Status** zeigt, welcher für jede Zeile zutrifft.

**Kann ich nur bestimmte Unternehmen oder Abteilungen kopieren?**
Nein. Das Werkzeug kopiert alle Entitäten für die ausgewählten Bereiche und Kennzahlen. Für selektive Aktualisierungen verwenden Sie stattdessen Export und Import der Seiten Unternehmen oder Abteilungen.

**Erstellt die Kopie neue Unternehmen oder Abteilungen?**
Nein. Es kopiert die Kennzahlen der Unternehmen und Abteilungen, die bereits existieren. Ein Unternehmen oder eine Abteilung mit Kennzahlen im Quelljahr und ohne Kennzahlen im Zieljahr erhält sie im Zieljahr. Die Kennzahlen eines Unternehmens für ein Jahr enthalten immer eine Mitarbeiterzahl: Wenn **Mitarbeiterzahl** nicht ausgewählt ist, schreibt das Kopieren für ein solches Unternehmen trotzdem die Mitarbeiterzahl des Quelljahres, und die Vorschau zeigt diese Zeile unter den Zeilen, die kopiert werden. Ein Unternehmen oder eine Abteilung ohne Kennzahlen im Quelljahr wird übersprungen.

**Wer kann den Einfrierstatus sehen?**
Jeder, der diese Seite öffnen kann, also Personen mit Zugriff auf das Budget, die Administratoren von Unternehmen, Abteilungen oder von Budgeteinstellungen und -operationen sind. Jeder Administrator friert seinen eigenen Bereich ein oder gibt ihn frei. Das Einfrieren der Budgetspalten hat eine eigene Seite, die Leser von Budgeteinstellungen und -operationen schreibgeschützt öffnen. Siehe [Daten einfrieren / auftauen](budget-operations.md#daten-einfrieren-auftauen).

**Kann ich zukünftige Jahre einfrieren?**
Ja. Die Jahrauswahl umfasst einen Bereich vom letzten Jahr bis fünf Jahre voraus. Das Einfrieren eines zukünftigen Jahres ist nützlich, um genehmigte Budgets vor Beginn des Geschäftsjahres zu sperren.

---

## Tipps

- **Immer die Vorschau lesen**: Prüfen Sie die Zeilen **Zu ersetzen** vor dem Festschreiben, um versehentliche Überschreibungen zu vermeiden
- **Nach Genehmigung einfrieren**: sperren Sie Daten, sobald Budgets unterzeichnet sind, um Abweichungen zu verhindern
- **Vorübergehend freigeben**: nehmen Sie Ihre Korrektur vor und frieren Sie dann sofort wieder ein
- **Früh kopieren**: starten Sie den nächsten Planungszyklus, indem Sie die Kennzahlen des aktuellen Jahres nach vorne kopieren und dann für erwartete Änderungen anpassen
- **Berechtigungen prüfen**: wenn ein Bereich ausgegraut ist, bitten Sie einen Administrator, Ihnen die richtige Zugriffsstufe zu gewähren
