# Anwendungen

Anwendungen ist Ihr zentrales Verzeichnis zur Dokumentation der IT-Anwendungslandschaft. Es umfasst Geschäftsanwendungen, Produktivitätswerkzeuge, Infrastrukturdienste und alles dazwischen. Verwenden Sie es, um Verantwortlichkeit, Bereitstellungen, Integrationen, finanzielle Beziehungen und Compliance-Informationen über Ihr gesamtes Portfolio hinweg zu verfolgen.

## Anwendungskategorien

Jede Anwendung oder jeder Dienst gehört zu einer **Kategorie**, die ihren Hauptzweck beschreibt. Diese Klassifizierung hilft verschiedenen Stakeholdern, zu filtern und sich auf das Wesentliche zu konzentrieren.

| Kategorie | Beschreibung | Beispiele |
|----------|-------------|----------|
| **Line-of-Business** | Kern-Geschäftsanwendungen, die spezifische Geschäftsprozesse unterstützen | SAP, Salesforce, Workday, benutzerdefiniertes ERP |
| **Produktivität** | Endanwenderwerkzeuge für die tägliche Arbeit, einschließlich Dienstprogramme und Zusammenarbeit | Office 365, Acrobat Reader, Teams, Slack, Chrome |
| **Sicherheit** | Werkzeuge zum Schutz von Systemen, Daten und Zugriff | CrowdStrike, Okta, SIEM-Plattformen, Firewalls |
| **Analytik** | Berichterstellung, Business Intelligence und Data-Warehouse-Werkzeuge | Power BI, Tableau, Snowflake |
| **Entwicklung** | Werkzeuge für Entwickler und DevOps-Teams | Python, Git, Jenkins, VS Code, Docker |
| **Integration** | Plattformen, die Systeme verbinden und Daten bewegen | MuleSoft, Kafka, API-Gateways, ETL-Werkzeuge |
| **Infrastruktur** | Grundlegende Dienste, von denen andere Systeme abhängen | PostgreSQL, Redis, Kubernetes, Speichersysteme |

**Tipps zur Klassifizierung**:
- Wählen Sie basierend auf dem **Hauptzweck** der Anwendung, nicht wer sie verwaltet
- Im Zweifelsfall fragen Sie: „Wofür wird dieses Werkzeug hauptsächlich verwendet?"
- Kategorien können in **IT-Landschaft > Einstellungen** angepasst werden, um der Terminologie Ihrer Organisation zu entsprechen

### Filterung nach Stakeholder

Verschiedene Teams können Kategorien verwenden, um sich auf ihren Verantwortungsbereich zu konzentrieren:

| Stakeholder | Empfohlener Filter |
|-------------|-----------------|
| Cybersecurity | Kategorie Sicherheit oder hohe Kritikalität über alle Kategorien |
| Service Desk | Produktivität + Line-of-Business (benutzernahe Anwendungen) |
| Infrastruktur | Infrastruktur + Integration |
| Enterprise Architecture | Alle Kategorien |

---

## Erste Schritte { #getting-started }

Navigieren Sie zu **IT-Landschaft > Anwendungen**, um Ihre Liste zu sehen. So erstellen Sie eine Anwendung:

