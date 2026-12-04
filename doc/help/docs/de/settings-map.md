# Wo welche Einstellung liegt

Einstellungen liegen auf vier Ebenen:

- **Mein Konto**: was nur Sie betrifft, etwa Ihr Profil und Ihre Benachrichtigungen.
- **Module**: die Einstellungen eines Moduls, unter seinem eigenen Menü, etwa die Budgetspalten oder die Bewertungskriterien des Portfolios.
- **Administration**: was für die ganze Organisation gilt, etwa Benutzer, Rollen und Authentifizierung.
- **Installation**: was für die Installation selbst gilt, etwa E-Mail und geplante Aufgaben. Auf Ihren eigenen Servern legt sie die Rolle Administrator mit Zugriff auf alle Daten fest. Im Cloud-Dienst tut es der Betreiber des Dienstes.

Die Seite [Alle Einstellungen](all-settings.md) der Anwendung führt zu denselben Seiten, gefiltert nach Ihren Rechten. Die Tabellen unten nennen für jede Seite ihren Menüpfad, die Einstellungen, die sie enthält, das Recht, das zum Ändern nötig ist, und die Seite dieses Handbuchs, die sie beschreibt.

## Mein Konto

| Seite | Menü | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|---|
| **Profil** | Mein Konto | Vorname · Nachname · Position · Geschäftstelefon · Mobiltelefon · Sprache | Jede angemeldete Person | [Mein Konto > Profil](my-account.md#profil) |
| **Sicherheit** | Mein Konto | Aktuelles Passwort · Neues Passwort · Neues Passwort bestätigen · Passwort ändern | Ein Konto mit eigenem Passwort | [Mein Konto > Sicherheit](my-account.md#sicherheit) |
| **Benachrichtigungen** | Mein Konto | E-Mail-Benachrichtigungen · Aufgaben-Benachrichtigungen · Portfolio-Benachrichtigungen · Budget-Benachrichtigungen · Ablaufwarnungen | Jede angemeldete Person | [Mein Konto > Benachrichtigungen](my-account.md#benachrichtigungen) |
| **Darstellung** | Mein Konto | Hell · Dunkel · System | Jede angemeldete Person | [Mein Konto > Darstellung](my-account.md#darstellung) |
| **Verbundene Apps** | Mein Konto | Verbundene Anwendungen · API-Schlüssel · Trennen · Widerrufen | KI MCP: Leser | [Verbundene Apps](connected-apps.md) |
| **Startseite anpassen** |  | Kachel hinzufügen · Kachel ausblenden · Kacheloptionen · Abschnitt ausblenden | Jede angemeldete Person | [Mein Dashboard > Dashboard-Kacheln](my-dashboard.md#dashboard-kacheln) |

## Module

| Seite | Menü | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|---|
| **Einstellungen** | Budgetverwaltung | Einstellungen · Vorgänge | (Budgeteinstellungen und -operationen: Administrator oder Budget: Administrator oder ((Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Unternehmen: Administrator oder Abteilungen: Administrator))) und Zugriff auf alle Daten | [Budget-Einstellungen](budget-operations.md) |
| **Währungen** | Budgetverwaltung > Einstellungen | Reporting-Währung · Standardwährung · Erlaubte Währungen · Wechselkurse | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Währungen](currencies.md) |
| **Budgetspalten** | Budgetverwaltung > Einstellungen | Name · Angezeigt · Folgt Verteilung und Zeilen · Standard | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalten](budget-operations.md#budgetspalten) |
| **Standard-Zuordnungsmethode** | Budgetverwaltung > Einstellungen | Standardmethode · Geltungsbereich der Unternehmen · Unternehmen · Geschäftsjahr | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Standard-Zuordnungsmethode](budget-operations.md#standard-zuordnungsmethode) |
| **Daten einfrieren / auftauen** | Budgetverwaltung > Einstellungen | Spalte · Beide auftauen · Beide einfrieren · Eingefroren | Budgeteinstellungen und -operationen: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Daten einfrieren / auftauen](budget-operations.md#daten-einfrieren-auftauen) |
| **Budgetspalten kopieren** | Budgetverwaltung > Einstellungen | Beträge · Zuordnungen · Zielspalte · Zieljahr | Budget: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalten kopieren](budget-operations.md#budgetspalten-kopieren) |
| **Budgetspalte leeren** | Budgetverwaltung > Einstellungen | Budgetspalte · Jahr · Spalte leeren | Budget: Administrator und Zugriff auf alle Daten | [Budget-Einstellungen > Budgetspalte leeren](budget-operations.md#budgetspalte-zurucksetzen) |
| **Stammdaten einfrieren** | Budgetverwaltung > Einstellungen | Unternehmenskennzahlen · Abteilungskennzahlen · Unternehmen · Abteilungen | (Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Budgeteinstellungen und -operationen: Administrator oder Unternehmen: Administrator oder Abteilungen: Administrator) und Zugriff auf alle Daten | [Stammdaten einfrieren und Jahreskennzahlen kopieren > Stammdaten einfrieren](master-data-operations.md#stammdaten-einfrieren) |
| **Jahreskennzahlen kopieren** | Budgetverwaltung > Einstellungen | Quelljahr · Zieljahr · Unternehmenskennzahlen · Datenquellen | (Budget: Leser oder Budgeteinstellungen und -operationen: Leser) und (Budgeteinstellungen und -operationen: Administrator oder Unternehmen: Administrator oder Abteilungen: Administrator) und Zugriff auf alle Daten | [Stammdaten einfrieren und Jahreskennzahlen kopieren > Jahreskennzahlen kopieren](master-data-operations.md#jahreskennzahlen-kopieren) |
| **Vertragseinstellungen** | Budgetverwaltung > Verträge | Entscheidungszeitraum vor dem Kündigungstermin (Tage) · Einstellungen · Vertragseinstellungen | Verträge: Administrator und Zugriff auf alle Daten | [Verträge > Entscheidungszeitraum](contracts.md#entscheidungszeitraum) |
| **IT-Landschaft Einstellungen** | IT-Landschaft > Einstellungen | Einstufungen und Kontinuität · Geschäftskritikalität · Cyberkritikalität · Datenvertraulichkeit · Wiederanlaufwellen · Cloud-Anbieter · Hosting-Typen · Administrationszonen · Asset-Typen · Verbindungstypen · Domänen · Entitäten · IP-Adresstypen · Netzwerkzonen · Serverrollen · Subnetze · Technologiefamilien · Zugriffsmethoden · Anwendungskategorien · Integrationsmuster · Authentifizierungsmodi für Schnittstellen · Datenkategorien für Schnittstellen · Datenformate für Schnittstellen · Schnittstellenprotokolle · Auslösertypen für Schnittstellen · Lebenszyklus-Status · Vorfallkategorien | Einstellungen der IT-Landschaft: Administrator | [IT-Landschaft Einstellungen](it-ops-settings.md) |
| **Netbox** | IT-Landschaft > Einstellungen | Cluster · Netbox-Standort · Netbox-Rolle · Netbox-Plattform · Jetzt synchronisieren | Infrastruktur: Administrator | [Netbox-Synchronisierung](netbox.md) |
| **Bewertungskriterien** | Portfolio > Einstellungen | Obligatorische Anfragen erhalten automatisch 100 Punkte · Bewertungskriterien · Kriterium hinzufügen · Gewichtung · Invertiert | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Bewertungskriterien](portfolio-settings.md#bewertungskriterien) |
| **Kompetenzen** | Portfolio > Einstellungen | Kompetenz hinzufügen · Standardwerte hinzufügen · Kompetenzname · Kategorie | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Fähigkeiten](portfolio-settings.md#fahigkeiten) |
| **Phasenvorlagen** | Portfolio > Einstellungen | Vorlage hinzufügen · Phasen · Vorlagenname · Meilenstein | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Phasenvorlagen](portfolio-settings.md#phasenvorlagen) |
| **Klassifizierung** | Portfolio > Einstellungen | Quellen · Kategorien & Streams · Aufgabentypen | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Klassifizierung](portfolio-settings.md#klassifizierung) |
| **Teams** | Portfolio > Einstellungen | Team hinzufügen · Standardwerte hinzufügen · Mitglieder · Team erstellen | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Teams](portfolio-settings.md#teams) |
| **Vertragsarten** | Portfolio > Einstellungen | Vertragsart hinzufügen · Standardwerte hinzufügen · Mitwirkende · Vertragsart erstellen | Portfolioeinstellungen: Administrator | [Portfolio-Einstellungen > Vertragsarten](portfolio-settings.md#vertragsarten) |
| **Gemeinsamer Kontext** | KI-Agenten | Profile · Beschreibung · Name · Kontextzeilen | Von der Installation angebotene KI-Agenten und KI-Agenten: Leser und (KI-Agenten: Administrator oder KI-Einstellungen: Administrator) | [KI-Agenten: Gemeinsamer Kontext](agents-shared-context.md) |
| **Einstellungen** | KI-Agenten > Übersicht | Ziel · Zielauswahl · Fähigkeiten · Wissens- und Webquellen · Betriebseinstellungen · KI-Modell | Von der Installation angebotene KI-Agenten und KI-Agenten: Leser und (KI-Agenten: Administrator oder KI-Einstellungen: Administrator) | [KI-Agenten: Übersicht](agents-overview.md) |
| **Typen verwalten** | Wissensdatenbank | Name · Beschreibung · Reihenfolge · Nicht mehr anbieten · Standard | Wissensdatenbank: Administrator | [Wissensdatenbank > Vorlagen und Dokumenttypen](knowledge.md#vorlagen-und-dokumenttypen) |
| **Bibliothek verwalten** | Wissensdatenbank | Name der Bibliothek · Eigentümer · Eingeschränkter Zugriff | Wissensdatenbank: Leser und das Recht, die Bibliothek zu verwalten, je Bibliothek vergeben | [Wissensdatenbank > Bibliotheken](knowledge.md#bibliotheken) |

## Administration

| Seite | Menü | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|---|
| **Benutzer** | Administration | Einladen · CSV importieren · Deaktivieren · Kontotyp · Zugriff | Benutzer: Administrator | [Benutzer](users.md) |
| **Rollen** | Administration | Rollenname · Beschreibung · Neue Rolle · Duplizieren | Benutzer: Administrator | [Rollen](roles.md) |
| **Datenzugriff** | Administration | Person · Knoten · Rollen · CSV importieren | Benutzer: Administrator und Zugriff auf alle Daten | [Datenzugriff](data-access.md) |
| **Audit-Protokoll** | Administration | Benutzer · Aktion · Tabelle · Vorher · Nachher | Organisation: Leser und Zugriff auf alle Daten | [Audit-Protokoll](audit-log.md) |
| **Abrechnung** (nur Cloud) | Administration | Plan ändern · Zahlung verwalten · USt-IdNr · Rechnungsinformationen | Abrechnung: Leser und (die Rolle Administrator oder Abrechnung: Administrator) | [Abrechnung](billing.md) |
| **Authentifizierung** | Administration | Microsoft Entra ID · Verzeichnis-ID (Mandant) · Verbinden · Anmeldung testen · Jetzt synchronisieren · Tägliche Synchronisierung · Microsoft Entra-Anwendung (Installation) · Anwendungs-ID (Client-ID) (Installation) | Organisation: Administrator und Benutzer: Administrator und Zugriff auf alle Daten | [Authentifizierung](authentication.md) |
| **Branding** | Administration | Primärfarben · Primärfarbe Hellmodus · Primärfarbe Dunkelmodus · Logo hochladen · Namen des Arbeitsbereichs verwenden · Logo des Hellmodus verwenden | Organisation: Administrator | [Branding](branding.md) |
| **Beispieldaten** (nur Cloud) | Administration | Beispieldaten laden · Alles löschen und neu beginnen · Status | Die Rolle Administrator | [Beispieldaten](sample-data.md) |
| **KI-Modelle** | Administration > Künstliche Intelligenz | Modell · Standard · Eingabepreis / M Tokens · API-Schlüssel | KI-Einstellungen: Administrator | [KI-Modelle](ai-models.md) |
| **Kad** | Administration > Künstliche Intelligenz | Von Kad verwendetes Modell · Chat aktivieren · MCP aktivieren · Websuche · Aufbewahrung von Gesprächen (Tage) · Max. Lebensdauer des Schlüssels (Tage) · Schlüssel für die Websuche (Installation) · Maximale Länge einer Antwort von Kad (Token) (Installation) | KI-Einstellungen: Administrator | [Kad-Einstellungen](ai-settings.md) |
| **Nutzung & Kosten** | Administration > Künstliche Intelligenz | Token-Verbrauch · Aktive Benutzer (30T) · Kosten pro Agent · Agenten in diesem Monat | KI-Einstellungen: Administrator | [Nutzung & Kosten](ai-usage.md) |
| **Integrationen** | Administration > Integrationen | GLPI-Integration · GLPI-URL · App-Token · Benutzer-Token · Monitoring (PRTG) · Serveradresse · API-Schlüssel · Netbox-Inventar | KI-Einstellungen: Administrator oder Infrastruktur: Administrator | [Integrationen](integrations.md) |

## Installation

| Seite | Menü | Einstellungen | Recht zum Ändern | Handbuch |
|---|---|---|---|---|
| **E-Mail** | Administration > Installation | SMTP-Server · Resend · Serveradresse · Port · Implizites TLS · Benutzername · Absender · API-Schlüssel | Die Rolle Administrator und Zugriff auf alle Daten | [E-Mail](email.md) |
| **Sicherheit** | Administration > Installation | Sitzungen und Links · Inaktivität bis zur Abmeldung · Link zum Zurücksetzen des Passworts · Einladungslink · Aufbewahrung · Anmeldeereignisse | Die Rolle Administrator und Zugriff auf alle Daten | [Sicherheit](security.md) |
| **Externe Datenquellen** | Administration > Installation | Schwachstellen (NVD, CISA, EPSS, ENISA) · Veröffentlichte CVE-Liste (CVE.org) · Technologiekatalog (endoflife.date) · NVD-API-Schlüssel | Die Rolle Administrator und Zugriff auf alle Daten | [Externe Datenquellen](external-feeds.md) |
| **Geplante Aufgaben** | Administration > Installation | Zeitplan · Aktiviert · Letzte Ausführung · Jetzt ausführen | Die Rolle Administrator und Zugriff auf alle Daten | [Geplante Aufgaben](scheduled-tasks.md) |
| **Konfigurationsdatei** | Administration > Installation | In der Datei festgelegt · Am Bildschirm eingegeben · Standardwert · Variablen filtern | Die Rolle Administrator und Zugriff auf alle Daten | [Konfigurationsdatei](on-premise/configuration-file.md) |

Der Plattform-Host des Cloud-Dienstes hat eigene Seiten, die der Betreiber des Dienstes nutzt. Sie sind hier nicht aufgeführt.
