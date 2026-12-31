import type { SecurityContent } from './types';

const content: SecurityContent = {
  meta: {
    title: 'Sicherheit und Vertrauen',
    description: 'Wo Ihre Daten liegen, wie wir die gemeinsame Kadratis Cloud überwachen und sichern und welche Möglichkeiten die dedizierte Cloud und Self-Hosting bieten.',
  },
  header: {
    eyebrow: 'Sicherheit und Vertrauen',
    title: 'Wo liegen Ihre Daten?',
    lead: 'Wir betreiben die Kadratis Cloud für Sie. Das Angebot bestimmt, wo die Produktion läuft und wo die Sicherungen liegen. Beim Self-Hosting entscheiden Sie über beides.',
  },
  hosting: {
    production: 'Produktion',
    backups: 'Sicherungen',
    shared: {
      title: 'Gemeinsame Kadratis Cloud',
      support: 'Standardsupport',
      production: 'Hetzner in Nürnberg, Deutschland. Die Arbeitsbereiche nutzen dieselbe Infrastruktur. Die Datenbank trennt ihre Daten voneinander.',
      backups: 'Jede Nacht übertragen wir eine verschlüsselte Kopie an OVHcloud in Paris, Frankreich.',
    },
    dedicated: {
      title: 'Dedizierte Kadratis Cloud',
      support: 'Enterprise-Support',
      production: 'Eine Produktionsinstanz nur für Ihr Unternehmen, standardmäßig in Frankreich. Sie ist ohne Aufpreis enthalten.',
      backups: 'Wir übertragen Ihre verschlüsselten Sicherungen wahlweise in Ihren eigenen S3-kompatiblen Speicher oder zu Hetzner in Deutschland.',
    },
    compare: 'Angebote vergleichen',
    contact: 'Beim Enterprise-Support ist Hosting auf SecNumCloud-qualifizierter Infrastruktur gegen Aufpreis möglich. Fordern Sie ein Angebot an.',
    operations: 'So schützen wir die gemeinsame Kadratis Cloud',
    practices: [
      {
        title: 'Tägliche Sicherungen',
        body: 'Wir verschlüsseln Datenbank, Anhänge und Konfiguration vor der Übertragung an OVHcloud. Jede Kopie ist 30 Tage lang vor Löschung geschützt. Hetzner bewahrt zudem die letzten sieben täglichen Serversicherungen auf.',
      },
      {
        title: 'Letzter Wiederherstellungstest am 15. November 2026',
        body: 'Bei einer Übung haben wir Kadratis aus der nächtlichen Sicherung auf einem neuen Server beim zweiten Anbieter wiederhergestellt. Wir haben die Funktion der Anwendung und die Vollständigkeit der Anhänge überprüft.',
      },
      {
        title: 'Externe Überwachung',
        body: 'Ein unabhängiger Dienst prüft alle zwei Minuten, ob die Anwendung antwortet und die Datenbank erreicht. Wir erhalten auch eine Warnung, wenn eine erwartete Sicherung ausbleibt.',
      },
      {
        title: 'Updates und Netzwerkschutz',
        body: 'Das Betriebssystem installiert Sicherheitsupdates automatisch. Wir testen neue Kadratis-Versionen vor dem Produktiveinsatz. Cloudflare schützt den Datenverkehr zur Anwendung und übernimmt die TLS-Terminierung.',
      },
    ],
  },
  overview: {
    title: 'Prinzipien',
    intro: 'Der Quellcode ist öffentlich. Sie können bei jeder Betriebsform die Zugriffskontrollen prüfen und Ihre Daten exportieren.',
    pillars: [
      {
        title: 'Transparent by default',
        body: 'Der komplette Quellcode liegt auf GitHub unter AGPL v3. Ihr Security-Team liest ihn, prüft ihn oder forkt ihn. Nichts versteckt sich hinter proprietären Binaries.',
      },
      {
        title: 'Isoliert by design',
        body: 'Row-Level Security in der Datenbank selbst erzwingt die Tenant-Isolation bei jeder Abfrage, die die Anwendung ausführt.',
      },
      {
        title: 'Immer exportierbar',
        body: 'Ihre Daten gehören Ihnen. CSV-Export auf den wichtigsten Listen, Dokumentexport nach PDF, DOCX und ODT. Keine Extraktions-Gebühr.',
      },
    ],
  },
  tenancy: {
    title: 'Tenant-Isolation',
    body:
      'Kadratis ist auf Datenbankebene multi-tenant. Jede Zeile in jeder geteilten Tabelle trägt eine `tenant_id`, und PostgreSQL Row-Level-Security-Policies erzwingen den Filter bei jedem Lese- und Schreibzugriff. Die Policy ist Teil des Datenbankschemas und gilt damit für jede Abfrage der Anwendung.',
    bullets: [
      'PostgreSQL-RLS-Policies auf jeder Tabelle mit Tenant-Daten, alle erzwungen (FORCE)',
      '`tenant_id`-Filter auf Datenbankebene erzwungen, nicht nur in der App',
      'Der aktuelle Tenant wird zu Beginn jeder Datenbanktransaktion gesetzt, und die Policies lesen ihn',
      'Die Datenbankrolle der Anwendung hat weder Superuser- noch Bypass-Rechte, sonst startet die Anwendung nicht',
      'Eine Tabelle mit Tenant-Daten ohne Isolations-Policy lässt die CI-Tests fehlschlagen',
      'Tenant-Isolationstests bei jedem CI-Lauf',
    ],
  },
  dataProtection: {
    title: 'Datenschutz',
    body:
      'Standardpraktiken, konsequent angewandt. Starkes Passwort-Hashing, verschlüsselte Secrets, gehashte Tokens und HTTPS bei jeder Cloud-Verbindung.',
    bullets: [
      'Verbindungen zur Kadratis Cloud nutzen HTTPS. Beim Self-Hosting richten Sie TLS mit eigenen Zertifikaten ein',
      'Argon2id-Passwort-Hashing (64 MiB Speicherkosten) mit Salts pro Nutzer',
      'Secrets über Environment, nicht im Code',
      'Ihre eigenen KI-Provider-Schlüssel und Integrationszugangsdaten (GLPI, Netbox) im Ruhezustand mit AES-256-GCM verschlüsselt',
      'MCP-Tokens und Refresh-Tokens der Sitzung werden gehasht gespeichert und sind widerrufbar',
      'Zugriffstoken im Browser nur im Arbeitsspeicher, Refresh-Token in einem HttpOnly-Cookie',
    ],
  },
  access: {
    title: 'Zugriffskontrolle',
    body:
      'Feinkörnige Berechtigungen pro Modul, pro Rolle. Jedes Feature-Gate und jede Entity-Abfrage respektiert dieselbe RBAC-Matrix, auch Kad und MCP.',
    bullets: [
      'Stufen Leser, Mitwirkender, Mitglied und Admin pro Modul',
      'Admin-Rolle für den Arbeitsbereich, getrennt von den Modul-Admins',
      'SSO über Microsoft Entra ID oder Ihren OpenID-Connect-Server, in Cloud und Self-Hosting',
      'Lokale Passwort-Authentifizierung mit Argon2 + optionale Passwort-Reset-Flows',
      'Anmeldeversuche werden pro IP-Adresse begrenzt: 60 Passwort-Anmeldeanfragen und 60 Microsoft-Anmeldeanfragen pro Minute. Nach 5 fehlgeschlagenen Passwortversuchen für ein Konto von einer IP-Adresse innerhalb von 15 Minuten wartet diese Adresse 15 Minuten, bevor sie dieses Konto erneut versuchen kann. Hinter einem Reverse Proxy zählen die Limits die IP-Adresse jedes Benutzers',
      'Sitzungstokens werden nur in dem einen Signaturverfahren akzeptiert, mit dem Kadratis sie ausstellt',
      'Kad und MCP erzwingen dasselbe RBAC wie das UI, keine Privilegienerweiterung',
      'API-Tokens pro Nutzer gebunden, jederzeit widerrufbar',
    ],
  },
  audit: {
    title: 'Audit-Trail',
    body:
      'Jede relevante Änderung wird protokolliert, ebenso Anmeldungen und Exporte. Administratoren sehen, wer was wann geändert hat, wer sich angemeldet hat oder daran gescheitert ist und wer Daten exportiert hat.',
    bullets: [
      'Zeitleiste pro Entity (Aufgaben, Projekte, Dokumente usw.)',
      'Anlegen, Ändern und Deaktivieren mit Nutzer, Zeitstempel sowie Werten vorher und nachher protokolliert',
      'Änderungen an Rollen und Berechtigungen mit Urheber sowie Werten vorher und nachher protokolliert',
      'Anmeldungen, fehlgeschlagene Anmeldungen, Abmeldungen, abgelehnte Sitzungsverlängerungen, Passwort-Resets und Microsoft-Anmeldungen mit IP-Adresse und Browser protokolliert. Passwörter und Tokens werden nie ins Protokoll geschrieben',
      'Vom Server erzeugte Exporte protokolliert, mit Angabe, wer was exportiert hat',
      'Anmelde- und Sitzungsereignisse 365 Tage aufbewahrt',
      'Administratoren durchsuchen und filtern das Audit-Log in der App und exportieren es als CSV in einem festen Format, das Werkzeuge zur Protokollsammlung unverändert lesen (bis zu 100.000 Einträge pro Datei)',
      'Änderungen über Kad werden im selben Trail protokolliert, mit ihrer Herkunft. Agenten führen einen eigenen Aktivitätsverlauf, mit den Quellen, die jeder Agent genutzt hat',
    ],
  },
  agentGovernance: {
    title: 'Agenten-Governance',
    body:
      'Agenten handeln unter denselben Kontrollen wie alles andere, plus Grenzen, die für autonome Arbeit gelten. Jede Agentenaktion wird protokolliert und auf das beschränkt, was Sie erlaubt haben, und Sie können einen Agenten jederzeit stoppen. Jeder Agent startet mit allen Aktionsarten unter Ihrer Freigabe. Sie entscheiden, wann eine Aktionsart automatisch läuft, und die Bilanz des Agenten (geprüfte Vorschläge, Akzeptanzquote, Aktivitätstage) steht neben dieser Entscheidung.',
    bullets: [
      'Agenten handeln nur über definierte Operationen, ohne direkten Datenbank- oder Shell-Zugriff',
      'Jeder Agent auf die Operationen beschränkt, die Sie erlauben. Wer Agenten konfigurieren oder deren Arbeit prüfen darf, folgt denselben Rollen wie der Rest der Anwendung',
      'Jede Agentenaktion im Aktivitätsverlauf des Agenten protokolliert, standardmäßig 30 Tage aufbewahrt und von 7 bis 90 Tagen einstellbar',
      'Antworten tragen die Quellen, die der Agent genutzt hat, sodass eine Entscheidung geprüft werden kann',
      'Jeden Agenten sofort pausieren, einzeln oder alle zusammen',
      'Ausgabenlimits pro Agent halten die Betriebskosten begrenzt',
      'KI-Funktionen sind standardmäßig ausgeschaltet. In der Cloud erhält das integrierte Modell keine Daten, bevor der Arbeitsbereich dessen Anbieter und Verarbeitungsort akzeptiert hat, die beide in der Anwendung genannt werden. Ein Administrator bestätigt sie, und ändert sich eines davon, wird erneut um Bestätigung gebeten. Sie können stattdessen Ihren eigenen Modellanbieter verwenden',
    ],
  },
  supplyChain: {
    title: 'Software-Lieferkette',
    body:
      'Kadratis wird aus dem öffentlichen Quellcode gebaut, und der Build wird bei jeder Änderung geprüft. Sie können nachprüfen, was ausgeliefert wird.',
    bullets: [
      'Das laufende API-Image enthält nur die kompilierte Anwendung und ihre Produktionsabhängigkeiten, ohne Quellcode und Entwicklungswerkzeuge',
      'Container laufen mit reduzierten Rechten: Die API läuft als unprivilegierter Benutzer, und Container geben die Linux-Capabilities ab, die sie nicht brauchen, und können keine neuen erlangen',
      'Der Web-Container sendet gängige Sicherheits-Header (Content Security Policy, X-Frame-Options und weitere) und gibt seine nginx-Version nicht preis',
      'Basis-Images sind auf einen festen Digest festgelegt. Updates kommen als Pull Requests, die dieselben Prüfungen durchlaufen wie jede andere Änderung',
      'Zu jeder veröffentlichten Version gehören eine Komponentenliste (CycloneDX) für Backend, Frontend und Website, die Paketliste des API-Images und eine Datei mit Hinweisen zu Drittanbieter-Software',
      'Die Lizenzen der Produktionsabhängigkeiten werden bei jedem Merge geprüft, und eine Abhängigkeit mit fehlender oder nicht akzeptierter Lizenz blockiert den Merge',
      'CI-Actions sind auf vollständige Commit-Hashes festgelegt, und das Workflow-Token ist standardmäßig schreibgeschützt',
    ],
  },
  deployment: {
    title: 'Self-Hosting',
    body: 'Sie wählen und betreiben Ihre Infrastruktur selbst. Sowohl Standardsupport als auch Enterprise-Support sind vor Ort verfügbar.',
    bullets: [
      'Der vollständige Quellcode ist öffentlich, und Sie betreiben Kadratis selbst mit Docker Compose oder Kubernetes, mit den veröffentlichten oder selbst gebauten Images',
      'Keine zwingenden ausgehenden Aufrufe für Kernfunktionen, Kadratis kann also ohne Internetzugang laufen',
      'Sie entscheiden, wo es läuft und wie es gesichert wird',
      'KI-Funktionen nutzen nur den Modellanbieter, den Ihr Administrator konfiguriert',
      'Beim Start warnt Kadratis, wenn das Signatur-Secret kurz ist oder das Passwort des ersten Administrators noch ein Beispielwert oder zu kurz ist',
      'Der Zustand der API- und Web-Container erscheint in der Ausgabe von docker ps, und Docker-Logs sind auf etwa 50 MB pro Container begrenzt',
    ],
  },
  disclosure: {
    title: 'Responsible Disclosure',
    body:
      'Wenn Sie ein Sicherheitsproblem finden, wollen wir davon erfahren. Melden Sie es privat, am besten über das private Schwachstellen-Reporting von GitHub oder per E-Mail. Geben Sie uns ein angemessenes Zeitfenster zur Behebung, und wir nennen Sie im Advisory, es sei denn, Sie bleiben lieber anonym.',
    emailLabel: 'security@kadratis.com',
    email: 'security@kadratis.com',
  },
  cta: {
    title: 'Fragen zur Sicherheit?',
    body: 'Wir teilen gerne Architektur-Details, besprechen ein Threat Model mit Ihrem Security-Team.',
    primary: 'Sprechen Sie mit uns',
    secondary: 'Selbst hosten und den Code prüfen',
  },
};

export default content;