1. Klicken Sie auf **Neue Anwendung**. Die Seite der Anwendung öffnet sich mit einem leeren Titel in der Kopfzeile. Der Rest der Seite ist abgeblendet.
2. Geben Sie den Namen der Anwendung oder des Dienstes ein, höchstens 200 Zeichen. Siehe [Eindeutige Namen](#unique-names).
3. Drücken Sie die Eingabe- oder Tabulatortaste, oder klicken Sie auf **Erstellen**. Kadratis erstellt die Anwendung sofort. Ihre Referenz (`APP-12`) erscheint und alle Reiter öffnen sich.

Die neue Anwendung ist **Aktiv**, in der Standardkategorie. Ändern Sie beides in der Kopfzeile und im Eigenschaftenbereich, dann füllen Sie den Rest aus:

- **Kategorie**: der Hauptzweck dieser Anwendung (siehe Kategorien oben)
- **Lebenszyklus**: Aktiv, Vorgeschlagen, Veraltet, Außer Betrieb oder ein in den Einstellungen definierter benutzerdefinierter Code
- **Lieferant**: der Lieferant, der die Software bereitstellt (verknüpft mit Ihren Lieferanten-Stammdaten)
- **Herausgeber**: der Software-Herausgeber (z. B. Microsoft, SAP, Oracle)
- **Beschreibung**: was diese Anwendung tut
- **Klassifizierung**: **Geschäftskritikalität**, Cyberkritikalität, Datenvertraulichkeit und Wiederanlaufwelle werden aus den Stufen gewählt, die Ihre Organisation unter **IT-Landschaft > Einstellungen** definiert hat. Jede Option zeigt die Definition der Stufe. Sie bleiben offen, bis Sie sie auswählen
- **Version**, **Go-Live**, **Support-Ende**, **Außerbetriebnahmedatum**: die aktuelle Version und ihre Daten. **Support-Ende** und **Außerbetriebnahmedatum** dürfen nicht vor dem **Go-Live** liegen
- **Lizenzierung** und **Notizen**: Lizenzbedingungen und interne Freitext-Notizen
- **Kann Unteranwendungen haben**: diese Anwendung als „Suite" verwenden, die andere Anwendungen gruppiert

Escape im Titel, ein Klick auf **Abbrechen** oder das Verlassen der Seite erstellt nichts, auch wenn Sie schon einen Namen eingegeben haben. Ein Name, den bereits eine andere Anwendung trägt, wird abgelehnt, mit einer Meldung unter dem Titel.

### Erstellen oder abbrechen { #cancelling-a-creation }

Solange die Anwendung erstellt wird, zeigt ihre Kopfzeile **Erstellen** und **Abbrechen**. Beide bleiben, bis Sie die Anwendung verlassen. **Strg+S** wirkt wie die angezeigte Schaltfläche.

- **Erstellen** wirkt wie die Eingabetaste: Es erstellt die Anwendung und lässt sie geöffnet, mit ihrer Referenz. Bei leerem Titel verlangt der Titel einen
- Sobald die Anwendung erstellt ist, wird **Erstellen** zu **Fertig**. **Fertig** speichert, was Sie gerade eingeben, und bringt Sie dorthin zurück, wo Sie begonnen haben: zur Liste oder zum vorherigen Bildschirm
- **Abbrechen** schließt, ohne etwas zu behalten. Eine bereits erstellte Anwendung wird gelöscht. Wenn Sie mehr als den Namen eingegeben haben, nennt eine Bestätigung, was gelöscht wird. Sie können Ihre eigene Erstellung auch ohne das Recht zum Löschen von Anwendungen abbrechen
- Sobald eine andere Person etwas daran geändert hat oder ein anderer Datensatz damit verknüpft ist, wird **Abbrechen** abgelehnt

Verlassen Sie die Anwendung auf andere Weise, bleibt sie bestehen. Löschen Sie sie dann wie jede andere Anwendung. Die Referenz einer abgebrochenen Anwendung wird nicht wiederverwendet.

### Eindeutige Namen { #unique-names }

Zwei Anwendungen können nicht denselben Namen tragen. Der Vergleich ignoriert Groß- und Kleinschreibung sowie überzählige Leerzeichen, am Rand oder zwischen zwei Wörtern: `CRM Vertrieb` und ` crm  vertrieb ` sind derselbe Name. Ist der Name vergeben, nennt die Meldung die Anwendung, die ihn trägt, mit ihrer Referenz (`APP-12`). Die Regel gilt, wenn Sie eine Anwendung erstellen, umbenennen, kopieren oder importieren, und wenn Sie eine neue Version erstellen.

Anwendungen, die schon vor dieser Regel denselben Namen trugen, bleiben bearbeitbar. Ihr Name wird erst geprüft, wenn er sich ändert.

**Tipp**: Beginnen Sie mit der Dokumentation Ihrer kritischsten Anwendungen. Verwenden Sie den Reiter **Bereitstellungen**, um zu erfassen, welche Umgebungen existieren (Prod, QA, Dev) und welche Server sie betreiben, und verknüpfen Sie dann Schnittstellen, Verträge und Budgetzeilen nach und nach.

**Berechtigungen**:
- Anzeigen: `applications:reader`
- Erstellen / Bearbeiten, Änderung in großer Zahl: `applications:member`
- Importieren / Exportieren / Löschen: `applications:admin`

---

## Arbeiten mit der Liste { #working-with-the-list }

Das Anwendungsraster bietet eine umfassende Ansicht Ihres Anwendungsportfolios.

**Oberer Bereichsfilter (Anzeigen)**:
- **Meine Anwendungen**: zeigt Apps, bei denen Sie im Eigenschaftenbereich als **Fachverantwortlicher** oder **IT-Verantwortlicher** gelistet sind. Mehrfach-Verantwortliche werden unterstützt.
- **Anwendungen meines Teams**: zeigt Apps, bei denen ein Mitglied Ihres Portfolio-Teams als Fachverantwortlicher oder IT-Verantwortlicher gelistet ist. Ihre eigene Verantwortlichkeit ist in diesem Bereich ebenfalls enthalten. Deaktiviert, wenn Sie keinem Portfolio-Team zugewiesen sind.
- **Alle Anwendungen** (Standard): zeigt das vollständige Anwendungsraster mit dem standardmäßigen Lebenszyklus-Filterverhalten.
- Ihre Auswahl wird sitzungsübergreifend gespeichert: bei Rückkehr zur Seite wird Ihre letzte Wahl wiederhergestellt.

**Standardspalten**:
- **Name**: Anwendungsname, darunter eine Zeile „Enthalten in: {Suite}" für eine Anwendung, die in einer Suite enthalten ist
- **Zu prüfende Schwachstellen**: die noch zu prüfenden Schwachstellen der [verfolgten Software](#tracked-software) der Anwendung, der Technologien, die sie deklariert oder die ihre Bereitstellungsserver erfasst haben, dann in Orange die Zahl der kritischen oder hohen (`5 · 2`). Leer für eine deaktivierte Anwendung oder wenn keine mehr offen ist. Ein Klick öffnet die Seite [Schwachstellen](vulnerabilities.md), gefiltert auf die Anwendung. Vorhanden, wenn Schwachstellen verfolgt werden. Siehe [Was Kadratis zählt](vulnerabilities.md#what-kanap-counts)
- **Kategorie**: Der Hauptzweck der Anwendung
- **Umgebungen**: Farbige Chips, die aktive Umgebungen zeigen (Prod, Pre-prod, QA, Test, Dev, Sandbox). Bewegen Sie den Mauszeiger darüber für Basis-URL und Lebenszyklus.
- **Lebenszyklus**: Aktueller Status
- **Geschäftskritikalität**: Stufe der geschäftlichen Bedeutung
- **Herausgeber**: Software-Herausgeber
- **Unternehmen**: die Unternehmen, die die Anwendung nutzen, oder **Gesamter Konzern**
- **Erstellt**: Wann der Datensatz erstellt wurde

Eine Zelle ohne Wert zeigt einen Strich.

**Standardsortierung**: **Name** aufsteigend (A bis Z).

**Zusätzliche Spalten** (über die Spaltenauswahl):
- **Suites**: Übergeordnete Suites, zu denen diese Anwendung gehört
- **Lieferant**: Verknüpfter Lieferantenname
- **Fachverantwortliche** / **IT-Verantwortliche**: Zugewiesene Verantwortliche (gekürzt, Mauszeiger oder Klick zum Anzeigen aller)
- **Abteilungen**: die für die Anwendung ausgewählten Abteilungen
- **Abgeleitete Benutzer {Jahr}**: die Benutzer, die für die Unternehmen und Abteilungen der Anwendung im laufenden Jahr gezählt werden, oder im nächstliegenden Jahr mit Daten. Eine manuell erfasste Benutzerzahl ersetzt sie. Der Tooltip der Spaltenüberschrift erklärt das
- **Hosting**: Abgeleitet von Server-Standorten, die App-Bereitstellungen zugewiesen sind. Eine Anwendung auf einem Cluster übernimmt auch die Standorte seiner Mitglieder
- **Extern zugänglich**: Ob die App aus dem Internet zugänglich ist
- **SSO aktiviert** / **MFA aktiviert**: Authentifizierungsfunktionen
- **Datenintegration / ETL**: Ob die App an Datenintegrationen teilnimmt
- **OPEX-Zeilen** / **CAPEX-Zeilen** / **Verträge**: Verknüpfte Ausgaben und Verträge
- **Komponenten**: Unteranwendungen (wenn dies eine Suite ist)
- **Datenklasse** / **Enthält PII** / **Datenhaltung**: Compliance-Informationen
- **Cyberkritikalität**, **Wiederanlaufwelle**, **RTO**, **RPO**, **Prüfstatus/-datum**: Klassifizierungs- und Kontinuitätsfelder

**Fortschritt der Klassifizierung**: Die Kachel Compliance auf Ihrem Dashboard zeigt, wie viele der für Sie sichtbaren Anwendungen geprüft sind, zu prüfen sind oder noch zu vervollständigende Klassifizierungsfelder haben, sowie die Punkte, die Handlung erfordern. Jede Zahl öffnet die entsprechend gefilterte Anwendungsliste. Siehe [Mein Dashboard](my-dashboard.md#compliance).

**Filterung**:
- Schnellsuche: gleicht Name und Editor/Herausgeber ab
- Die Filter für Kritikalität, Cyberkritikalität, Datenklasse und Wiederanlaufwelle listen ihre Werte in Katalogreihenfolge (die kritischste zuerst, Wellen in Wiederherstellungsreihenfolge).
- Die meisten Spalten verwenden Kontrollkästchen-Set-Filter, die nur Werte anzeigen, die im aktuellen Ergebnissatz vorhanden sind. **Alle** wählt alle Werte aus, **Keine** hebt die Auswahl aller Werte auf. Der schwebende Filter zeigt `Alle`, `Keine` oder `N ausgewählt` mit einem **x** zum Löschen.
- **Unternehmen** und **Abteilungen** filtern nach ihren Werten. **Gesamter Konzern** im Filter **Unternehmen** findet die Anwendungen, die der gesamte Konzern nutzt. Ein Filter auf ein Unternehmen findet sie ebenfalls.
- **Lieferant**, **Fachverantwortliche**, **IT-Verantwortliche** und **Datenresidenz** filtern ebenfalls nach ihren Werten. Eine Anwendung bleibt, wenn einer ihrer Verantwortlichen oder eines ihrer Länder angehakt ist. **Datenresidenz** bietet ein Kästchen pro Land und **(Leer)** für die Anwendungen, die keines nennen.
- Ein Link oder eine gespeicherte Liste mit einem Textfilter auf einer dieser vier Spalten öffnet sich ohne ihn. Ein Filter **Gleich** auf **Lieferant**, der genau einem Wert der Liste entspricht, öffnet sich als dieser Wert, angehakt.
- Außer Betrieb genommene Anwendungen sind standardmäßig ausgeblendet; verwenden Sie den **Lebenszyklus**-Filter, um Außer Betrieb einzuschließen.
- **Zu prüfende Schwachstellen** filtert nach **Mit schwerwiegenden Schwachstellen**, **Mit Schwachstellen** oder **Ohne** und sortiert nach den kritischen oder hohen Schwachstellen, dann nach der Gesamtzahl. Deaktivierte Anwendungen stehen zuletzt und fallen unter keinen Filterwert.

**Aktionen**:
- **Neue Anwendung**: Einen neuen Eintrag erstellen (`applications:member`). Siehe [Erste Schritte](#getting-started)
- **Importieren**: Massenimport aus einer CSV-Datei oder Excel-Arbeitsmappe (`applications:admin`)
- **Exportieren**: Die Anwendungen, die die Liste anzeigt, in eine CSV-Datei oder Excel-Arbeitsmappe exportieren (`applications:admin`). Siehe [Exportoptionen](#export-options).
- **Element kopieren**: Die in der Liste angehakte Anwendung mit allen Kernbeziehungen duplizieren (`applications:member`). Siehe [Anwendungen kopieren](#anwendungen-kopieren) für Details.
- **Auswahl ändern**: Ein Feld auf allen ausgewählten Anwendungen auf einmal ändern (`applications:member`). Siehe [Anwendungen in großer Zahl ändern](#changing-applications-in-bulk)
- **Typ ändern**: Aus den ausgewählten Anwendungen Technologien oder Dienstprogramme machen (`applications:admin` und `infrastructure:member`). Siehe [Den Typ einer Anwendung ändern](#changing-type)
- **Ausgewählte löschen**: Ausgewählte Anwendungen entfernen (`applications:admin`). Wählen Sie die Anwendungen einzeln aus. Wenn Sie über die Kopfzeile alle gefilterten Zeilen auswählen, ist diese Aktion nicht verfügbar. Sie können eine Anwendung nicht löschen, wenn eine Schnittstelle sie als Quelle, Ziel oder Middleware nutzt. Das gilt auch, wenn eine Schnittstelleninstanz eine ihrer Bereitstellungen nutzt, selbst wenn dort nur ein Job läuft. Deaktivieren Sie die Anwendung oder ändern Sie die Schnittstellen so, dass sie die Anwendung nicht mehr nutzen. Das Bestätigungsfenster zeigt, welche Anwendungen erhalten bleiben und wie viele Schnittstellen sie jeweils nutzen. Es zeigt auch die Anzahl der Bereitstellungen, die mit den übrigen Anwendungen und deren Verknüpfungen zu anderen Einträgen gelöscht werden.

### Anwendungen in großer Zahl ändern { #changing-applications-in-bulk }

**Anwendungen auswählen**: Mit dem Recht, Anwendungen zu bearbeiten, zeigt die Liste vor jeder Anwendung ein Kästchen. Haken Sie Anwendungen einzeln an, oder haken Sie das Kästchen in der Spaltenkopfzeile an, um alle Anwendungen des aktuellen Filters und der Suche zu erfassen, auch die noch nicht geladenen. Entfernen Sie den Haken einer Anwendung, um sie auszulassen. Eine Änderung der Filter, der Suche oder des Bereichs **Anzeigen** leert die Auswahl. Die Sortierung behält sie bei.

**Ein Feld ändern**:

1. Wählen Sie die Anwendungen aus und klicken Sie auf **Auswahl ändern** (Bearbeitungssymbol). Das Symbol zeigt die Anzahl der ausgewählten Anwendungen
2. Wählen Sie das **Feld**: **Fachverantwortliche**, **IT-Verantwortliche**, **Unternehmen**, **Kategorie**, **Lebenszyklus**, **Geschäftskritikalität** oder **Cyberkritikalität**
3. Wählen Sie den **Neuen Wert**. Für Verantwortliche wählen Sie eine oder mehrere Personen. Der Dialog zählt die Anwendungen: wie viele geändert werden, wie viele diesen Wert bereits haben und wie viele abgelehnt werden. Bei jedem neuen Wert wird erneut gezählt
4. Klicken Sie zur Bestätigung auf **12 Anwendungen ändern** (mit Ihrer Zählung). Das Fenster zeigt danach das Ergebnis. Klicken Sie auf **Schließen**, um es zu schließen. Die Liste dahinter ist bereits aktuell

**Verantwortliche**: Die gewählten Personen ersetzen auf jeder Anwendung die Verantwortlichen dieser Rolle. Die andere Rolle behält ihre Personen: Eine Änderung der **Fachverantwortlichen** lässt die **IT-Verantwortlichen** unverändert.

**Unternehmen**: Die gewählten Unternehmen, mindestens eines, ersetzen die Unternehmen jeder Anwendung. Die Abteilungen eines entfernten Unternehmens gehen mit ihm; die der behaltenen Unternehmen bleiben. Ein Entfernen, das Schnittstellen oder Bereitstellungen einer Anwendung ändern würde, wird für diese Anwendung abgelehnt: Entfernen Sie das Unternehmen auf ihrer Seite, die zeigt, was damit wegfällt (siehe [Ein Unternehmen entfernen](#removing-a-company)).

**Ein Feld leeren**: Bei **Fachverantwortliche**, **IT-Verantwortliche**, **Geschäftskritikalität** und **Cyberkritikalität** klicken Sie neben dem Wert auf **Feld leeren** (Radiergummi-Symbol). Der Wert zeigt **Leer**. Bei Verantwortlichen bleibt die Rolle ohne Person. **Unternehmen**, **Kategorie** und **Lebenszyklus** lassen sich nicht leeren.

**Gut zu wissen**:

- Eine Änderung umfasst höchstens 5.000 Anwendungen. Darüber grenzen Sie die Filter ein oder wählen weniger Anwendungen aus
- Ändert sich die Liste zwischen der Zählung und Ihrer Bestätigung, zeigt der Dialog die neue Zählung. Prüfen Sie sie und bestätigen Sie erneut
- Schlägt die Zählung fehl, klicken Sie neben der Meldung auf **Erneut versuchen**, um erneut zu zählen
- **Kategorie**, **Lebenszyklus**, **Geschäftskritikalität** und **Cyberkritikalität** bieten nur die Werte an, die unter **IT-Landschaft > Einstellungen** noch angeboten werden
- Eine neue Geschäfts- oder Cyberkritikalität setzt eine geprüfte Anwendung auf **Erneut prüfen**, wie auf der Seite der Anwendung
- Jede geänderte Anwendung erhält einen eigenen Eintrag in ihrem Tab **Verlauf**
- [Kad](ai-assistant.md#changing-records-in-bulk) nimmt dieselbe Änderung vor, wenn Sie in einer Unterhaltung darum bitten, mit denselben Rechten. Seine Vorschau listet die Anwendungen, die er ändert, und Sie können einzelne ausschließen, bevor Sie sie genehmigen

---

## Der Anwendungs-Arbeitsbereich

Klicken Sie auf eine Zeile, um den Arbeitsbereich zu öffnen. Der Arbeitsbereich hat eine **Kopfzeile** mit schnellen Metadaten, einen **Eigenschaftenbereich** auf der rechten Seite (die Identitätskarte der Anwendung, immer sichtbar) und einen **Inhaltsbereich** in der Mitte, der mit jedem Reiter wechselt.

Die Reiter sind **Übersicht**, **Bereitstellungen**, **Schnittstellen**, **Betrieb**, **Schwachstellen** (wenn Schwachstellen verfolgt werden), **Compliance**, **Beziehungen** und **Verlauf** (die Änderungen an der Anwendung, siehe [Verlauf der Datensätze](record-history.md)).

**Nicht mehr angebotene Werte**: Kategorie, Lebenszyklus, Zugriffsmethoden und der Lebenszyklus einer Bereitstellung bieten die Werte an, die in den [IT-Landschaft-Einstellungen](it-ops-settings.md) noch angeboten werden. Ein Wert, bei dem **Nicht mehr anbieten** angekreuzt ist, bleibt bei den Anwendungen, die ihn bereits haben, und sie behalten ihn beim Speichern. Andere Anwendungen können ihn nicht übernehmen, weder auf dieser Seite noch per Massenänderung, CSV-Import oder über Kad.

### Kopfzeile

Die Kopfzeile zeigt:
- **Anwendungsname** (an Ort und Stelle bearbeitbar)
- **Referenz**: kurze Kennung, die Sie kopieren können
- **Lebenszyklus**-Chip: klicken zum Ändern
- **Geschäftskritikalitäts**-Chip: zeigt die Stufe und öffnet ein Menü mit den Stufen der Organisation
- **Schwerwiegende Schwachstellen**, zum Beispiel „3 schwerwiegend“: die noch zu prüfenden kritischen oder hohen Schwachstellen der Anwendung, in der Farbe der höchsten. Ein Warnsymbol folgt, wenn einige als ausgenutzt bekannt sind. Ein Klick öffnet die Seite [Schwachstellen](vulnerabilities.md), gefiltert auf die Anwendung. Nur angezeigt, wenn die Anwendung welche hat
- **Versions**-Chip (wenn eine Version festgelegt ist): klicken zum Kopieren
- **Go-Live**-Datum
- **Teilen**: Einen teilbaren Link zu diesem Arbeitsbereich kopieren
- **Neue Version**: Den Versionsmigrations-Assistenten starten (siehe [Versionsverwaltung](#versionsverwaltung))
- **Typ ändern** (`applications:admin` und `infrastructure:member`): siehe [Den Typ einer Anwendung ändern](#changing-type)
- **Erstellen** (dann **Fertig**) und **Abbrechen**: sichtbar, solange die Anwendung erstellt wird, anstelle der Schließen-Schaltfläche. Siehe [Erstellen oder abbrechen](#cancelling-a-creation)
- **Löschen**, ein Papierkorbsymbol mit seinem Namen im Tooltip (`applications:admin`): eine Anwendung mit Schnittstellen erhält die Ablehnung und den Grund, nur mit Schließen. Sonst nennt die Bestätigung die Anwendung und zählt die Bereitstellungen, die mit ihr gelöscht werden, zusammen mit ihren Verknüpfungen zu anderen Einträgen
- **Vorherige / Nächste**: Durch die gefilterte Liste navigieren, ohne zum Raster zurückzukehren

### Eigenschaftenbereich

Der Bereich ist die Identitätskarte der Anwendung. Er wird in jedem Reiter angezeigt und wird inline bearbeitet: Änderungen werden automatisch gespeichert.

**Identität**:
- **Kategorie**, **Lieferant**, **Herausgeber**
- **Enthalten in**: die Suiten, zu denen diese Anwendung gehört. Wählen Sie eine unter **Suite hinzufügen**: Die Liste bietet die Anwendungen an, bei denen **Kann untergeordnete Anwendungen haben** aktiviert ist. Jeder Name öffnet die Suite. Um eine zu entfernen, fahren Sie mit der Maus über ihren Namen und klicken Sie auf das Kreuz am Zeilenende. Eine Suite kann zu einer anderen Suite gehören, aber eine Verknüpfung, die eine Schleife bilden würde, wird abgelehnt (zum Beispiel eine Suite in einer ihrer eigenen Komponenten)

**Version und Lebenszyklus-Daten**:
- **Version**. Hat die [verfolgte Software](#tracked-software) Versionen, erscheinen sie hier und werden in diesem Abschnitt geändert. Darunter öffnet **Vorherige Version** die Anwendung, aus der diese mit **Neue Version** erstellt wurde, und **Nächste Version** die Anwendungen, die aus ihr erstellt wurden. Diese Links erscheinen nur, wenn es solche Anwendungen gibt
- **Go-Live**, **Support-Ende**, **Außerbetriebnahmedatum**. **Support-Ende** und **Außerbetriebnahmedatum** dürfen nicht vor dem **Go-Live** liegen. Solange **Support-Ende** leer ist, zeigt es das früheste der verfolgten Software. Ein Datum, das Sie eingeben, ersetzt es

**Geschäftsprozesse und Verantwortliche**:
- **Geschäftsprozesse**: die Prozesse, die die Anwendung unterstützt. Jeder Name öffnet den Prozess. Tippen Sie in das Feld, um einen Prozess zu suchen und hinzuzufügen; fahren Sie mit der Maus über einen Namen und klicken Sie auf das Kreuz, um ihn zu entfernen. Jede Änderung wird sofort gespeichert. Der Prozess zeigt dieselbe Verknüpfung in seinem eigenen Abschnitt **Anwendungen**. Ein deaktivierter Prozess bleibt ausgegraut aufgeführt. Das Ändern der Liste erfordert zusätzlich `business_processes:member`; ohne Leserecht für Geschäftsprozesse ist das Feld ausgeblendet.
- **Fachverantwortliche**: Geschäftliche Stakeholder, die für diese Anwendung rechenschaftspflichtig sind (Mehrfachauswahl)
- **IT-Verantwortliche**: IT-Teammitglieder, die für den technischen Support verantwortlich sind (Mehrfachauswahl)

Um einen Verantwortlichen zu entfernen, fahren Sie mit der Maus über den Namen und klicken Sie auf das Kreuz am Zeilenende.

Wenn Sie einen Verantwortlichen, einen Geschäftsprozess, eine Suite oder einen Supportkontakt entfernen, erscheint eine Meldung mit **Rückgängig**, die ihn wiederherstellt.

**Unternehmen und Abteilungen**: wer die Anwendung nutzt.

- **Unternehmen**: Wählen Sie ein oder mehrere Unternehmen. Jedes Unternehmen und jede Abteilung zeigt die Referenz, etwa `COMP-3` oder `DEPT-4`, neben dem Namen, und die Eingabe der Referenz findet den Datensatz.
- **Gesamter Konzern**, oben in der Liste: Die Anwendung wird von allen Unternehmen genutzt, auch von den später angelegten. Eine neue Anwendung beginnt so. Die Liste zeigt dann alle Unternehmen ausgewählt. Wählen Sie eines ab, um alle anderen zu wählen, auch die deaktivierten.
- **Alle** und **Keine**, unter der Liste: **Alle** wählt den gesamten Konzern. **Keine** hebt die gesamte Auswahl auf, damit Sie nur die gewünschten Unternehmen auswählen. Die nach **Keine** ausgewählten Unternehmen werden gemeinsam gespeichert, wenn Sie die Liste schließen. Während einer Suche sind beide Schaltflächen ausgeblendet.
- **Abteilungen**: Die Liste bietet die Abteilungen der gewählten Unternehmen an, nach Unternehmen gruppiert, wenn es mehrere sind. Ein Unternehmen ohne gewählte Abteilung zählt ganz (das Feld zeigt dann **Alle Abteilungen**). Ein Unternehmen mit gewählten Abteilungen zählt nur über diese Abteilungen.
- Eine Anwendung wird vom gesamten Konzern oder von mindestens einem Unternehmen genutzt. Wenn Sie alles abwählen und die Liste schließen, ändert sich nichts, und das Feld weist darauf hin. Um das einzige Unternehmen zu ersetzen, wählen Sie es ab, wählen Sie in derselben Liste ein anderes aus und schließen Sie die Liste.
- Die Benutzerzahl steht in einer Zeile unter den Abteilungen, zum Beispiel „250 Benutzer“. Klicken Sie darauf, um die **Berechnungsmethode** zu öffnen: **Abgeleitet** zählt die IT-Benutzer jedes ganz gezählten Unternehmens und die Mitarbeiterzahl jeder gewählten Abteilung, für das laufende Jahr oder das nächstliegende Jahr mit Daten. **Manuell** übernimmt die Zahl, die Sie unter **Manuelle Benutzer** eingeben.

Jede Änderung wird sofort gespeichert. Eine Abteilung, die eine Anwendung gewählt hat, kann weder in ein anderes Unternehmen verschoben noch gelöscht werden: Die Ablehnung nennt die Anwendungen.

#### Ein Unternehmen entfernen { #removing-a-company }

Die Schnittstellen und Bereitstellungen der Anwendung können von dem Unternehmen abhängen, das Sie entfernen (siehe [Unternehmen einer Schnittstelle](interfaces.md#companies-of-an-interface) und [Unternehmen einer Bereitstellung](#deployments)). Die Änderung wird dann nicht sofort gespeichert: Ein Fenster listet zuerst auf, was damit wegfällt.

- Eine Schnittstelle, die auch auf andere Unternehmen beschränkt ist, verliert das Unternehmen. Eine Schnittstelle, deren einziges Unternehmen es war, wird mit ihrem Inhalt gelöscht. Das Fenster zählt ihn, zum Beispiel ihre Flüsse, Instanzen, Zuordnungen, Links und Anhänge.
- Eine Bereitstellung, die auch anderen Unternehmen vorbehalten ist, verliert das Unternehmen. Eine Bereitstellung, deren einziges Unternehmen es war, wird mit ihren Serverzuordnungen und den Flüssen gelöscht, die sie in Schnittstelleninstanzen nutzen. Das Fenster zählt sie. Eine gemeinsame Bereitstellung ändert sich nicht.
- Ist eine Schnittstelleninstanz auf dieses und weitere Unternehmen beschränkt, entfällt dieses Unternehmen. Das Fenster nennt die verbleibenden Unternehmen.
- Ein Fluss wird aus einer Schnittstelleninstanz entfernt, wenn seine Bereitstellung danach keinem Unternehmen dieser Instanz mehr dienen würde.
- Das Fenster nennt auch die Flüsse, die ohne Instanz bleiben, und die Verbindungen, die ihre Schnittstelle verlieren.

Dasselbe Fenster öffnet sich, wenn Sie ein Unternehmen in den **Unternehmen** einer Bereitstellung oder in den **Unternehmen** einer Schnittstelle abwählen und diese Änderung Flüsse aus Schnittstelleninstanzen entfernt.

Klicken Sie auf **Entfernen**, um zu bestätigen, oder auf **Abbrechen**, um das Unternehmen zu behalten. Hat sich die Liste inzwischen geändert, sagt das Fenster es und zeigt sie erneut.

**Wenn das Entfernen blockiert ist**, listet das Fenster auf, was wegfallen würde, sagt warum und bietet nur **Schließen** an:

- Das Löschen einer Schnittstelle erfordert die Stufe Administrator für Anwendungen. Bitten Sie einen Administrator der Anwendungen, sie zu löschen, oder ändern Sie zuerst ihre Unternehmen.
- Das Löschen einer Bereitstellung mit ihren Servern erfordert die Stufe Mitglied für die Infrastruktur. Entfernen Sie zuerst ihre Server, oder bitten Sie eine Person mit dieser Stufe.
- Eine Bereitstellung hätte danach dieselben Unternehmen und denselben Namen wie eine andere Bereitstellung ihrer Umgebung. Benennen Sie zuerst eine von beiden um oder löschen Sie sie.
- Die Beschränkung einer Schnittstelleninstanz würde kein Unternehmen mehr umfassen. Entfernen Sie zuerst die Beschränkung oder die Instanz.
- Die Änderung betrifft die Unternehmen von Schnittstelleninstanzen. Dafür fehlen Ihnen die Berechtigungen.

Die Massenänderung und der Import lehnen ein solches Entfernen ab: Nehmen Sie es auf der Seite der Anwendung vor.

---

### Übersicht

Der Reiter Übersicht ist die Erzählung der Anwendung. Er enthält:

**Beschreibung**: Eine Rich-Text-Beschreibung der Anwendung. Der Editor speichert automatisch beim Tippen. Wer die Anwendung bearbeiten darf, darf auch ihre Beschreibung bearbeiten, ohne Berechtigung für Wissen. Die Beschreibung wird als verwaltetes Dokument in Wissen geführt. Ihr Titel enthält die Referenz und den Namen der Anwendung, in der Sprache der Person, die sie erstellt hat. Wird die Anwendung umbenannt, im Arbeitsbereich oder per Import, folgt dieser Titel. Ein Import, die API und Kad schreiben dieselbe Beschreibung, und der Export liest sie. Jede ihrer Änderungen wird als Version des Dokuments aufbewahrt.

**Notizen**: Freitext, der unter der Beschreibung nur erscheint, wenn die Anwendung Notizen hat (ein Import oder Kad kann sie schreiben). Er wird beim Tippen gespeichert.

**Verbindungen**: Eine schreibgeschützte Zusammenfassung, die aus den Schnittstellen der Anwendung erstellt wird. Bei Nicht-Middleware-Apps zeigt sie zwei Zeilen: **Empfängt von** und **Sendet an**. Bei ETL/Middleware-Apps zeigt sie eine einzelne Zeile **Verbunden mit**. Jeder Eintrag ist eine anklickbare Pille, die die zugehörige Anwendung öffnet; „+ N weitere in Schnittstellen" springt zum Reiter Schnittstellen.

**Wissen**: Verknüpfte Wissensartikel. Mit `knowledge:member` können Sie neue Artikel direkt aus diesem Bereich erstellen.

**Support**:
- Eine Tabelle mit Supportkontakten, die aus Ihren Kontakte-Stammdaten gezogen werden. Jede Zeile zeigt den Kontaktnamen, die E-Mail, das Telefon und eine Freitext-Rolle (z. B. Account-Manager, L1-Support).
- **Kontakt hinzufügen** öffnet einen Dialog zur Auswahl eines Kontakts und zur Festlegung einer Rolle. Ein Kontakt, den es noch nicht gibt, lässt sich aus der Liste heraus erstellen. Siehe [Kontakte](contacts.md#einen-kontakt-aus-einem-kontaktfeld-erstellen).
- **Support-Notizen**: Freitext für Supportvereinbarungen (SLA, Eskalationspfade, Bereitschaftsinformationen).

---

### Bereitstellungen { #deployments }

Der Reiter Bereitstellungen dokumentiert, wo die Anwendung tatsächlich läuft: ein Block pro Bereitstellung, mit den jeweils zugeordneten Servern.

**Umgebungen**: Production, Pre-prod, QA, Test, Dev, Sandbox. Eine Umgebung kann mehrere Bereitstellungen enthalten, zum Beispiel eine Produktion pro Unternehmen oder pro Region.

**Für jede Bereitstellung können Sie erfassen**:
- **Name**: optional. Er unterscheidet die Bereitstellungen einer Umgebung, zum Beispiel „Europa“ oder „Werk Lyon“
- **Unternehmen**: die Unternehmen, denen die Bereitstellung dient (siehe unten)
- **Lebenszyklus**: der Status dieser Bereitstellung (Aktiv, Vorgeschlagen, Veraltet, Außer Betrieb usw.)
- **Basis-URL**: die Zugriffs-URL dieser Bereitstellung
- **SSO aktiviert** / **MFA unterstützt**
- **Notizen**

**Bereitstellung hinzufügen** öffnet einen Dialog mit diesen Feldern. Eine neue Bereitstellung beginnt in der ersten Umgebung, die noch keine hat. Zwei Bereitstellungen derselben Umgebung mit denselben Unternehmen und demselben Namen werden abgelehnt: Geben Sie einer von ihnen einen Namen oder andere Unternehmen. Der Lebenszyklus-Chip auf einer Bereitstellungs-Kopfzeile kann auch inline aus einem Popup-Menü geändert werden. Eine Bereitstellung, die noch Server hat oder von einer Schnittstelleninstanz genutzt wird, kann nicht gelöscht werden. Klicken Sie auf ihr Löschsymbol, um zu sehen, was sie noch nutzt: Ein Fenster nennt bis zu drei ihrer Server, zählt die übrigen und zählt die Schnittstellenflüsse. Entfernen Sie diese zuerst.

Wählen Sie die Umgebung beim Erstellen einer Bereitstellung. Danach lässt sie sich weder auf diesem Reiter noch über Kad ändern. Um den Betrieb in eine andere Umgebung zu verlagern, legen Sie dort eine Bereitstellung an. Wählen Sie diese dann in den betroffenen Instanzen aus, auf dem Reiter [Instanzen](interfaces.md#instances) jeder Schnittstelle. Wenn Sie die Umgebung einer Schnittstelleninstanz ändern, bleiben deren Bereitstellungen an ihrem bisherigen Ort.

**Unternehmen einer Bereitstellung**: Das Feld erscheint, wenn die Anwendung Unternehmen hat, und bietet nur diese an.

- **Alle Unternehmen der Anwendung** ist standardmäßig angehakt. Die Bereitstellung ist dann gemeinsam: Sie dient allen Unternehmen der Anwendung, auch einem Unternehmen, das der Anwendung später hinzugefügt wird.
- Das Anhaken von Unternehmen behält die Bereitstellung diesen vor. Haken Sie **Alle Unternehmen der Anwendung** wieder an, oder entfernen Sie den Haken beim letzten Unternehmen, um sie wieder gemeinsam zu machen.
- Das Abwählen eines Unternehmens, von dem Schnittstelleninstanzen abhängen, öffnet vor dem Speichern das Fenster von [Ein Unternehmen entfernen](#removing-a-company). Ebenso, wenn eine gemeinsame Bereitstellung einigen Unternehmen vorbehalten wird und Instanzen von den anderen abhängen.

**Kopfzeile einer Bereitstellung**: Jeder Block beginnt mit der Umgebung und dem Namen der Bereitstellung, ihrem Lebenszyklus und dann ihren **Unternehmen**: deren Namen, oder **Alle Unternehmen der Anwendung** für eine gemeinsame Bereitstellung. Ab drei Unternehmen zeigt die Kopfzeile die ersten zwei und eine Anzahl, ihr Tooltip nennt alle. Hat die Anwendung keine Unternehmen, zeigt die Kopfzeile keine. Basis-URL, SSO und MFA stehen im Bearbeitungsfenster der Bereitstellung.

**Bezeichnung einer Bereitstellung**: Die einzige Bereitstellung einer Umgebung wird nach ihrer Umgebung und, falls vorhanden, ihrem Namen benannt, zum Beispiel „Production“ oder „Production · Europa“. Enthält eine Umgebung mehrere, wird jede nach ihrer Umgebung, ihrem Namen und ihren Unternehmen benannt, zum Beispiel „Production · Europa · Unternehmen A“, oder „alle Unternehmen“ für eine gemeinsame. Ab drei Unternehmen zeigt die Bezeichnung die ersten zwei und eine Anzahl, ihr Tooltip nennt alle. Die Server, die Schnittstellen, die Karten, der Verlauf und Kad verwenden dieselbe Bezeichnung. Im Tab Bereitstellungen stehen die Unternehmen neben der Bezeichnung, in der Kopfzeile.

**Server pro Bereitstellung**: Jeder Bereitstellungsblock zeigt eine Tabelle der zugewiesenen Server:

| Spalte | Was sie zeigt |
|--------|---------------|
| **Server** | Asset-Name (anklickbar) |
| **Rolle** | z. B. Web, Datenbank, Anwendung (aus der Server-Rollen-Liste in den Einstellungen) |
| **Hosting** | Abgeleitet vom Standort des Assets |
| **Seit** | Datum, an dem der Server dieser Bereitstellung zugewiesen wurde |

Klicken Sie in der Bereitstellungs-Kopfzeile auf **Server hinzufügen**, um ein Asset anzuhängen. Die Auswahl listet die Cluster mit ihren Mitgliedern unter ihrem Namen. Die Zuordnung eines Clusters erreicht seine Mitglieder in Betrieb: Sie erscheinen unter der Zeile des Clusters, ohne Aktionen. Ändern Sie die Zuordnung am Cluster. Wenn Sie ein Mitglied eines Clusters wählen, fragt Kadratis, ob dem Cluster oder nur diesem Server zugeordnet wird. Siehe [Anwendungen auf einem Cluster](assets.md#applications-on-a-cluster). Das Hinzufügen, Ändern oder Entfernen eines Servers erfordert `applications:member` und `infrastructure:member`.

Ist die Anwendung jedem Mitglied in Betrieb eines Clusters direkt zugeordnet, nennt eine Zeile unter der Tabelle diese Mitglieder, mit einer Schaltfläche, die die Anwendung dem Cluster zuordnet (der Name des Clusters, dann **zuordnen**). Nach einer Bestätigung übernimmt der Cluster die Zuordnung, und die eigenen Zuordnungen der Mitglieder werden entfernt. Die Anwendung bleibt dann verfügbar, solange ein Mitglied läuft.

**Tipp**: Dokumentieren Sie Server zuerst in **IT-Landschaft > Assets** und verknüpfen Sie sie dann hier. Der Reiter Betrieb des Assets zeigt dieselben Zuordnungen umgekehrt an, unter **Gehostete Anwendungen**.

---

### Schnittstellen

Der Reiter Schnittstellen zeigt alle Integrationen, an denen die Anwendung als Quelle, Ziel oder Middleware beteiligt ist. Die Zahl am Reiter gibt die Anzahl der Schnittstellen an.

Die Zeilen sind nach Bereitstellung der Anwendung gruppiert. Über jeder Gruppe steht die [Bezeichnung](#deployments) der Bereitstellung. Jede Zeile zeigt eine Schnittstelleninstanz, die diese Bereitstellung nutzt. Sie sehen folgende Angaben.

- **Schnittstellenname** öffnet die Schnittstelle. Sie können auch auf die Zeile klicken
- **Instanz** zeigt den Namen oder die Umgebung und den Status jeder Nutzung. Gleichnamige Instanzen haben eigene Zeilen. Klicken Sie auf eine Zeile, um die jeweilige Instanz zu öffnen.
- **Rolle** gibt an, ob die Anwendung Quelle, Middleware oder Ziel ist
- **Andere Anwendung** zeigt die Anwendungen, die auf dieser Route Daten senden oder empfangen. Klicken Sie auf den Namen, um die Anwendung zu öffnen.
- **Über Middleware** listet die übrigen Middleware-Anwendungen der Schnittstelle auf

Schnittstellen ohne Instanz auf dieser Anwendung stehen am Ende unter **Keine Instanz auf dieser Anwendung**.

Verwalten Sie Schnittstellen auf der Seite **Schnittstellen**. Über diesen schreibgeschützten Reiter wechseln Sie am schnellsten zwischen verbundenen Anwendungen.

---

### Betrieb { #operations }

Der Reiter Betrieb zeigt, wie Benutzer auf die Anwendung zugreifen (**Technik**), dann die Technologien, von denen sie abhängt (**Technologien**). Wenn Schwachstellen nicht verfolgt werden, steht die [verfolgte Software](#tracked-software) dazwischen.

**Technik**:
- **Zugriffsmethoden** (Mehrfachauswahl): Wie Benutzer auf diese Anwendung zugreifen. Optionen sind in den [IT-Landschaft-Einstellungen](it-ops-settings.md) konfigurierbar. Standards umfassen Web, Lokal installierte Anwendung, Mobile Anwendung, Proprietäre HMI (industrielle Schnittstelle), Terminal / CLI, VDI / Remote Desktop, Kiosk.
- **Extern zugänglich**: Ob die Anwendung aus dem Internet zugänglich ist
- **Datenintegration / ETL**: Ob die Anwendung an Datenintegrations-Pipelines teilnimmt (versetzt diese App auch in den „Middleware"-Modus für die Schnittstellen- und Verbindungsansichten). Aktivieren Sie die Option, bevor Sie die Anwendung als Middleware einsetzen. Um sie zu deaktivieren, entfernen Sie die Anwendung zuerst aus den Routen, die sie als Middleware nutzen
- **Kann Unteranwendungen haben**: Diese Anwendung in eine Suite verwandeln, die andere Anwendungen gruppiert. Solange Anwendungen in der Suite enthalten sind, können Sie das Kontrollkästchen nicht deaktivieren: Entfernen Sie sie zuerst aus der Suite

#### Technologien { #application-technologies }

**Technologien** listet, wovon die Anwendung abhängt, aus zwei Quellen, die die Spalte **Verknüpfung** angibt. Spalten: Referenz (`TEC-4`), Name, Familie, Versionen, Verknüpfung, Server, über die sie kommt (**Über**), Supportende.

- **Deklariert**: Jemand hat die Technologie mit der Anwendung verknüpft, zum Beispiel Entra ID für eine Anwendung, deren Benutzer sich darüber anmelden.
- **Gehostet**: Ein Server einer ihrer Bereitstellungen trägt die Technologie, auch ein Mitglied eines Clusters, dem sie zugeordnet ist. **Über** nennt den Server und den Host, wenn die Technologie auf dem Host einer virtuellen Maschine läuft. Deaktivierte Bereitstellungen zählen nicht.

Eine Technologie kann beides sein. Ein Strich in der Versionsspalte bedeutet, dass die Version unbekannt ist. Die [genaue Version](technologies.md#exact-version) steht an der Stelle der Version, wenn sie erfasst ist. Was die Anwendung angibt, tritt hinter ihre Server zurück: Eine Angabe ohne Version oder ohne die Nummer, die ein Server nennt, steht nicht daneben und fügt keine Schwachstelle hinzu. **Supportende** zeigt das Datum, das der Bericht [Supportende](end-of-support.md) für die dringendste ihrer Versionen zeigt: das überschrittene Ende oder das nächste, das noch kommt. Es wird orange, wenn dieses Ende weniger als 12 Monate entfernt ist oder nur noch der erweiterte Support bleibt, und rot, sobald alle Enden überschritten sind. Fahren Sie mit der Maus darüber, um den Zustand und das Ende des Standard- und des erweiterten Supports zu sehen. Der Abschnitt erfordert `infrastructure:reader`.

**Eine Technologie hinzufügen**: Klicken Sie auf **Hinzufügen**, wählen Sie die Technologie und dann ihre Version: eine vorhandene, eine neue, die Sie eingeben, oder **Version unbekannt**. Hat die Anwendung Bereitstellungsserver in Betrieb, bietet ein letzter Schritt an, die Technologie in derselben Version, und derselben genauen Version, auf diesen Servern zu erfassen, zum Beispiel „PHP 8.2 auch erfassen auf“. Jeder Server zeigt seine Umgebungen und Rollen. Nichts ist angehakt: Haken Sie die Server an, auf denen sie läuft, und klicken Sie dann auf **Hinzufügen**. Ein Server, der die Technologie bereits trägt, zeigt **Bereits erfasst** und behält seine eigene Version. Ein Betriebssystem wird hier nicht angeboten: Erfassen Sie es auf der Seite des Servers. Das Schließen der Liste fügt nichts hinzu.

**Eine deklarierte Technologie ändern**: Klicken Sie auf ihre Version, um eine andere zu wählen oder über der Liste ihre **Genaue Version** einzugeben. Trägt kein Server der Anwendung eine deklarierte Technologie, bietet das Serversymbol am Zeilenende (**Auf einem Server erfassen**) dieselbe Serverliste an. Eine gehostete Technologie wird am Server geändert: Klicken Sie unter **Über** auf den Server, um seine Seite zu öffnen.

Um eine deklarierte Technologie hinzuzufügen, zu ändern oder zu entfernen und sie auf Servern zu erfassen, brauchen Sie `applications:member` und `infrastructure:member`. Eine gehostete Technologie hat kein Kreuz: Entfernen Sie sie am Server.

### Schwachstellen { #application-vulnerabilities }

Dieser Reiter erscheint, wenn Schwachstellen verfolgt werden. Sein Badge nennt die Anzahl der verschiedenen zu prüfenden Schwachstellen in den Warnungen. Der Reiter enthält die Software, die die Anwendung ist (**Verfolgte Software**), ihre Schwachstellen und dann die Schwachstellenkennungen der Software.

#### Verfolgte Software { #tracked-software }

Eine Anwendung kann eine veröffentlichte Software sein, etwa WordPress oder Grafana. Wenn Sie diese Software verfolgen, erscheinen ihre Versionen, Supportenden und Schwachstellen bei der Anwendung. Um diesen Abschnitt zu ändern, brauchen Sie `applications:member`.

**Die Software wählen**: Ähnelt der Name der Anwendung einer bekannten Software, fragt Kadratis nach, zum Beispiel „Ist das WordPress von WordPress Foundation?“

- **Ja, verfolgen** bestätigt.
- **Andere Software**, oder **Software wählen**, wenn es keinen Vorschlag gibt, öffnet eine Suche in der Software, die Ihre anderen Anwendungen verfolgen, im Kadratis-Katalog und in den Namen von CVE.org. Sie können auch den Namen verfolgen, den Sie eingeben.
- **Intern entwickelt** sagt, dass die Anwendung Ihre eigene ist: Unter ihrem Namen ist keine Schwachstelle veröffentlicht. **Nicht mehr intern** nimmt das zurück.

Wenn Sie bestätigen, wird die bei der Anwendung eingegebene Version auf jedem ihrer Server in Betrieb erfasst, der die Software noch nicht hat, oder bei der Anwendung selbst, wenn sie keinen Server hat.

**Die Software bestimmen**: Für eine verfolgte Software ohne Kennung wird nach keiner Schwachstelle gesucht. Wenn Schwachstellen verfolgt werden, zeigt der Abschnitt dann höchstens drei Produkte mit ähnlichem Namen aus dem Katalog, von CVE.org und aus der NVD. Diese Suche kommt ohne KI aus und sendet nichts nach außen.

- **Auswählen** gibt der Software die Kennungen dieses Produkts, und die Suche nach ihren Schwachstellen beginnt. **Rückgängig** in der Meldung entfernt sie wieder.
- **Intern entwickelt** sagt, dass die Anwendung Ihre eigene ist. Kadratis bittet um Bestätigung, wenn Versionen erfasst sind, denn sie werden entfernt.
- Passt keines davon, ergänzen Sie die [Kennungen](#application-identifiers) von Hand, oder ersetzen Sie die Software mit **Ändern**.

**Was der Abschnitt zeigt**: den Namen und den Hersteller der Software, die anderen Anwendungen, die sie verfolgen (**Auch verfolgt von**), und eine Zeile pro Version, mit ihrem Server, dem Tag der Erfassung (**Von Hand** bei einer von Ihnen eingegebenen Version), ihrem Supportende und ihren Schwachstellen. Ein [Inventarimport](inventory-import.md) hält die Versionen aktuell.

- **Version hinzufügen** erfasst eine Version auf einem Server oder ohne Server. Die Liste bietet die bekannten Versionen an, die neueste zuerst. Sie können auch eine andere Nummer eingeben. Das Kreuz am Ende einer Zeile entfernt sie. Verlässt die Anwendung einen Server, verlässt ihn auch ihre Software, außer eine andere dort bereitgestellte Anwendung verfolgt dieselbe Software. Ein Server außer Betrieb behält seine Software.
- **Ändern** ersetzt die Software, und **Entfernen** entfernt sie. Beide bitten um eine Bestätigung, denn die für diese Anwendung erfassten Versionen werden mit entfernt. Ein Server, der auch zu einer anderen Anwendung mit derselben verfolgten Software gehört, behält seine Version. Nach **Entfernen** hält der [Inventarimport](inventory-import.md) die Bereitstellungen weiter aktuell und verfolgt erst dann wieder eine Software, wenn jemand eine gewählt hat. Nach **Ändern** schreibt der nächste Import die Versionen zur neuen Software.
- **In die Schwachstellenwarnungen aufnehmen** ist standardmäßig ein. Schalten Sie es aus, um diese Software aus den Zählern und den E-Mails herauszuhalten. Siehe [Warnungen](vulnerabilities.md#warnungen). Diese Einstellung gilt für alle Anwendungen, die die Software verfolgen. Sehen Sie einige davon nicht, steht ihre Anzahl unter dem Schalter.

Die Versionen erscheinen dann in der Liste, in der Kopfzeile, im Eigenschaftenbereich und im Export. Wenn Sie eine exportierte Datei importieren, bleiben diese Versionen unverändert.

#### Dasselbe Produkt zusammenführen { #merge }

Wenn eine Technologie oder ein Dienstprogramm dasselbe Produkt wie die verfolgte Software ist, sagt es eine Zeile, zum Beispiel „UTI-12 Grafana ist dasselbe Produkt, auf 3 Servern.“ **Zusammenführen** nimmt den Eintrag in die Anwendung auf. Dafür brauchen Sie `infrastructure:member` und `applications:member`.

Bevor Sie bestätigen, zeigt das Fenster, was die Anwendung erhält, was sie behält und was verloren geht. Die Anwendung behält ihre eigenen Felder, und die Versionen, Server und Schwachstellen werden zusammengelegt. **Eine Zusammenführung lässt sich nicht rückgängig machen.** Einzelheiten siehe [Dasselbe Produkt zusammenführen](utilities.md#merge).

#### Zu prüfende Schwachstellen { #vulnerabilities-to-review }

Der Abschnitt **Schwachstellen** listet die noch zu prüfenden Schwachstellen der Anwendung, in den Warnungen. Die Zahl neben dem Titel ist die Zahl der verschiedenen zu prüfenden Schwachstellen: Ein Klick darauf öffnet die Seite [Schwachstellen](vulnerabilities.md), gefiltert auf die Anwendung. Eine Zeile pro Software und Version:

| Spalte | Was sie zeigt |
|---|---|
| **Software**, **Version** | Die Software und ihre genaue Version oder ihre Version, wenn keine Nummer erfasst ist. Bei mehreren Nummern zeigt die Zelle die erste und die Anzahl der weiteren: Fahren Sie darüber, um sie zu lesen. **Version nicht erfasst (möglicherweise betroffen)**, wenn keine Version genannt ist |
| **Server** | Die Bereitstellungsserver, die diese Technologie und Version selbst erfasst haben. **Deklariert**, wenn die Anwendung sie deklariert und kein Server sie hat: Ein Klick darauf öffnet **Technologien**, wo Sie sie entfernen können. **Auf einem Server erfassen** bietet dann ihre Bereitstellungsserver an, wie in **Technologien** |
| **Krit.**, **Hoch**, **Mittel**, **Niedrig**, **N. bew.** | Eine Spalte pro Schweregrad (Kritisch, Hoch, Mittel, Niedrig, Nicht bewertet, der volle Name im Tooltip der Überschrift): die noch zu prüfenden Schwachstellen. Eine mit **Keine** bewertete Schwachstelle zählt bei **Niedrig** |
| **Gesamt** | Die verschiedenen noch zu prüfenden Schwachstellen dieser Zeile |

Wenn die Anwendung eine verfolgte Software hat oder intern entwickelt ist, stehen die Zeilen in zwei Gruppen: **Der Anwendung** und **Ihrer Technologien**. Wählen Sie **Alle** oder **Nur die Anwendung** neben dem Titel.

**Ansehen** öffnet die Seite [Schwachstellen](vulnerabilities.md), gefiltert auf die Anwendung und die Technologie. Wenn nichts mehr zu prüfen ist, sagt der Abschnitt es in einer Zeile. Schwachstellen, die von den Warnungen ausgeschlossen sind, wie die eines Betriebssystems, dessen genaue Version nicht erfasst ist, werden nicht gezählt: Eine Zeile unter der Tabelle nennt ihre Anzahl, zum Beispiel „12 Schwachstellen von den Warnungen ausgeschlossen“, und öffnet die Seite Schwachstellen mit ihnen. Solange Kadratis ein Produkt zum ersten Mal aus der NVD liest oder den Abgleich einer Technologie ausführt, die gerade auf dieser Anwendung oder auf einem ihrer Bereitstellungsserver erfasst wurde, zeigt der Abschnitt „Suche nach Schwachstellen läuft…“ und füllt sich von selbst. Wenn die Suche nicht abgeschlossen werden kann, sagt der Abschnitt das. Bei einer Anwendung außer Betrieb sagt der Reiter, dass ihre Schwachstellen nicht gezählt werden.

Ein Fragezeichen neben einer Version bedeutet, dass die genaue Nummer fehlt und einige Schwachstellen vielleicht schon behoben sind. Klicken Sie auf die Version, um dorthin zu gelangen, wo Sie sie eintragen. Siehe [Genaue Nummer unbekannt](vulnerabilities.md#exact-number-unknown).

**Zu aktualisierende Linux-Pakete** folgt, wenn die Anwendung auf Linux-Servern läuft, deren Pakete untersucht werden, oder wenn sie Container hat: eine Zeile pro Paket, mit den Servern und Containern, die es enthalten, der installierten Version und der Zielversion. Siehe [Linux-Pakete](vulnerabilities.md#linux-packages).

**Container** listet die Container-Images der Anwendung auf. **CycloneDX-Datei hinzufügen** (`applications:member`) fügt ein Image anhand der Liste seiner Komponenten hinzu. Bei einem bereits vorhandenen Image wählen Sie, ob Sie es ersetzen oder beide behalten. Jede Zeile nennt das Image und sein Tag, seine Linux-Distribution, die Anzahl der untersuchten Pakete, was nicht untersucht wurde, und den Tag der Datei. Der Papierkorb am Ende einer Zeile löscht den Container und alles, was darin gefunden wurde. Siehe [Container](vulnerabilities.md#containers).

Der Abschnitt zählt nur direkte Verknüpfungen. Eine Technologie, die der Abschnitt **Technologien** über den Host einer virtuellen Maschine zeigt, zählt hier nicht: Sie zählt auf dem Host. Siehe [Was Kadratis zählt](vulnerabilities.md#what-kanap-counts). Die auf ihren Servern installierten Dienstprogramme zählen beim Server.

Wer Anwendungen lesen darf, aber nicht die Infrastruktur, sieht diesen Reiter, das Badge in der Kopfzeile und die Spalte der Liste trotzdem, für die Anwendungen, die er lesen darf.

#### Schwachstellenkennungen { #application-identifiers }

Wenn die Anwendung eine Software verfolgt, enthält die Gruppe **Schwachstellenkennungen** die CPE-Kennungen und die CVE.org-Namen dieser Software. Sie ist eingeklappt, und ihr Titel sagt, was sie enthält. Ohne Kennung kann nach keiner Schwachstelle gesucht werden: **Kennung hinzufügen** öffnet die Gruppe. Um sie zu ändern, brauchen Sie `applications:member`. Die Software wird geteilt: Eine Änderung gilt für jede Anwendung, die sie verfolgt. Siehe [Schwachstellenkennungen](technologies.md#vulnerability-identifiers).

---

### Compliance

Der Reiter Compliance erfasst Datenschutz- und regulatorische Informationen.

**Was Sie bearbeiten können**:
- **Datenklasse**: Vertraulichkeitsstufe (Öffentlich, Intern, Vertraulich, Eingeschränkt oder ein in den Einstellungen definierter benutzerdefinierter Code)
- **Letzter DR-Test**: Datum des letzten Disaster-Recovery-Tests
- **Enthält PII**: Ob die Anwendung personenbezogene Daten speichert
- **Datenhaltung**: Länder, in denen Daten gespeichert werden (Mehrfachauswahl, ISO-Codes + Namen)

**Tipp**: Datenklassen sind in **IT-Landschaft > Einstellungen** konfigurierbar. Passen Sie sie an die Datenklassifizierungsrichtlinie Ihrer Organisation an.

---

### Klassifizierung und Kontinuität

Der Bereich Compliance erfasst auch die Entscheidungen zu Kontinuität und Klassifizierung der Anwendung. Fehlende Werte werden als **Nicht festgelegt** angezeigt; Kadratis ersetzt sie nicht durch eine Standardstufe.

Der Reiter ist in vier Blöcke gegliedert, in der Reihenfolge einer Business-Impact-Analyse.

**Kritikalität**:
- Die **Geschäftskritikalität** wird aus den von Ihrer Organisation definierten Stufen gewählt. Jede Option zeigt die Definition der Stufe, in der Regel die Unterbrechung, die die Aktivität tolerieren kann. Die Stufe ist eine stabile Referenz: Das Umbenennen einer Stufe, das Ändern ihrer Definition oder das Umsortieren des Katalogs in den Einstellungen verschiebt nie eine Anwendung auf eine andere Stufe.
- Die **Cyberkritikalität** wird unabhängig gewählt. Das Auswahlmenü zeigt die Beschreibung jeder Stufe; wählen Sie die Stufe mit den höchsten plausiblen Folgen. Verwechseln Sie Cyberkritikalität nicht mit dem Risikoniveau!

**Daten**:
- **Datenvertraulichkeit** verwendet den Datenklassenkatalog der Organisation.
- **Enthält personenbezogene Daten** und **Datenresidenz** vervollständigen das Datenbild.
- Personenbezogene Daten, geschäftliche und Cyber-Kritikalität sowie das Hosting der Instanzen entscheiden auch, welche Klauseln die mit der Anwendung verknüpften Verträge enthalten sollten. Siehe den Reiter **Compliance** unter [Verträge](contracts.md#compliance).

**Kontinuität und Wiederanlauf**:
- Die **Wiederherstellungswelle** bezeichnet die Reihenfolge der Wiederherstellung, keine Dauer und keinen Schweregrad.
- Das **RTO** ist das Ziel für die Wiederherstellungszeit. Das **RPO** ist der zulässige Datenverlust und darf null sein. Erreicht das RTO die maximal tolerierbare Ausfallzeit, die auf der gewählten Geschäftsstufe definiert ist, zeigt Kadratis einen Hinweis, behält aber beide Werte.
- Unter der Welle listet Kadratis die Schnittstellen auf, die diese Anwendung mit einer Anwendung in einer **späteren** Welle verbinden („Austausch mit CRM, geplant in V3"), mit einem Link zu jeder Schnittstelle. Beide Anwendungen müssen laufen, damit der Fluss funktioniert; der Verantwortliche des Wiederherstellungsplans entscheidet. Außer Betrieb genommene Schnittstellen werden ignoriert, und Benutzer mit eingeschränktem Bereich als Fachbereichs-Mitwirkender sehen diese Liste nicht.
- **Letzter Wiederherstellungstest** enthält das Datum des letzten Tests. Ein Link aus diesem Bereich verwendet die einzige **Wissen** im Reiter Übersicht und erzeugt keinen doppelten Datensatz. Ältere URL-Links bleiben unter Beziehungen verfügbar.

Zwei dezente Hinweise können erscheinen: Daten auf der höchsten Vertraulichkeitsstufe in Kombination mit der niedrigsten Cyber-Kritikalität sowie eine Anwendung auf der kritischsten Geschäftsstufe ohne Wiederherstellungstest in den letzten zwölf Monaten. Sie blockieren nie etwas.

**Review**:
- Die **Begründung** dokumentiert, warum die Stufen gewählt wurden und worauf der Wiederherstellungsplan beruht.
- Das Review ist ein Zeitstempel: **Als geprüft markieren** hält fest, wer die Klassifizierung wann geprüft hat. Die Aktion steht zur Verfügung, sobald Geschäftskritikalität, Cyberkritikalität, Datenvertraulichkeit, Wiederanlaufwelle und Begründung vorhanden sind.
- Prüfdatum und Prüfer bleiben danach sichtbar. Ändert sich nach dem Review ein Klassifizierungswert, eine Wiederanlaufreferenz oder die Datenresidenz, zeigt der Reiter **Seit der Prüfung geändert** und die Liste **Erneut prüfen**. Eine Änderung von Name oder Herausgeber hat keine Auswirkung. Eine Änderung des Katalogs in den Einstellungen macht ein Review nie ungültig.

### Beziehungen

Der Reiter Beziehungen zeigt, womit diese Anwendung verknüpft ist: ihre Budgetzeilen, Verträge, Projekte, Anfragen, Aufgaben und Vorfälle, jeweils in einer eigenen Tabelle, danach ihre Links und Dateien. Die Technologien stehen im Reiter [Betrieb](#operations), die Geschäftsprozesse im [Eigenschaftenbereich](#eigenschaftenbereich). Klicken Sie auf eine Zeile, um den Datensatz zu öffnen. Das Reiter-Badge zählt die verknüpften Budgetzeilen, Verträge, Projekte, Anfragen und Vorfälle sowie die Links und Dateien. Aufgaben werden nicht gezählt.

**Komponenten** (nur wenn „Kann Unteranwendungen haben" aktiviert ist): eine Tabelle, die die Unteranwendungen dieser Suite mit ihrem Lebenszyklus und ihrer Kritikalität auflistet. Klicken Sie auf eine Zeile, um den Arbeitsbereich der Unteranwendung zu öffnen.

**Verknüpfte Datensätze**, jeweils eine Tabelle:

| Abschnitt | Spalten |
|---|---|
| **Budgetzeilen** | Referenz (`BL-12`), Name, Typ (OPEX oder CAPEX), Lieferant und der Betrag des laufenden Jahres in Ihrer Standard-Budgetspalte, in der Berichtswährung. Ein Strich bedeutet, dass die Zeile für das Jahr kein Budget hat |
| **Verträge** | Referenz (`CTR-3`), Name, Lieferant, Ende der laufenden Laufzeit, Jahresbetrag in der Vertragswährung, Verlängerung (stillschweigend oder manuell) |
| **Projekte** | Referenz (`PRJ-7`), Name, Status, geplantes Ende |
| **Anfragen** | Referenz (`REQ-23`), Name, Status, gewünschte Lieferung |
| **Aufgaben** | Referenz (`T-118`), Titel, Status, zugewiesene Person, Fälligkeit. Es erscheinen nur die Aufgaben, die mit dieser Anwendung selbst verknüpft sind, nicht die Aufgaben ihrer Projekte |
| **Vorfälle** | Referenz (`INC-14`), Titel, Schweregrad, Status, Erkennungsdatum |

Ein vertraulicher Vorfall erscheint nur für die Personen, die ihn im Vorfallregister sehen dürfen, und ohne seinen Titel.

Orange Daten verlangen Aufmerksamkeit: ein Vertrag, dessen Verlängerungsentscheidung in Ihr Entscheidungsfenster für Verträge fällt, oder eine offene Aufgabe nach ihrer Fälligkeit. Eine deaktivierte Budgetzeile oder ein deaktivierter Vertrag bleibt mit ausgegrautem Namen aufgeführt. Sie sehen nur die Abschnitte der Module, die Sie lesen dürfen.

Ab zwei Zeilen enden Budgetzeilen und Verträge mit einer Summenzeile. Die Summe der Budgetzeilen steht in der Berichtswährung. Eine Zeile, deren Währung für das Jahr keinen Wechselkurs hat, zeigt ihren Betrag in ihrer eigenen Währung mit einer kleinen orangefarbenen Markierung, und die Summe lässt sie aus. Ein einzeiliger Hinweis unter der Tabelle nennt sie, zum Beispiel „1 Zeile ohne Wechselkurs ausgeschlossen: USD 2026.“ Siehe [Manuelle Kurse](currencies.md#manuelle-kurse). Verträge erhalten eine Summe je Währung, ohne die deaktivierten Verträge.

**Verknüpfungen hinzufügen und entfernen** (`applications:member`): **Hinzufügen** rechts neben einem Abschnitt öffnet eine Suche. Geben Sie einen Namen oder eine Referenz ein und wählen Sie ein Ergebnis: Die Verknüpfung wird sofort gespeichert. Um eine Verknüpfung zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz am Zeilenende. Das Entfernen einer Verknüpfung löscht nichts anderes. Das Verknüpfen oder Lösen eines Vorfalls erfordert zusätzlich `incidents:contributor` und wird im Journal des Vorfalls festgehalten. Ein geschlossener oder abgebrochener Vorfall kann weder verknüpft noch gelöst werden: Öffnen Sie ihn zuerst wieder.

**Verwandt**: Vorschläge von Datensätzen, die Sie verknüpfen könnten, jeweils mit dem Grund des Vorschlags:

- Verträge und Budgetzeilen des Lieferanten der Anwendung;
- Budgetzeilen eines verknüpften Vertrags oder eines verknüpften Projekts;
- Projekte, die eine mit der Anwendung verknüpfte Aufgabe enthalten.

Klicken Sie auf **Verknüpfen**, um den Vorschlag seinem Abschnitt hinzuzufügen. Der Abschnitt fehlt, wenn es nichts vorzuschlagen gibt.

**Ebenfalls verknüpft**: Eine Zeile unter den Vorschlägen zählt die Assets der Bereitstellungen der Anwendung, ihre Schnittstellen und ihre Wissensdokumente. Jede Zahl öffnet den passenden Reiter oder Abschnitt.

**Links und Dateien**: die Weblinks der Anwendung (Lieferantenportale, Monitoring-Dashboards, Dokumentation) und ihre Dateien, je eine Zeile mit Name, der Domain des Links oder der Größe der Datei und dem Datum, an dem sie hinzugefügt wurden. Klicken Sie auf einen Link, um ihn in einem neuen Tab zu öffnen, oder auf eine Datei, um sie herunterzuladen. Mit `applications:member`:

- **Link hinzufügen** öffnet einen Dialog für eine URL und einen optionalen Namen; der Link wird sofort gespeichert. Um einen Link zu ändern, fahren Sie mit der Maus über seine Zeile und klicken Sie auf den Stift.
- **Datei anhängen** öffnet die Dateiauswahl. Sie können Dateien auch auf den Abschnitt ziehen: Er wird während des Ziehens hervorgehoben.
- Um einen Link oder eine Datei zu entfernen, fahren Sie mit der Maus über die Zeile und klicken Sie auf das Kreuz. Das Entfernen eines Links zeigt eine Meldung und bietet **Rückgängig** an, womit der Link wieder angelegt wird. Das Löschen einer Datei fragt zuerst nach einer Bestätigung.

---

## Den Typ einer Anwendung ändern { #changing-type }

Manche Einträge wurden als Anwendungen angelegt, obwohl sie [Technologien](technologies.md) sind, etwa eine Datenbank-Engine oder ein Verzeichnisdienst, oder [Dienstprogramme](utilities.md), etwa ein Browser. **Typ ändern**, in der Kopfzeile oder über der Liste, gibt ihnen den richtigen Typ. Sie brauchen `applications:admin` und `infrastructure:member`.

Die Versionen, die Server und die Schwachstellen mit Ihren Entscheidungen bleiben. Die Verantwortlichen, Verträge, Budgetzeilen, Projekte und Dokumente gehen an den neuen Eintrag. Die Bereitstellungen und die anwendungsspezifischen Felder gehen verloren, und die Anwendung wird gelöscht: **Diese Änderung lässt sich nicht rückgängig machen**. Das Fenster listet all das auf, bevor Sie bestätigen.

Die Änderung wird abgelehnt, wenn eine Schnittstelle die Anwendung verwendet, wenn sie eine Suite mit Anwendungen ist oder wenn ein Vertrag oder eine Budgetzeile damit verknüpft ist, die Sie nicht sehen. Die vollständigen Regeln stehen unter [Den Typ ändern](utilities.md#change-type).

---

## Versionsverwaltung

Kadratis bietet **zwei Wege zur Verwaltung von Anwendungsversionen**, je nachdem, wie Ihre Organisation Upgrades handhabt:

| Ansatz | Am besten für | Was passiert |
|----------|----------|--------------|
| **Einfach** | Die meisten Anwendungen | Versionsfelder im Eigenschaftenbereich aktualisieren: gleicher Datensatz, neue Versionsnummer |
| **Erweitert** | Große Migrationen | **Neue Version** verwenden, um einen neuen Anwendungsdatensatz mit Versionsnachverfolgung zu erstellen: alte und neue Versionen parallel betreiben |

### Einfache Versionsverfolgung (In-Place-Updates)

Für die meisten Anwendungen (bei denen Sie upgraden und die alte Version einfach verschwindet) aktualisieren Sie **Version**, **Go-Live**, **Support-Ende** und **Außerbetriebnahmedatum** im Eigenschaftenbereich. Der Versions-Chip in der Kopfzeile und die **Go-Live**-Metadaten spiegeln Ihre Einstellungen wider. Hat die Anwendung eine [verfolgte Software](#tracked-software) mit Versionen, ändern Sie die Version stattdessen dort.

Dieser Ansatz hält alles in einem einzigen Datensatz. Wenn Sie ein Upgrade durchführen, aktualisieren Sie die Versionsfelder und Sie sind fertig. Der Reiter **Verlauf** bewahrt die früheren Werte.

**Verwenden Sie dies, wenn**: Upgrades vor Ort ohne Überlappung erfolgen: eine Version ersetzt eine andere.

### Eine neue Version erstellen (Parallelmigrationen)

Für größere Anwendungsupgrades, bei denen Sie alte und neue Versionen parallel über verschiedene Umgebungen betreiben müssen (z. B. SAP S/4HANA 1909 in Prod, während 2023 in QA ist), verwenden Sie **Neue Version** in der Kopfzeile des Arbeitsbereichs.

Der Assistent hat drei Schritte:

1. **Versionsdetails**: Neuen Anwendungsnamen, Versionsbezeichnung, **Go-Live**- und **Support-Ende**-Daten. Der Name muss frei sein (siehe [Eindeutige Namen](#unique-names)), und das **Support-Ende** darf nicht vor dem **Go-Live** liegen.
2. **Kopieroptionen**: wählen, was von der Quelle kopiert wird. Standardwerte unten gezeigt.
3. **Schnittstellen**: wählen, welche Schnittstellen zur neuen Version migriert werden sollen.

Prüfen Sie vor der Bestätigung die Referenz der Schnittstelle und die Anwendungen auf beiden Seiten. Wenn sich eine ausgewählte Schnittstelle ändert, kehrt der Assistent zu den Kopieroptionen zurück. Prüfen Sie Ihre Auswahl erneut. Beim abgebrochenen Versuch werden weder Anwendungen noch Schnittstellen angelegt.

Die neue Version wird als separate Anwendung erstellt mit:
- Einem **Vorgeschlagen**-Lebenszyklus (bereit zur Konfiguration vor dem Go-Live)
- Einem Link zu seinem Vorgänger (verwendet von der Versions-Zeitleiste)
- Kopierten Daten basierend auf Ihren Auswahlen
- Duplizierten Schnittstellen, die auf die neue Version verweisen

Nach dem Erstellen nennt eine Meldung die Referenz der neuen Version. Die beiden Anwendungen sind dann im Eigenschaftenbereich über **Vorherige Version** und **Nächste Version** miteinander verknüpft.

Klassifizierungs- und Kontinuitätswerte werden kopiert, die neue Version beginnt jedoch mit einem zurückgesetzten Review und ohne kopierten letzten Wiederherstellungstest.

### Was kopiert wird

| Option | Standard |
|--------|---------|
| Verantwortliche (Business und IT) | Ein |
| Unternehmen | Ein |
| Abteilungen | Ein |
| Datenhaltung | Ein |
| Links | Ein |
| Supportkontakte | Ein |
| Budgetzeilen (OPEX + CAPEX, gepaart) | Ein |
| Verträge | Ein |
| Bereitstellungen | Aus |
| Schnittstelleninstanzen | Aus (nur verfügbar, wenn Bereitstellungen ausgewählt ist) |

**Immer kopiert**: die Beschreibung, die Geschäftsprozesse, die Zugriffsmethoden, die Kontrollkästchen **Extern zugänglich**, **Datenintegration / ETL** und **Kann untergeordnete Anwendungen haben** sowie die manuell erfasste Benutzerzahl. Die neue Version behält auch dieselbe [verfolgte Software](#tracked-software), ohne ihre Versionen, oder den Vermerk **Intern entwickelt**.

**Nicht kopiert** (muss neu eingerichtet werden): Suite-Mitgliedschaft, Anhänge, die Daten der Quelle, der letzte Wiederherstellungstest, die Klassifizierungsprüfung und Server-Zuweisungen. Der Assistent listet sie auf.

### Schnittstellenmigration

Der Assistent listet alle Schnittstellen auf, die diese Anwendung als Quelle, Ziel oder Middleware oder zum Ausführen eines Jobs nutzen. Wählen Sie die zu kopierenden Schnittstellen aus. Jede Kopie verweist auf die neue Version und enthält die Flüsse, Zuordnungsregeln, Verantwortlichen, Unternehmen, Schlüsselkennungen, Verknüpfungen, Angaben zur Datenhaltung und die Spezifikation mit Text und Bildern. Eine leere Schnittstellen-ID bleibt leer. Die Kopien starten mit dem Lebenszyklus **Vorgeschlagen**. Die ursprünglichen Schnittstellen bleiben mit der alten Version verknüpft.

**Bereitstellungen kopieren**: Die kopierten Bereitstellungen behalten ihren Namen. Werden **Unternehmen** mitkopiert, behalten sie ihre Unternehmen. Ohne sie ist jede Kopie gemeinsam. Unterscheiden sich zwei Bereitstellungen einer Umgebung und eines Namens nur durch ihre Unternehmen, wird die Kopie abgelehnt: Kopieren Sie die Unternehmen der Anwendung mit.

Wenn Sie die **Schnittstelleninstanzen kopieren** möchten, wählen Sie **Bereitstellungen** und **Schnittstelleninstanzen**. Damit werden die Instanzen jeder ausgewählten Schnittstelle vollständig kopiert, mit allen Flüssen auf dem ganzen Pfad. Das gilt für Quell-, Ziel- und Middleware-Anwendungen. Jede Instanz behält ihren Namen, ihre Umgebung, ihre Unternehmen, ihre Ausschlüsse und ihre Netzwerkverknüpfungen. Sie verwendet dieselben [Jobs](interfaces.md#jobs) wie das Original. Läuft ein Job auf der versionierten Anwendung, tritt der gleichnamige Job auf der neuen Bereitstellung an seine Stelle. Fehlt er, wird er mit denselben Einstellungen angelegt. Diese Einstellungen beschreiben noch die vorherige Version: Prüfen Sie sie für die neue. Die kopierten Instanzen und alle ihre Flüsse starten mit dem Status **Vorgeschlagen**. Die Flüsse an der versionierten Anwendung wechseln auf ihre neuen Bereitstellungen. Die anderen Bereitstellungen bleiben unverändert. Eine Schnittstelle, die die Anwendung nur zum Ausführen eines Jobs nutzt, erscheint im Assistenten nur, wenn Sie die Instanzen kopieren. Ist eine ausgewählte Schnittstelle oder eine ihrer Instanzen auf ein Unternehmen beschränkt, kopieren Sie **Unternehmen** mit. Ohne sie wird die Kopie abgelehnt.

Jede Kopie hat eigene Status und eigene Netzwerkverknüpfungen. Die Änderung eines Jobs, den beide Schnittstellen verwenden, gilt für beide.

**Tipp**: Verwenden Sie dies beim Upgrade Ihres ERP oder ETL: migrieren Sie die kritischen Schnittstellen und kopieren Sie optional die Instanzen, um einen Vorsprung bei der Umgebungskonfiguration zu erhalten.

---

## Anwendungen kopieren

Es gibt zwei Möglichkeiten, eine Anwendung in Kadratis zu kopieren:

### Element kopieren (aus dem Anwendungsraster)

Verwenden Sie dies, wenn Sie ein unabhängiges Duplikat einer Anwendung erstellen möchten, typischerweise um einen ähnlichen Anwendungseintrag ohne Versionsverkettung zu erstellen.

1. Wählen Sie eine Anwendung im Raster aus
2. Klicken Sie auf **Element kopieren**
3. Das System erstellt eine Kopie mit dem Namen der Quelle und einem Suffix in der Sprache Ihres Bildschirms: „CRM (Kopie)", auf Englisch „CRM (copy)". Ist dieser Name vergeben, wird die Kopie nummeriert: „CRM (Kopie 2)", dann „CRM (Kopie 3)"
4. Sie werden zur neuen Anwendung navigiert, um Änderungen vorzunehmen

**Was kopiert wird**: Alle Kernfelder (außer dem Datum des letzten DR-Tests), einschließlich Klassifizierungs- und Kontinuitätswerten, Verantwortliche, Unternehmen, Abteilungen, Suites, OPEX/CAPEX-Zeilen, Verträge, Verknüpfungen, Datenhaltung und Supportkontakte. Das Review der Kopie wird zurückgesetzt. Die Kopie behält dieselbe [verfolgte Software](#tracked-software) oder den Vermerk **Intern entwickelt**.

**Was NICHT kopiert wird**: Bereitstellungen, Schnittstellen, Server-Zuweisungen, Anhänge, Versionsfelder (Version, Go-Live-Datum, Support-Ende).

### Vergleich: Element kopieren vs. Neue Version

| Aspekt | Element kopieren | Neue Version |
|--------|-----------|-------------------|
| **Zweck** | Unabhängiges Duplikat | Versionierter Nachfolger mit Verkettung |
| **Benutzeroptionen** | Keine (automatisch) | 3-Schritt-Assistent |
| **Verkettung** | Keine Vorgängerverknüpfung | Setzt Vorgänger |
| **Lebenszyklus** | Erhalten | Auf Vorgeschlagen zurückgesetzt |
| **Name** | „(Kopie)"-Suffix, nummeriert, wenn der Name vergeben ist | Vom Benutzer angegeben, muss frei sein |

**Beziehungen**:

| Beziehung | Element kopieren | Neue Version |
|----------|-----------|--------------------|
| Verantwortliche (Business und IT) | Ja | Optional (Standard: ja) |
| Unternehmen | Ja | Optional (Standard: ja) |
| Abteilungen | Ja | Optional (Standard: ja) |
| Datenhaltung | Ja | Optional (Standard: ja) |
| Links | Ja | Optional (Standard: ja) |
| Supportkontakte | Ja | Optional (Standard: ja) |
| Geschäftsprozesse | Nein | Ja |
| Suites (Mitgliedschaft) | Ja | Nein |
| OPEX-Zeilen | Ja | Optional (Standard: ja) |
| CAPEX-Zeilen | Ja | Optional (Standard: ja) |
| Verträge | Ja | Optional (Standard: ja) |
| Bereitstellungen | Nein | Optional (Standard: nein) |
| Schnittstelleninstanzen | Nein | Optional (Standard: nein) |
| Schnittstellen | Nein | Vom Benutzer ausgewählt |
| Server-Zuweisungen | Nein | Nein |
| Anhänge | Nein | Nein |

**Kernfelder**:

| Feld | Element kopieren | Neue Version |
|-------|-----------|--------------------|
| Beschreibung | Ja | Ja |
| Zugriffsmethoden | Ja | Ja |
| ETL aktiviert | Ja | Ja |
| Support-Notizen | Ja | Ja |
| Letzter DR-Test | Nein | Nein |
| Versionsfelder | Nein | Vom Benutzer angegeben |
| Benutzer-Überschreibung | Ja | Ja |
| Benutzerjahr | Ja | Auf aktuelles Jahr zurückgesetzt |

---

## CSV-Import/Export

Pflegen Sie Ihr Anwendungsinventar im großen Maßstab mit Import und Export. Diese Funktion unterstützt Massenoperationen für das initiale Datenladen, periodische Updates aus externen Systemen und Datenextraktion für Berichte.

### Zugriff auf CSV-Funktionen

Aus der Anwendungsliste:
- **Exportieren**: Anwendungen in eine CSV-Datei oder Excel-Arbeitsmappe herunterladen
- **Importieren**: Eine CSV-Datei oder Excel-Arbeitsmappe hochladen, um Anwendungen zu erstellen oder zu aktualisieren
- **Vorlage herunterladen** (im Import-Dialog): Eine leere CSV mit korrekten Spaltenköpfen erhalten
- **Beispiel herunterladen** (im Import-Dialog): eine Excel-Arbeitsmappe mit Beispielanwendungen und dem, was jede Spalte aufnimmt. Siehe [Beispieldateien](csv-files.md#example-files)

**Erforderliche Berechtigungen**: `applications:admin` für Import-/Export-Operationen.

### Exportoptionen { #export-options }

**Inhalt der Datei**: die Anwendungen, die die Liste anzeigt. Der Export folgt den Spaltenfiltern, der Schnellsuche und der Auswahl **Anzeigen** (**Meine Anwendungen**, **Anwendungen meines Teams** oder **Alle Anwendungen**). Der Dialog nennt die Zahl der Anwendungen, die die Datei enthalten wird. Ohne Filter auf **Lebenszyklus** fehlen außer Betrieb genommene Anwendungen, wie in der Liste. Die Zeilen behalten die Reihenfolge der Liste.

**Format**: **CSV** oder **Excel (.xlsx)**, im Dialog gewählt und von Ihrem Browser gespeichert. Die Arbeitsmappe enthält dieselben Spalten wie die CSV-Datei auf einem Blatt, mit Zahlen und Datumsangaben als Werte, die Excel sortieren und filtern kann. Der Import liest beides; in einer Arbeitsmappe liest er das erste Blatt. Siehe [CSV- und Excel-Dateien](csv-files.md).

**Spalten**: Der vollständige Export beginnt mit `id` und der Referenz (`APP-12`), dann folgen die Spalten dem Arbeitsbereich, Registerkarte für Registerkarte. Ihre Titel stehen in der Sprache Ihrer Oberfläche, und der Import liest sie in jeder Sprache. Der Import ignoriert die Referenz.

**Sprache der Werte**: Katalogwerte (Kategorie, Lebenszyklus, Kritikalität, Cyberkritikalität, Wiederherstellungswelle, Datenklasse, Zugriffsmethoden) und der Status werden so geschrieben, wie der Bildschirm sie zeigt, in der Sprache Ihres Bildschirms: `Active` auf Englisch, `Aktiv` auf Deutsch. Ein Name, den Ihre Organisation einem Wert unter **IT-Landschaft > Einstellungen** gegeben hat, bleibt unverändert.

**Voreinstellungen**:

| Voreinstellung | Beschreibung |
|--------|-------------|
| **Vollständiger Export (zum Reimport)** | Alle Felder einschließlich berechneter Werte. Diese Option ist voreingestellt. |
| **Datenanreicherung** | Nur Felder, die Sie bearbeiten und wieder importieren können. |
| **Unternehmen und Bereitstellungen (schreibgeschützt)** | Referenz, Anwendung, Unternehmen, Abteilungen und Bereitstellungen. Die Datei enthält **Gesamter Konzern** und Bezeichnungen wie **Prod (Europa) · Nord, Süd**. Der Import lehnt diese Kopie ab. |

In Dateien für den Reimport steht `__ALL__` für den gesamten Konzern. Das Hilfesymbol neben **Vorlage herunterladen** zeigt, wie Sie [Bereitstellungen](#csv-deployments) eingeben. Bei einem unbekannten Unternehmen oder einer unbekannten Abteilung nennt der Bericht den Namen und die zu korrigierende Zeile.

**Vorlagen-Export**: Lädt nur Spaltenköpfe herunter: nützlich für die Vorbereitung von Importdateien mit der korrekten Struktur. Die Vorlage enthält alle importierbaren Felder, mit den Spaltentiteln des Exports in der Sprache Ihrer Oberfläche. Siehe [CSV- und Excel-Dateien](csv-files.md).

**Benutzerdefinierte Auswahl**: Wählen Sie bestimmte Felder, die in Ihren Export aufgenommen werden sollen.

### Import-Workflow

1. **Datei vorbereiten**: eine CSV-Datei oder eine Excel-Arbeitsmappe (`.xlsx`). Speichern Sie eine CSV-Datei als UTF-8. Kommas und Semikolons funktionieren beide, ebenso eine von Excel als einfache CSV gespeicherte Datei (Windows-1252). Laden Sie eine Vorlage herunter, um korrekte Spaltenköpfe sicherzustellen. Trennzeichen, Beträge, Datumsangaben und Ja oder Nein jeder Sprache stehen unter [CSV- und Excel-Dateien](csv-files.md).

2. **Importeinstellungen wählen**:
   - **Operation**:
     - `Upsert` (Standard): Neue Anwendungen erstellen oder vorhandene aktualisieren
     - `Nur aktualisieren`: Nur vorhandene Anwendungen ändern, neue überspringen
     - `Nur einfügen`: Nur neue Anwendungen erstellen, vorhandene überspringen

     Die Operation gilt auch für die Verantwortlichen und die Datenresidenz: Eine Zeile, die die Operation überspringt, lässt sie unverändert.

   Eine leere Zelle behält den gespeicherten Wert, und `-` leert ihn. Siehe [Leere Zellen und `-`](csv-files.md#empty-cells-and-clearing) und [Abgleich und Updates](#abgleich-und-updates).

3. **Zuerst validieren**: Klicken Sie auf **Preflight**, um Ihre Datei ohne Änderungen zu validieren. Überprüfen Sie Fehler und Warnungen.

4. **Änderungen anwenden**: Wenn die Validierung erfolgreich ist, klicken Sie auf **Importieren**, um Änderungen zu übernehmen.

### Zeilenprüfungen

Der Preflight wendet dieselben Regeln an wie der Arbeitsbereich. Eine Zeile wird abgelehnt, wenn:

- ihr Name länger als 200 Zeichen ist oder bereits eine andere Anwendung ihn trägt (siehe [Eindeutige Namen](#unique-names));
- ihr Name zu zwei vorhandenen Anwendungen passt: Fügen Sie die Spalte `id` hinzu, um eine auszuwählen;
- ihre Kategorie oder ihr Lebenszyklus zu keinem Code und keinem Namen des Katalogs passt;
- eine Verantwortlichen-E-Mail zu keinem Benutzer passt;
- ein Unternehmen oder eine Abteilung unbekannt oder deaktiviert ist, eine Abteilung zu einem Unternehmen gehört, das die Zeile nicht wählt, oder ein Abteilungsname mehrdeutig ist (siehe [Unternehmen und Abteilungen](#csv-companies-and-departments));
- das Entfernen eines Unternehmens Schnittstellen oder Bereitstellungen der Anwendung ändern würde (siehe [Ein Unternehmen entfernen](#removing-a-company));
- ihre Zelle **Bereitstellungen** nicht gelesen werden kann oder ein Unternehmen nennt, das die Zeile nicht wählt (siehe [Bereitstellungen](#csv-deployments));
- ihr **Support-Ende** oder ihr **Außerbetriebnahmedatum** vor ihrem **Go-Live** liegt;
- `is_suite` für eine Suite, die noch Anwendungen enthält, `no` ist.

Eine Datei mit einer einzigen abgelehnten Zeile lädt nichts. Siehe [CSV- und Excel-Dateien](csv-files.md).

### Feldreferenz

Der Import liest die technischen Namen unten, dazu die Spaltentitel der Vorlage.

**Übersichtsfelder**:

| CSV-Spalte | Beschreibung | Erforderlich | Hinweise |
|------------|-------------|----------|-------|
| `id` | Anwendungs-UUID | Nein | Für Updates; bei neuen Anwendungen leer lassen |
| `name` | Anwendungsname | Ja | Höchstens 200 Zeichen. Dient dem Abgleich mit vorhandenen Anwendungen |
| `description` | Was die Anwendung tut | Nein | Die Beschreibung des Reiters **Übersicht**. Ein Text, den die Beschreibung bereits enthält, ändert nichts |
| `category` | Hauptzweck | Nein | Akzeptiert Code oder Bezeichnung aus den Einstellungen. Ein unbekannter Wert führt zur Ablehnung der Zeile |
| `supplier_name` | Lieferantenname | Nein | Muss mit vorhandenem Lieferanten übereinstimmen |
| `editor` | Software-Herausgeber | Nein | Freitext (z. B. Microsoft, SAP) |
| `criticality` | Geschäftskritikalität | Nein | Akzeptiert Code oder Bezeichnung aus den Einstellungen; `-` leert den Wert |
| `lifecycle` | Aktueller Status | Nein | Akzeptiert Code oder Bezeichnung aus den Einstellungen. Ein unbekannter Wert führt zur Ablehnung der Zeile |
| `is_suite` | Kann Unteranwendungen haben | Nein | `ja` oder `nein` |

**Versionsfelder**:

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `version` | Aktuelle Version | Freitext. Der Export gibt die Versionen der [verfolgten Software](#tracked-software) an, wenn sie welche hat |
| `go_live_date` | Wann die Version live ging | Datumsformat: YYYY-MM-DD |
| `end_of_support_date` | Datum des Herstellersupportendes | Datumsformat: YYYY-MM-DD |
| `retired_date` | Außerbetriebnahmedatum | Datumsformat: YYYY-MM-DD |

**Technische Felder**:

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `access_methods` | Wie Benutzer zugreifen | Komma-getrennte Codes oder Bezeichnungen aus den Einstellungen (z. B. `web,mobile,vdi`) |
| `external_facing` | Aus dem Internet zugänglich | `ja` oder `nein` |
| `etl_enabled` | Datenintegration | `ja` oder `nein` |
| `support_notes` | Support-Informationen | Freitext |
| `licensing` | Lizenzbedingungen | Freitext |
| `notes` | Interne Notizen | Freitext |

**Compliance-Felder**:

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `data_class` | Datenklassifizierung | Akzeptiert Code oder Bezeichnung aus den Einstellungen |
| `last_dr_test` | Datum des letzten DR-Tests | Datumsformat: YYYY-MM-DD |
| `contains_pii` | Speichert personenbezogene Daten | `ja` oder `nein` |
| `data_residency` | Datenspeicherländer | ISO-Ländercodes, komma-getrennt (z. B. `FR,DE`). Eine ausgefüllte Zelle ersetzt die gespeicherten Länder, und `-` leert sie |

**Klassifizierungsfelder**:

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|---------|
| `criticality` | Stufe der Geschäftskritikalität | Mandantencode oder eindeutige Bezeichnung |
| `cyber_criticality` | Cyber-Folgenstufe | Mandantencode oder eindeutige Bezeichnung |
| `recovery_wave` | Wiederherstellungsreihenfolge | Mandantencode oder eindeutige Bezeichnung |
| `rto_minutes` / `rpo_minutes` | Wiederherstellungsziele | Ganze Minuten; RPO darf null sein |
| `classification_justification` | Begründung | Freitext |

`-` leert die Kritikalität, die Cyberkritikalität, die Datenklasse, die Wiederanlaufwelle, die RTO, die RPO, die Begründung und den letzten DR-Test. `contains_pii` kann nicht geleert werden: `-` führt dort zur Ablehnung der Zeile. Eine Datei, die noch `__CLEAR__` verwendet, funktioniert: Es wird als `-` gelesen.

**Verantwortlichen-Felder**:

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `business_owner_email_1`, `business_owner_email_2`, ... | E-Mails der Fachverantwortlichen | Müssen der E-Mail eines vorhandenen Benutzers entsprechen. Eine unbekannte E-Mail führt zur Ablehnung der Zeile |
| `it_owner_email_1`, `it_owner_email_2`, ... | E-Mails der IT-Verantwortlichen | Müssen der E-Mail eines vorhandenen Benutzers entsprechen. Eine unbekannte E-Mail führt zur Ablehnung der Zeile |

Die Verantwortlichen jedes Typs folgen ihren eigenen Zellen. Wenn alle Zellen eines Typs leer sind, behält die Anwendung ihre Verantwortlichen dieses Typs. Die E-Mail-Adressen in den Zellen sind die ganze Liste dieses Typs und ersetzen die gespeicherten Verantwortlichen. `-` allein leert den Typ. Ein `-` neben E-Mail-Adressen fügt nichts hinzu.

#### Unternehmen und Abteilungen { #csv-companies-and-departments }

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `companies` | Unternehmen, die die Anwendung nutzen | Namen oder Referenzen (`COMP-4`), getrennt durch `;`. `__ALL__` steht in jeder Sprache für den gesamten Konzern |
| `departments` | Gewählte Abteilungen | Namen oder Referenzen (`DEPT-2`), getrennt durch `;`. Ein Name, den mehrere Unternehmen verwenden, wird `Abteilung · Unternehmen` geschrieben |

Eine leere Zelle behält den gespeicherten Wert. Eine neue Anwendung mit leerer Zelle **Unternehmen** wird vom gesamten Konzern genutzt. `-` leert **Abteilungen**. In **Unternehmen** wird `-` für eine bestehende Anwendung abgelehnt: Nennen Sie ein Unternehmen oder schreiben Sie `__ALL__`. Ändert sich die Zelle **Unternehmen** und ist die Zelle **Abteilungen** leer, bleiben die Abteilungen der behaltenen Unternehmen, und die der entfernten Unternehmen gehen. Der Export schreibt jede Abteilung mit ihrem Unternehmen, wenn die Anwendung mehrere Unternehmen hat. In einem Namen behält `\` das folgende Zeichen als Text: Schreiben Sie `\;` für ein `;` und `\\` für ein `\`, wie es der Export tut.

#### Bereitstellungen { #csv-deployments }

| CSV-Spalte | Beschreibung | Hinweise |
|------------|-------------|-------|
| `deployments` | Die Bereitstellungen der Anwendung | Ein Eintrag pro Bereitstellung, getrennt durch `; `. Siehe unten |

Jeder Eintrag wird `umgebung/name:Unternehmen 1|Unternehmen 2` geschrieben:

- die Umgebung ist ihr Code: `prod`, `pre_prod`, `qa`, `test`, `dev` oder `sandbox`;
- `/` und ein Name sind optional. Ein Name hat höchstens 200 Zeichen;
- `:` und die Unternehmen sind optional. Unternehmen werden durch `|` getrennt, nach Name (Groß- und Kleinschreibung egal) oder Referenz (`COMP-4`). Ohne Unternehmen ist die Bereitstellung gemeinsam;
- im Namen einer Bereitstellung oder eines Unternehmens behält `\` das folgende Zeichen als Text: Schreiben Sie `\;`, `\:`, `\/`, `\|` und `\\` für diese Zeichen, zum Beispiel `prod/EU\:West:Unternehmen A`.

Zum Beispiel ergibt `prod:Unternehmen A; prod:Unternehmen B; prod/Konzern; qa` zwei Produktionen, die je einem Unternehmen vorbehalten sind, eine gemeinsame Produktion namens „Konzern“ und eine gemeinsame QA-Bereitstellung. Der Export schreibt die Produktion zuerst, mit diesen Zeichen maskiert, sodass jeder Name unverändert wieder importiert wird.

Beim Import:

- Ein Eintrag, der einer Bereitstellung nach Umgebung, Name und Unternehmen entspricht, ändert nichts.
- Sonst gibt ein Eintrag mit Unternehmen diese der einzigen Bereitstellung dieser Umgebung und dieses Namens, die kein anderer Eintrag der Zelle nennt. Gibt es keine solche Bereitstellung, legt der Eintrag eine an.
- Ein Eintrag ohne Unternehmen ist eine gemeinsame Bereitstellung, die angelegt wird, wenn es sie nicht gibt. Er macht nie eine Bereitstellung gemeinsam, die Unternehmen nennt. Um neben einer solchen Bereitstellung eine gemeinsame hinzuzufügen, schreiben Sie auch diese in die Zelle, mit ihren Unternehmen.
- Der Import löscht nie eine Bereitstellung. Eine leere Zelle behält die Bereitstellungen, und `-` wird abgelehnt.

Die Unternehmen eines Eintrags müssen Unternehmen der Anwendung sein, sobald die Zeile geschrieben ist: Nennen Sie sie zuerst in `companies`. Die Zeile wird abgelehnt, wenn ein Eintrag nicht gelesen werden kann oder doppelt vorkommt, wenn eine Umgebung oder ein Unternehmen unbekannt ist, wenn ein Eintrag mehrere Bereitstellungen ändern könnte (schreiben Sie jede Bereitstellung mit ihren Unternehmen, oder geben Sie ihnen Namen), wenn ein Eintrag ohne Unternehmen eine Bereitstellung gemeinsam machen würde, die Unternehmen nennt, wenn ein Name zu lang ist, und wenn eine Bereitstellung einem Unternehmen nicht mehr dienen würde, von dem Schnittstelleninstanzen abhängen (auch eine gemeinsame Bereitstellung, die Unternehmen erhält). Ein Export, der unverändert wieder importiert wird, ändert nichts.

**Nur-Export-Felder** (im Vollständigen Export enthalten, aber nicht importierbar):

| CSV-Spalte | Beschreibung |
|------------|-------------|
| `status` | Aktiviert oder deaktiviert, in der Sprache Ihres Bildschirms. Wird an der Anwendung selbst geändert |
| `users_mode` | Benutzeranzahl-Methode (`manual`, `it_users`, `headcount`) |
| `users_year` | Referenzjahr für Benutzerberechnungen |
| `users_override` | Manuelle Benutzeranzahl-Überschreibung |
| `created_at` | Zeitstempel der Datensatzerstellung |
| `updated_at` | Zeitstempel der letzten Änderung |
| `vulnerabilities_to_review` | Noch zu prüfende Schwachstellen, gezählt wie in der Spalte der Liste. Leer für eine deaktivierte Anwendung |
| `severe_vulnerabilities` | Davon die kritischen oder hohen. Leer für eine deaktivierte Anwendung |

Die beiden Schwachstellenspalten fehlen, wenn Schwachstellen nicht verfolgt werden. Der Import ignoriert sie.

### Akzeptanz von Bezeichnungen und Codes

Für Felder, die in **IT-Landschaft > Einstellungen** konfiguriert sind, können Sie entweder den internen Code oder die Anzeigebezeichnung verwenden:

| Feld | Beispiel-Codes | Beispiel-Bezeichnungen |
|-------|---------------|----------------|
| Kategorie | `lob`, `productivity`, `security` | `Line-of-business`, `Productivity`, `Security` |
| Lebenszyklus | `active`, `proposed`, `deprecated` | `Active`, `Proposed`, `Deprecated` |
| Datenklasse | `public`, `internal`, `confidential` | `Public`, `Internal`, `Confidential` |

Das System normalisiert Werte automatisch beim Import, sodass `Line-of-business`, `line-of-business` und `lob` alle zur gleichen Kategorie aufgelöst werden. Die Bezeichnungen, die der Bildschirm zeigt, werden auf Englisch, Französisch, Deutsch und Spanisch akzeptiert: `Active`, `Actif`, `Aktiv` und `Activo` bezeichnen denselben Lebenszyklus. Eine in einer Sprache exportierte Datei lässt sich daher in einer anderen importieren.

Eine Kategorie, ein Lebenszyklus oder eine Zugriffsmethode, bei der **Nicht mehr anbieten** angekreuzt ist, wird in einer Zeile abgelehnt, deren Anwendung den Wert nicht bereits hat. Der Zeilenfehler listet die zulässigen Werte auf.

### Abgleich und Updates

Anwendungen werden nach **Name** abgeglichen, ohne Rücksicht auf Groß- und Kleinschreibung und auf überzählige Leerzeichen. Siehe [Namen von Datensätzen](csv-files.md#names-of-records). Wenn ein Treffer gefunden wird, behält eine leere Zelle den gespeicherten Wert, und `-` leert ihn. Spalten, die in der Datei fehlen, behalten ihre Werte. Name, `id`, Lebenszyklus, Kategorie, `is_suite`, `external_facing`, `etl_enabled`, `contains_pii` und die anderen Pflichtfelder können nicht geleert werden: `-` führt dort zur Ablehnung der Zeile, und die Meldung nennt die Spalte. Eine neue Anwendung erhält die Standardwerte.

Wenn Sie die Spalte `id` mit einer gültigen UUID einschließen, verwendet der Abgleich zuerst die ID und greift dann auf den Namen zurück. Tragen zwei vorhandene Anwendungen den Namen einer Zeile, wird die Zeile abgelehnt: Fügen Sie die Spalte `id` hinzu, um eine auszuwählen.

Eine über ihre `id` gefundene Zeile mit einem anderen Namen benennt die Anwendung um. Der neue Name muss frei sein. Der Titel des Beschreibungsdokuments der Anwendung folgt dem neuen Namen.

**Hersteller und Lieferant**: Eine Zeile mit einem Hersteller (`editor`) und ohne Lieferant wird mit dem Lieferanten dieses Namens verknüpft, sofern es ihn gibt. Die Prüfung listet diese Zuordnung mit den anderen zugeordneten Werten auf, und **Rückgängig** entfernt sie. Eine Anwendung, die bereits einen Lieferanten hat, behält ihn. `-` in `supplier_name` entfernt den Lieferanten, und der Hersteller verknüpft dann keinen. Der Hersteller bleibt so, wie er geschrieben ist. Ohne das Recht, Lieferanten zu lesen, verknüpft der Hersteller keinen Lieferanten.

### Zeilen, die einer bestehenden Anwendung ähneln { #lookalike-applications }

Eine Zeile, die eine Anwendung anlegen würde, wird standardmäßig ausgelassen, wenn sie einer bestehenden Anwendung ähnelt. So wird eine Anwendung nicht zweimal unter einem leicht abweichenden Namen angelegt. Eine Zeile ähnelt einer Anwendung in zwei Fällen:

- gleicher Name bis auf Akzente: `Gestion des depenses` und `Gestion des dépenses`
- ein ähnlicher Name mit demselben Lieferanten oder demselben Hersteller

Eine Zeile, die eine Anwendung über ihren Namen findet, aktualisiert sie weiterhin wie bisher. Die Zeilen derselben Datei werden nicht miteinander verglichen. Zwei Zeilen mit demselben Namen werden als Duplikate abgelehnt, eine ausgelassene Zeile eingeschlossen.

Die Prüfung listet diese Zeilen unter **Ähnelt einer bestehenden Anwendung** auf, mit der Anwendung, der jede ähnelt. Zeigen Sie auf eine Zeile, um zu sehen, warum sie gefunden wurde. Wählen Sie für jede Zeile:

- **Auslassen**: Die Zeile wird nicht importiert. Das ist die Voreinstellung.
- **Trotzdem anlegen**: Die Zeile wird zu einer neuen Anwendung.
- **APP-12 aktualisieren**: Die Zeile aktualisiert die Anwendung, der sie ähnelt, einschließlich Verantwortlichen und Datenresidenz. Die Anwendung behält ihren Namen. Zeigen Sie auf die Zeile, um die Spalten zu sehen, die sich ändern. „An APP-12 ändert sich nichts“ bedeutet, dass die Datei keinen ihrer Werte ändert.

**Alle trotzdem anlegen**, **Alle aktualisieren** und **Alle auslassen** über der Liste gelten für alle Zeilen. Eine danach für eine Zeile getroffene Wahl ändert nur diese Zeile. Jede Wahl prüft die Datei erneut. Mit **Nur neue hinzufügen** (der Vorgang `Nur einfügen`) wird die Aktualisierung nicht angeboten.

Der Import folgt der Wahl, die bei der Prüfung getroffen wurde. Hat sich die Lage einer Zeile seitdem geändert, wird die Zeile abgelehnt, und nichts wird importiert:

- APP-12 wurde geändert (ihre Werte, Verantwortlichen oder Datenresidenz), bei einer Zeile, die sie aktualisiert: „APP-12 wurde seit der Prüfung geändert.“
- APP-12 wurde gelöscht, bei einer Zeile, die sie aktualisiert: „Die bei der Prüfung gewählte Anwendung existiert nicht mehr.“
- eine andere Anwendung hat den Namen einer Zeile erhalten, die angelegt werden oder eine Anwendung aktualisieren soll: „APP-15 hat diesen Namen nach der Prüfung erhalten.“ Eine ausgelassene Zeile bleibt ausgelassen, und der Rest der Datei wird importiert.
- eine Zeile, die die Prüfung angelegt hätte, ähnelt jetzt einer seitdem angelegten Anwendung: „Die Zeile ähnelt seit der Prüfung APP-16.“

Der Dialog kehrt zur Prüfung zurück, die abgelehnte Zeile als Fehler. Wählen Sie für diese Zeile erneut: Die neue Prüfung liest die Anwendungen in ihrem aktuellen Stand.

### Einschränkungen

- **Bereitstellungen: nur Umgebung, Name und Unternehmen**: Die übrigen Felder einer Bereitstellung (Lebenszyklus, Basis-URL, SSO, MFA, Notizen) werden im Reiter **Bereitstellungen** gepflegt
- **Server-Zuweisungen ausgeschlossen**: Server-Bindungen müssen im Reiter Bereitstellungen eingerichtet werden
- **Schnittstellen ausgeschlossen**: Integrationsdefinitionen sind nicht Teil des Imports und Exports
- **Maximal 4 Verantwortliche pro Typ**: Bis zu 4 Fachverantwortliche und 4 IT-Verantwortliche können importiert/exportiert werden
- **Felder der Benutzeranzahl nur im Export**: `users_mode`, `users_year` und `users_override` werden im Arbeitsbereich verwaltet
- **Status nur Export**: Aktivieren oder deaktivieren Sie eine Anwendung in ihrem Arbeitsbereich

### Fehlerbehebung

**Fehler „Datei ist nicht richtig formatiert"**: Dies weist normalerweise auf ein Kodierungsproblem hin. Stellen Sie sicher, dass Ihre CSV als **UTF-8** gespeichert ist:

- **In LibreOffice**: Wählen Sie beim Öffnen einer CSV `UTF-8` im Zeichensatz-Dropdown (nicht „Japanese (Macintosh)" oder andere Kodierungen). Beim Speichern aktivieren Sie „Filtereinstellungen bearbeiten" und wählen Sie UTF-8.
- **In Excel**: Speichern unter > CSV UTF-8 (Komma-getrennt).
- **Allgemeiner Tipp**: Wenn Sie verstümmelte Zeichen (`?¿`, `ï»¿`) am Anfang Ihrer Datei sehen, ist die Kodierung falsch.

### Beispiel-CSV

```csv
name;category;supplier_name;criticality;lifecycle;go_live_date;external_facing
Salesforce CRM;Line-of-business;Salesforce Inc;Critical;Active;2020-01-15;true
Microsoft 365;Productivity;Microsoft;high;active;2019-06-01;false
Custom ERP;lob;;Moderate;Active;2018-03-20;false
```

---

## Den Assistenten fragen

[Kad](ai-assistant.md) liest die Version, das Datum der Inbetriebnahme, das Datum des Supportendes und das Datum der Außerbetriebnahme jeder Anwendung. Es filtert, sortiert und gruppiert die Anwendungen nach diesen Daten. Seine Liste behält die außer Betrieb genommenen Anwendungen, während der Bericht [Supportende](end-of-support.md) nur die Anwendungen in Betrieb behält.

Kad liest die [verfolgte Software](#tracked-software) einer Anwendung, mit ihren Versionen und Schwachstellen. In einer Vorschau, die Sie genehmigen, wählt es diese Software, beendet die Verfolgung, vermerkt, dass die Anwendung intern entwickelt ist, oder ändert ihre Versionen und Warnungen. Die Software zu ersetzen oder nicht mehr zu verfolgen lässt sich nicht rückgängig machen, denn ihre Versionen werden entfernt. Mit Ihrer Genehmigung führt es auch eine Technologie oder ein Dienstprogramm, das dasselbe Produkt ist, mit der Anwendung zusammen. Auch das lässt sich nicht rückgängig machen.

Kad deklariert auch eine Technologie für eine Anwendung oder entfernt sie, mit ihrer Version, ihrer genauen Version und, wenn Sie es verlangen, auf den Deployment-Servern der Anwendung. Dazu brauchen Sie das Recht, Anwendungen zu lesen, und die Stufe Mitglied für die Infrastruktur. Ein Business Contributor tut dies nur für die Anwendungen, an denen er beteiligt ist. Kad verknüpft kein Betriebssystem: Erfassen Sie es auf der Seite des Servers. Jede Änderung kommt als Vorschau, die Sie genehmigen. Wenn Sie Kad bitten, sie rückgängig zu machen, stellt es genau das wieder her, was es geändert hat. Eine dabei angelegte Version bleibt bei der Technologie.

Kad liest die Unternehmen und Abteilungen einer Anwendung und ändert sie, jede Änderung als Vorschau, die Sie genehmigen. Er kann auch **Gesamter Konzern** wählen. Wird ein Unternehmen aus einer Anwendung des gesamten Konzerns entfernt, bleiben die anderen. Kad entfernt nie das letzte Unternehmen: Sagen Sie ihm, welches Unternehmen es ersetzt. Ändert das Entfernen eines Unternehmens Schnittstellen oder Bereitstellungen, listet seine Vorschau die Schnittstellen und Bereitstellungen auf, die das Unternehmen verlieren, die gelöschten und die aus Schnittstelleninstanzen entfernten Flüsse. Das Genehmigen entfernt sie wie das Fenster von [Ein Unternehmen entfernen](#removing-a-company). Eine solche Änderung kann nicht rückgängig gemacht werden: Fügen Sie das Unternehmen mit einer neuen Vorschau wieder hinzu.

Kad setzt Kategorie, Lebenszyklus und Zugriffsmethoden einer Anwendung über ihren Namen oder ihren Code. Einen nicht mehr angebotenen Wert lehnt Kad ab, außer die Anwendung hat ihn bereits, und listet die zulässigen Werte auf.

Mit der Stufe Mitglied für Anwendungen legt Kad eine Bereitstellung an, ändert sie und löscht sie, mit den Feldern des Reiters **Bereitstellungen**, ihr Name und ihre Unternehmen eingeschlossen, eine Bereitstellung pro Vorschau. Die Vorschau nennt die Bereitstellung nach ihrer Bezeichnung und zeigt jedes Feld, das sie ändert. Sie können eine Bereitstellung so nennen, wie Sie es sagen würden, zum Beispiel „die Produktion von Unternehmen A“: Kad nimmt unter den Bereitstellungen dieser Umgebung, die dem Unternehmen dienen, die mit den wenigsten Unternehmen. Sind mehrere gleichauf, listet Kad sie auf und fragt, welche gemeint ist. Kad lehnt eine Bereitstellung mit derselben Umgebung, denselben Unternehmen und demselben Namen wie eine andere ab. Das Löschen einer Bereitstellung, die Unternehmen dient, oder das Entfernen ihres letzten Unternehmens löscht sie mit ihren Serverzuordnungen und ihren Schnittstellenflüssen: Die Vorschau zählt sie, und die Änderung kann nicht rückgängig gemacht werden. Eine gemeinsame Bereitstellung, die noch von Servern oder Schnittstelleninstanzen genutzt wird, wird nicht gelöscht: Kad sagt, was zuerst zu entfernen ist. Unternehmen zu nennen erfordert das Recht, Unternehmen zu lesen. Dient eine Bereitstellung einem Unternehmen nicht mehr, von dem Schnittstelleninstanzen abhängen (auch eine gemeinsame Bereitstellung, die Unternehmen erhält), listet die Vorschau die entfernten Flüsse auf, und die Änderung kann nicht rückgängig gemacht werden. Um einen Server hinzuzufügen, nennt Kad seine Bereitstellung auf dieselbe Weise.

Fragen Sie zum Beispiel: „Füge CheeseTrack und seinen Servern PostgreSQL 16 hinzu“, „Entferne PostgreSQL 14 von CheeseTrack“, „Welche Anwendungen erreichen in den nächsten sechs Monaten ihr Supportende?“ oder „Welche Anwendungen deklarieren PostgreSQL 14?“

---

## Tipps

- **Beginnen Sie mit kritischen Apps**: Dokumentieren Sie zuerst Ihre geschäftskritischen Anwendungen, dann arbeiten Sie die Kritikalitätsstufen ab.
- **Suites zum Gruppieren verwenden**: Aktivieren Sie „Kann Unteranwendungen haben" im Reiter Betrieb, um eine Anwendung als Suite zu markieren, die verwandte Komponenten gruppiert (z. B. SAP-Module unter einer SAP-Suite).
- **Frühzeitig mit Ausgaben verknüpfen**: Verbinden Sie OPEX, CAPEX und Verträge im Reiter Beziehungen, um das vollständige Kostenbild für jede Anwendung zu sehen.
- **Bereitstellungen aktuell halten**: Der Reiter Bereitstellungen steuert die Umgebungs-Chips in der Liste. Halten Sie ihn für genaue Sichtbarkeit aktuell.
- **Halten Sie fest, wer jede Anwendung nutzt**: Wählen Sie ihre Unternehmen und Abteilungen im Eigenschaftenbereich. Die Benutzeranzahl wird dann automatisch abgeleitet und in Berichten verwendet.
- **Kategorie-Filterung nutzen**: Verwenden Sie den Kategorie-Spaltenfilter, um sich auf bestimmte Anwendungstypen zu konzentrieren (z. B. nur Line-of-business-Apps anzeigen oder Produktivitätswerkzeuge ausschließen).
- **Wissen frühzeitig anhängen**: Verknüpfen Sie Runbooks und Architekturdokumente im Reiter Übersicht, damit das Team weiß, wo es bei Vorfällen nachschlagen muss.
- **Aufgaben von beiden Seiten verknüpfen**: Fügen Sie eine Aufgabe unter Beziehungen > Aufgaben hinzu oder setzen Sie das Feld App / Dienst auf der Aufgabe selbst; beide zeigen dieselbe Verknüpfung.
