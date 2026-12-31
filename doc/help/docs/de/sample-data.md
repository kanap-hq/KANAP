# Beispieldaten

Auf der Seite Beispieldaten lernen Sie Kadratis mit einem fertigen Datensatz kennen. Sie füllt einen leeren Arbeitsbereich mit Fromage & Co, einem fiktiven Käsehersteller, sodass Sie sehen, wie Budgets, Anwendungen, Verträge und Projekte zusammenspielen, bevor Sie Ihre eigenen Daten erfassen. Wenn Sie genug erkundet haben, löscht eine einzige Aktion alles und versetzt den Arbeitsbereich in seinen Ausgangszustand zurück.

## Wo Sie die Seite finden

- Modul: **Administration** › **Beispieldaten**
- Route: `/admin/sample-data`
- Wer sie nutzen kann: Benutzer mit der Rolle **Administrator**. Eine Berechtigungsstufe eines Moduls, auch `admin`, gewährt keinen Zugriff.
- Nur in Cloud-Arbeitsbereichen verfügbar. Installationen auf Ihren eigenen Servern haben diese Seite nicht.

Die Seite ist auf dem Plattform-Host nicht verfügbar. Sie wirkt immer auf den Arbeitsbereich, in dem Sie angemeldet sind.

## Was der Beispieldatensatz enthält

Der Datensatz beschreibt Fromage & Co, einen fiktiven Käsehersteller:

