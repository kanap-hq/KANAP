# Wo welche Einstellung liegt

Einstellungen liegen auf vier Ebenen:

- **Mein Konto**: was nur Sie betrifft, etwa Ihr Profil und Ihre Benachrichtigungen.
- **Module**: die Einstellungen eines Moduls, unter seinem eigenen Menü, etwa die Budgetspalten oder die Bewertungskriterien des Portfolios.
- **Administration**: was für die ganze Organisation gilt, etwa Benutzer, Rollen und Authentifizierung.
- **Installation**: was für die Installation selbst gilt, etwa E-Mail und geplante Aufgaben. Auf Ihren eigenen Servern legt sie die Rolle Administrator mit Zugriff auf alle Daten fest. Im Cloud-Dienst tut es der Betreiber des Dienstes.

Die Seite [Alle Einstellungen](all-settings.md) der Anwendung führt zu denselben Seiten, gefiltert nach Ihren Rechten. Die Tabellen unten nennen für jede Seite ihren Menüpfad, die Einstellungen, die sie enthält, das Recht, das zum Ändern nötig ist, und die Seite dieses Handbuchs, die sie beschreibt.

## Mein Konto

| Seite | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|
| Mein Konto > **Profil** | Vorname · Nachname · Position · Geschäftstelefon · Mobiltelefon · Sprache | Jede angemeldete Person | [Mein Konto > Profil](my-account.md#profil) |
| Mein Konto > **Sicherheit** | Aktuelles Passwort · Neues Passwort · Neues Passwort bestätigen · Passwort ändern | Ein Konto mit eigenem Passwort | [Mein Konto > Sicherheit](my-account.md#sicherheit) |
| Mein Konto > **Benachrichtigungen** | E-Mail-Benachrichtigungen · Aufgaben-Benachrichtigungen · Portfolio-Benachrichtigungen · Budget-Benachrichtigungen · Ablaufwarnungen | Jede angemeldete Person | [Mein Konto > Benachrichtigungen](my-account.md#benachrichtigungen) |
| Mein Konto > **Darstellung** | Hell · Dunkel · System | Jede angemeldete Person | [Mein Konto > Darstellung](my-account.md#darstellung) |
| Mein Konto > **Verbundene Apps** | Verbundene Anwendungen · API-Schlüssel · Trennen · Widerrufen | KI MCP: Leser | [Verbundene Apps](connected-apps.md) |
| Mein Konto > **Startseite anpassen** | Kachel hinzufügen · Kachel ausblenden · Kacheloptionen · Abschnitt ausblenden | Jede angemeldete Person | [Mein Dashboard > Dashboard-Kacheln](my-dashboard.md#dashboard-kacheln) |

## Module

| Seite | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|
| Budget > **Einstellungen** | Einstellungen · Vorgänge | (Budgeteinstellungen und -operationen: Administrator oder Budget: Administrator oder ((Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Unternehmen: Administrator oder Abteilungen: Administrator))) und Zugriff auf alle Daten | [Budget-Einstellungen](budget-operations.md) |
| Budget > Einstellungen > **Währungen** | Reporting-Währung · Standardwährung · Erlaubte Währungen · Wechselkurse | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Währungen](currencies.md) |
| Budget > Einstellungen > **Budgetspalten** | Name · Angezeigt · Folgt Verteilung und Zeilen · Standard | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalten](budget-operations.md#budgetspalten) |
| Budget > Einstellungen > **Standard-Zuordnungsmethode** | Standardmethode · Geltungsbereich der Unternehmen · Unternehmen · Geschäftsjahr | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Standard-Zuordnungsmethode](budget-operations.md#standard-zuordnungsmethode) |
| Budget > Einstellungen > **Daten einfrieren / auftauen** | Spalte · Beide auftauen · Beide einfrieren · Eingefroren | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Daten einfrieren / auftauen](budget-operations.md#daten-einfrieren-auftauen) |
| Budget > Einstellungen > **Budgetspalten kopieren** | Beträge · Zuordnungen · Zielspalte · Zieljahr | Budget: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalten kopieren](budget-operations.md#budgetspalten-kopieren) |
| Budget > Einstellungen > **Budgetspalte leeren** | Budgetspalte · Jahr · Spalte leeren | Budget: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalte leeren](budget-operations.md#budgetspalte-zurucksetzen) |
| Budget > Einstellungen > **Stammdaten einfrieren** | Unternehmenskennzahlen · Abteilungskennzahlen · Unternehmen · Abteilungen | (Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Budgeteinstellungen und -operationen: Administrator oder Unternehmen: Administrator oder Abteilungen: Administrator) und Zugriff auf alle Daten | [Stammdaten einfrieren und Jahreskennzahlen kopieren > Stammdaten einfrieren](master-data-operations.md#stammdaten-einfrieren) |
| Budget > Einstellungen > **Jahreskennzahlen kopieren** | Quelljahr · Zieljahr · Unternehmenskennzahlen · Datenquellen | (Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Budgeteinstellungen und -operationen: Administrator oder Unternehmen: Administrator oder Abteilungen: Administrator) und Zugriff auf alle Daten | [Stammdaten einfrieren und Jahreskennzahlen kopieren > Jahreskennzahlen kopieren](master-data-operations.md#jahreskennzahlen-kopieren) |
| Budget > Verträge > **Vertragseinstellungen** | Entscheidungszeitraum vor dem Kündigungstermin (Tage) · Einstellungen · Vertragseinstellungen | Verträge: Administrator und Zugriff auf alle Daten | [Verträge > Entscheidungszeitraum](contracts.md#entscheidungszeitraum) |
| IT-Landschaft > Einstellungen > **IT-Landschaft Einstellungen** | Einstufungen und Kontinuität · Geschäftskritikalität · Cyberkritikalität · Datenvertraulichkeit · Wiederanlaufwellen · Cloud-Anbieter · Hosting-Typen · Administrationszonen · Asset-Typen · Verbindungstypen · Domänen · Entitäten · IP-Adresstypen · Netzwerkzonen · Serverrollen · Subnetze · Technologiefamilien · Zugriffsmethoden · Anwendungskategorien · Integrationsmuster · Authentifizierungsmodi für Schnittstellen · Schnittstellentypen · Datenkategorien für Schnittstellen · Datenformate für Schnittstellen · Schnittstellenprotokolle · Auslösertypen für Schnittstellen · Lebenszyklus-Status · Vorfallkategorien | Einstellungen der IT-Landschaft: Administrator | [IT-Landschaft Einstellungen](it-ops-settings.md) |
| IT-Landschaft > Einstellungen > **Schwachstellen** | Betriebssysteme · Im Inventar gelesene Dienstprogramme erfassen · Dienstprogramme in die Schwachstellenwarnungen aufnehmen · E-Mail-Benachrichtigungen · Schweregrad · Zu bestätigende Schwachstellen · Benachrichtigen, wenn niemand verantwortlich ist · Kad prüft jeden Import | Einstellungen der IT-Landschaft: Administrator | [IT-Landschaft Einstellungen](it-ops-settings.md) |
| IT-Landschaft > Einstellungen > **Netbox** | Cluster · Netbox-Standort · Netbox-Rolle · Netbox-Plattform · Jetzt synchronisieren | Infrastruktur: Administrator | [Netbox-Synchronisierung](netbox.md) |
| IT-Landschaft > Einstellungen > **GLPI** | Ort in GLPI · Standort · Orte in GLPI | Infrastruktur: Administrator | [Inventarimport](inventory-import.md) |
| Portfolio > Einstellungen > **Bewertungskriterien** | Obligatorische Anfragen erhalten automatisch 100 Punkte · Bewertungskriterien · Kriterium hinzufügen · Gewichtung · Invertiert | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Bewertungskriterien](portfolio-settings.md#bewertungskriterien) |
| Portfolio > Einstellungen > **Kompetenzen** | Kompetenz hinzufügen · Standardwerte hinzufügen · Kompetenzname · Kategorie | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Fähigkeiten](portfolio-settings.md#fahigkeiten) |
| Portfolio > Einstellungen > **Phasenvorlagen** | Vorlage hinzufügen · Phasen · Vorlagenname · Meilenstein | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Phasenvorlagen](portfolio-settings.md#phasenvorlagen) |
| Portfolio > Einstellungen > **Klassifizierung** | Quellen · Kategorien & Streams · Aufgabentypen | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Klassifizierung](portfolio-settings.md#klassifizierung) |
| Portfolio > Einstellungen > **Teams** | Team hinzufügen · Standardwerte hinzufügen · Mitglieder · Team erstellen | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Teams](portfolio-settings.md#teams) |
| Portfolio > Einstellungen > **Vertragsarten** | Vertragsart hinzufügen · Standardwerte hinzufügen · Mitwirkende · Vertragsart erstellen · Tageskosten | Portfolioeinstellungen: Administrator oder (Portfolioeinstellungen: Leser und Portfolio-Kosten: Administrator) | [Portfolio-Einstellungen > Vertragsarten](portfolio-settings.md#vertragsarten) |
| KI-Agenten > **Gemeinsamer Kontext** | Profile · Beschreibung · Name · Kontextzeilen | Von der Installation angebotene KI-Agenten und KI-Agenten: Leser und (KI-Agenten: Administrator oder KI-Einstellungen: Administrator) | [KI-Agenten: Gemeinsamer Kontext](agents-shared-context.md) |
| KI-Agenten > Übersicht > **Einstellungen der KI-Agenten** | Ziel · Zielauswahl · Fähigkeiten · Wissens- und Webquellen · Betriebseinstellungen · KI-Modell | Von der Installation angebotene KI-Agenten und KI-Agenten: Leser und (KI-Agenten: Administrator oder KI-Einstellungen: Administrator) | [KI-Agenten: Übersicht](agents-overview.md) |
| Wissen > **Typen verwalten** | Name · Beschreibung · Reihenfolge · Nicht mehr anbieten · Standard | Wissen: Administrator | [Wissen > Vorlagen und Dokumenttypen](knowledge.md#vorlagen-und-dokumenttypen) |
| Wissen > **Bibliothek verwalten** | Name der Bibliothek · Eigentümer · Zugriffsmodus | Wissen: Leser und das Recht, die Bibliothek zu verwalten, je Bibliothek vergeben | [Wissen > Bibliotheken](knowledge.md#bibliotheken) |

## Administration

| Seite | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|
| Administration > **Benutzer** | Einladen · CSV importieren · Deaktivieren · Kontotyp · Zugriff | Benutzer: Administrator | [Benutzer](users.md) |
| Administration > **Rollen** | Rollenname · Beschreibung · Neue Rolle · Duplizieren | Benutzer: Administrator | [Rollen](roles.md) |
| Administration > **Datenzugriff** | Person · Knoten · Rollen · CSV importieren | Benutzer: Administrator und Zugriff auf alle Daten | [Datenzugriff](data-access.md) |
| Administration > **Audit-Protokoll** | Benutzer · Aktion · Tabelle · Vorher · Nachher | Organisation: Leser und Zugriff auf alle Daten | [Audit-Protokoll](audit-log.md) |
| Administration > **Abrechnung** (nur Cloud) | Plan ändern · Zahlung verwalten · USt-IdNr · Rechnungsinformationen | Abrechnung: Leser und (die Rolle Administrator oder Abrechnung: Administrator) | [Abrechnung](billing.md) |
| Administration > **Authentifizierung** | Microsoft Entra ID · Verbinden · Jetzt synchronisieren · Tägliche Synchronisierung · Microsoft Entra-Anwendung (Installation) · Anwendungs-ID (Client-ID) (Installation) · OpenID Connect · Anmeldung testen | Organisation: Administrator und Benutzer: Administrator und Zugriff auf alle Daten | [Authentifizierung](authentication.md) |
| Administration > **Branding** | Primärfarben · Primärfarbe Hellmodus · Primärfarbe Dunkelmodus · Logo hochladen · Logo für den Hellmodus · Logo für den Dunkelmodus · Namen des Arbeitsbereichs verwenden · Logo des Hellmodus verwenden | Organisation: Administrator | [Branding](branding.md) |
| Administration > **Beispieldaten** (nur Cloud) | Beispieldaten laden · Alles löschen und neu beginnen · Status | Die Rolle Administrator | [Beispieldaten](sample-data.md) |
| Administration > Künstliche Intelligenz > **KI-Modelle** | Modell · Standard · Eingabepreis / M Tokens · API-Schlüssel | KI-Einstellungen: Administrator | [KI-Modelle](ai-models.md) |
| Administration > Künstliche Intelligenz > **Kad** | Von Kad verwendetes Modell · Chat aktivieren · MCP aktivieren · Websuche · Aufbewahrung von Gesprächen (Tage) · Max. Lebensdauer des Schlüssels (Tage) · Schlüssel für die Websuche (Installation) · Maximale Länge einer Antwort von Kad (Token) (Installation) | KI-Einstellungen: Administrator | [Kad-Einstellungen](ai-settings.md) |
| Administration > Künstliche Intelligenz > **Nutzung & Kosten** | Token-Verbrauch · Aktive Benutzer (30T) · Kosten pro Agent · Agenten in diesem Monat | KI-Einstellungen: Administrator | [Nutzung & Kosten](ai-usage.md) |
| Administration > Integrationen > **Integrationen** | GLPI-Integration · GLPI-URL · App-Token · Benutzer-Token · Monitoring (PRTG) · Serveradresse · API-Schlüssel · Netbox-Inventar | KI-Einstellungen: Administrator oder Infrastruktur: Administrator | [Integrationen](integrations.md) |

## Installation

| Seite | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|
| Administration > Installation > **E-Mail** | SMTP-Server · Resend · Serveradresse · Port · Implizites TLS · Benutzername · Absender · API-Schlüssel | Die Rolle Administrator und Zugriff auf alle Daten | [E-Mail](email.md) |
| Administration > Installation > **Sicherheit** | Sitzungen und Links · Inaktivität bis zur Abmeldung · Link zum Zurücksetzen des Passworts · Einladungslink · Aufbewahrung · Anmeldeereignisse | Die Rolle Administrator und Zugriff auf alle Daten | [Sicherheit](security.md) |
| Administration > Installation > **Externe Datenquellen** | Schwachstellen (NVD, CISA, EPSS, ENISA) · Veröffentlichte CVE-Liste (CVE.org) · Von Herstellern angekündigte Korrekturen, von Kadratis (CC BY-SA 4.0) · Linux-Pakete · Technologiekatalog (endoflife.date) · NVD-API-Schlüssel | Die Rolle Administrator und Zugriff auf alle Daten | [Externe Datenquellen](external-feeds.md) |
| Administration > Installation > **Geplante Aufgaben** | Zeitplan · Aktiviert · Letzte Ausführung · Jetzt ausführen | Die Rolle Administrator und Zugriff auf alle Daten | [Geplante Aufgaben](scheduled-tasks.md) |
| Administration > Installation > **Konfigurationsdatei** | In der Datei festgelegt · Am Bildschirm eingegeben · Standardwert · Variablen filtern | Die Rolle Administrator und Zugriff auf alle Daten | [Konfigurationsdatei](on-premise/configuration-file.md) |

Der Plattform-Host des Cloud-Dienstes hat eigene Seiten, die der Betreiber des Dienstes nutzt. Sie sind hier nicht aufgeführt.