- **4 Unternehmen** in Frankreich, den Niederlanden, Italien und den Vereinigten Staaten
- **19 fiktive Benutzer**, die sich nicht anmelden können und keine E-Mails erhalten
- **Anwendungen und ihre Landschaft**: 54 Anwendungen mit ihren Bereitstellungen, 19 Schnittstellen aller Typen, 16 Verbindungen und das Netzwerk jedes Standorts. Einige Schnittstellen führen zu Partnern: Bank, Spediteur, Händler, Lohnabrechnungsdienstleister
- **Supportende mit Plan**: fünf Systeme, deren Support abgelaufen ist oder bald endet, jeweils mit dem Projekt verknüpft, das sich darum kümmert. Einige dieser Projekte enden nach dem Termin, und der Bericht weist darauf hin
- **Die Software von drei Servern**: zwanzig Installationen aus einer Inventardatei. Einige haben bekannte Schwachstellen, und vier Programme warten auf Ihre Entscheidung
- **Verträge, das Budget des laufenden Jahres, Projekte und Aufgaben**
- **Ein Jahr geplante Arbeit**: rund zwanzig Projekte mit ihren Teams, einige mit Phasen und Meilensteinen. Dazu kommen die Kompetenzen und die Verfügbarkeit von fünfzehn Mitwirkenden, sechs Monate erfasste Zeit und zwei gespeicherte Versionen der Roadmap
- **Budgetzeilen, nach den [empfohlenen Dimensionen](analytics.md#empfohlene-dimensionen) klassifiziert**: Jede Zeile hat eine Kostenart und einen IT-Bereich, CAPEX-Zeilen und Build-Zeilen haben einen Zweck, und CAPEX-Zeilen eine Priorität. Der Satz fügt außerdem **Wiederkehr**, **Geschäftsbereich** und **Budgetreferenz** mit ihren Werten in der Sprache des Arbeitsbereichs hinzu

Öffnen Sie im Workday-Projekt den Reiter [Kosten](portfolio-projects.md#costs). Vergleichen Sie das eingefrorene Budget mit den Istkosten aus sechs Monaten Zeiterfassung und den voraussichtlichen Gesamtkosten. Die Schulungskosten kamen erst nach dem Einfrieren des Budgets hinzu.

Die Datumsangaben richten sich nach dem laufenden Jahr, sodass das Budget immer aktuell wirkt. Projekte, Anfragen und ihre Aufgaben werden ab dem Tag des Ladens datiert. So hat die Roadmap immer etwas zu erzählen. Die Teams sind in den nächsten drei Monaten zu 80 bis 90 % ausgelastet. Drei Projekte sind im Verzug, und die Roadmap nennt die Person, auf die jedes wartet. Zwei Fristen sind nicht zu halten, und eine Anfrage würde zwei andere Projekte nach hinten schieben. Das Laden dauert etwa eine Minute.

Der Datensatz wird in der Sprache des Arbeitsbereichs geladen: Englisch, Französisch, Deutsch oder Spanisch (Englisch für jede andere Sprache). Titel, Beschreibungen, Labels der Aufgaben, Vorfälle und Dokumente sind übersetzt. Asset-Typen, die der Datensatz hinzufügt, sind in dieser Sprache benannt. Die Namen von Unternehmen, Personen, Lieferanten und Anwendungen bleiben unverändert, und einige lokale Namen der französischen, niederländischen und italienischen Unternehmen behalten ihre eigene Sprache. Nach dem Löschen erfolgt ein neues Laden in derselben Sprache.

Die fiktiven Benutzer haben weder ein Passwort noch Zugriff. Sie sorgen dafür, dass Verantwortliche, Zuständige und Projektteams realistisch aussehen. Kadratis sendet ihnen keine E-Mails, und das Löschen entfernt sie.

## Beispieldaten laden

Beispieldaten werden nur in einen leeren Arbeitsbereich geladen. Ein Arbeitsbereich gilt als leer, wenn er nichts von Folgendem enthält:

- Geschäftsdaten wie Anwendungen, Assets, Verträge, Budgetzeilen, Projekte, Anfragen oder Aufgaben
- Stammdaten über das hinaus, womit ein neuer Arbeitsbereich startet: zusätzliche Unternehmen, Lieferanten, Kontakte, Abteilungen, Kostenstellen oder Standorte
- Konfiguration, die Sie hinzugefügt haben: ein eigener Kontenplan, Analysekategorien, Portfolio-Klassifizierung, zusätzliche Arbeitstagekalender, Integrationen oder KI-Agenten
- Dokumente außerhalb der Vorlagenbibliothek

Was ein neuer Arbeitsbereich selbst anlegt (sein erstes Unternehmen, der Standard-Kontenplan, der Kalender seines Landes und die empfohlenen Dimensionen), zählt nicht mit.

**So laden Sie den Datensatz**:

1. Öffnen Sie **Administration** › **Beispieldaten**.
2. Klicken Sie auf **Beispieldaten laden**.
3. Lesen Sie die Zusammenfassung im Dialog und bestätigen Sie mit **Beispieldaten laden**.

Die Seite zeigt den Ladevorgang Schritt für Schritt (zum Beispiel „Schritt 4 von 21: Kontenpläne“), und der Status wechselt am Ende zu **Geladen**. Die Statusleiste zeigt dann, wann die Daten geladen wurden und von wem. Alles, was Sie in Kadratis sehen, wird mit den neuen Daten aktualisiert.

**Wenn das Laden nicht möglich ist**, zeigt die Seite die Schaltfläche **Beispieldaten laden** nicht an. Sie nennt den Grund:

- Der Arbeitsbereich enthält bereits Daten. Die Seite listet dann jede Objektart auf, die dem Laden im Weg steht, mit ihrer Anzahl und einem Link zu ihrer Liste, zum Beispiel **Anwendungen (4)**, **Lieferanten (1)**. Entfernen Sie sie, um die Beispieldaten zu laden, oder arbeiten Sie ohne sie weiter. Während der Testphase können Sie den Arbeitsbereich auch löschen (siehe unten).
- Das Abonnement ist eingefroren.
- Die Testphase ist beendet.

Das Banner auf der Startseite bleibt dann ausgeblendet. Das Löschen geladener Beispieldaten bleibt in einem eingefrorenen Arbeitsbereich möglich (siehe unten).

**Wenn das Laden fehlschlägt**, versetzt Kadratis den Arbeitsbereich selbstständig in seinen Ausgangszustand zurück. Der Status zeigt **Laden fehlgeschlagen** mit dem Datum, und die Seite nennt den Grund. Klicken Sie auf **Erneut versuchen**, um einen neuen Ladevorgang zu starten.

!!! warning "Warten Sie, bis das Laden abgeschlossen ist"
    Während eines Ladevorgangs wird alles, was im Arbeitsbereich erstellt wird, gelöscht, falls das Laden fehlschlägt. Beginnen Sie mit echter Arbeit erst, wenn der Status **Geladen** anzeigt.

## Das Banner auf der Startseite

Solange der Arbeitsbereich leer ist und noch nie Beispieldaten geladen wurden, sehen Administratoren oben auf der Startseite eine Zeile: „Entdecken Sie Kadratis mit Beispieldaten.“

- **Laden** öffnet denselben Dialog wie die Seite.
- **Ausblenden** entfernt die Zeile dauerhaft, für alle Administratoren des Arbeitsbereichs. Die Seite unter **Administration** › **Beispieldaten** bleibt verfügbar.
- Solange die Beispieldaten gleich geladen werden, sagt die Zeile das und zeigt eine Fortschrittsanzeige.
- Während eines Ladevorgangs zeigt die Zeile den aktuellen Schritt.
- Wenn ein Ladevorgang fehlschlägt, nennt die Zeile den Grund und bietet **Erneut versuchen** an.

Die Zeile verschwindet, sobald der Arbeitsbereich Daten enthält. Nach dem Löschen kehrt sie nicht zurück. Um den Datensatz erneut zu laden, verwenden Sie **Administration** › **Beispieldaten**.

## Alles löschen und neu beginnen

Die Seite bietet **Alles löschen und neu beginnen** in zwei Fällen an:

- Beispieldaten sind geladen, oder ein Ladevorgang ist fehlgeschlagen und konnte den Ausgangszustand nicht wiederherstellen. Das funktioniert mit jedem Abonnement, auch wenn es eingefroren oder die Testphase abgelaufen ist.
- Während der Testphase enthält der Arbeitsbereich eigene Daten und keine Beispieldaten. Nach dem Ende der Testphase (Abonnement abgeschlossen oder Testphase abgelaufen) lässt sich ein solcher Arbeitsbereich nicht mehr löschen: Die Seite listet nur auf, was dem Laden im Weg steht.

Nach dem Löschen ist der Arbeitsbereich leer und die Seite bietet **Beispieldaten laden** an.

**Diese Aktion lässt sich nicht rückgängig machen.** Der gesamte Inhalt des Arbeitsbereichs wird gelöscht, egal ob er aus dem Beispieldatensatz oder aus Ihrer eigenen Arbeit stammt, und der Arbeitsbereich kehrt in seinen Ausgangszustand zurück.

**Was gelöscht wird**:

- alle Datensätze: Anwendungen, Verträge, Budget, Projekte, Anfragen, Aufgaben, Dokumente, Stammdaten und so weiter
- hochgeladene Dateien und Anhänge
- die Beispielbenutzer

**Was erhalten bleibt**:

- echte Benutzerkonten und ihre Rollen
- das Abonnement
- Name, Adresse und Logo des Arbeitsbereichs
- die Single-Sign-On-Verbindung
- die KI-Einstellungen
- das Audit-Protokoll

**Was auf die Standardwerte zurückgesetzt wird**: die im Arbeitsbereich gespeicherten Einstellungen, nämlich Währungen, Budgetspalten und der Klassifizierungskatalog. Auch die Tagessätze für Projekte werden gelöscht, einschließlich der Sätze, die Sie vor dem Laden der Beispieldaten eingegeben haben.

**So löschen Sie**:

1. Klicken Sie auf **Alles löschen und neu beginnen**.
2. Der Dialog listet auf, was erhalten bleibt. Wenn Sie seit dem Laden der Beispieldaten Elemente erstellt haben, nennt er auch deren Anzahl (zum Beispiel „12 Elemente, die seit dem Laden der Beispieldaten erstellt wurden, werden ebenfalls gelöscht“). Diese Elemente werden mit dem Rest gelöscht.
3. Geben Sie den Namen des Arbeitsbereichs, wie er im Dialog steht, in das Feld **Name des Arbeitsbereichs** ein. Groß- und Kleinschreibung sowie Leerzeichen um den Namen spielen keine Rolle.
4. Klicken Sie auf **Alles löschen**. Die Schaltfläche bleibt deaktiviert, bis der Name übereinstimmt.

Das Löschen dauert einige Sekunden. Der Status zeigt **Wird gelöscht** und danach **Nicht geladen**. In diesen Sekunden lehnt Kadratis Änderungen aller Benutzer des Arbeitsbereichs ab, und eine Fehlermeldung rät, es gleich noch einmal zu versuchen. Lesen funktioniert weiterhin.

Wenn das Löschen fehlschlägt, zeigt die Seite „Der Inhalt des Arbeitsbereichs konnte nicht gelöscht werden. Es wurde nichts geändert.“ Es geht nichts verloren, und Sie können es erneut versuchen.

Sobald der Arbeitsbereich gelöscht ist, erhält jeder Administrator eine E-Mail, die angibt, wer ihn gelöscht hat und wann. Das Audit-Protokoll hält den Vorgang fest.

Nach dem Löschen ist der Arbeitsbereich wie neu: Sie können die Beispieldaten über die Seite erneut laden oder mit der Erfassung Ihrer eigenen Daten beginnen. Das Banner auf der Startseite kehrt nicht zurück.

## Tipps

- **Erst erkunden, dann aufräumen**: Laden Sie die Beispieldaten, um das Produkt kennenzulernen oder eine Demonstration vorzubereiten, und löschen Sie sie, bevor Sie echte Daten erfassen. Wer beides mischt, löscht mit dem Löschen auch die eigenen Einträge.
- **Anzahl vor dem Löschen prüfen**: Die Anzahl der seit dem Laden erstellten Elemente zeigt, ob jemand im Arbeitsbereich bereits echte Arbeit begonnen hat.
- **Eine Person nach der anderen**: In einem Arbeitsbereich kann immer nur ein Laden oder Löschen laufen. Hat ein anderer Administrator einen Vorgang gestartet, zeigt die Seite dessen Fortschritt.
- **Echte Benutzer sind geschützt**: Das Löschen behält jedes echte Konto, sodass niemand den Zugriff auf den Arbeitsbereich verliert.
