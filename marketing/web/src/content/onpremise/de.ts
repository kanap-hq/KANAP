import type { OnPremContent } from './types';

const content: OnPremContent = {
  meta: {
    title: 'Kadratis selbst hosten, die bevorzugte Option',
    description:
      'Betreiben Sie Kadratis auf Ihrer eigenen Infrastruktur, unter AGPL v3. Komplette Plattform inklusive KI-Agenten, unbegrenzte Nutzer, und Sie entscheiden, wohin Ihre Daten gehen. Deployment in Minuten mit Docker Compose.',
  },

  header: {
    eyebrow: 'Self-Hosting · bevorzugte Option',
    title: 'Betreiben Sie Kadratis selbst.\nJede Schicht unter Kontrolle.',
    lead: 'Open Source unter AGPL v3. Auf Ihre Infrastruktur deployen, Ihre Daten behalten, im eigenen Takt aktualisieren. Die komplette Plattform, unbegrenzte Nutzer, alle Funktionen, zu Ihren Bedingungen.',
    primaryCta: 'Von GitHub bereitstellen',
    primaryHref: 'https://github.com/kanap-hq/kanap',
    secondaryCta: 'Installationsdoku lesen',
    secondaryHref: 'https://doc.kadratis.com/on-premise/',
  },

  why: {
    eyebrow: 'Warum selbst hosten',
    title: 'Kontrolle, Compliance und keine Haken.',
    intro:
      'Self-Hosting ist keine abgespeckte Variante. Es ist die komplette Plattform mit vollem Funktionsumfang, kostenlos. Das sind die Gründe, aus denen Teams sich zuerst dafür entscheiden.',
    pillars: [
      {
        title: 'Ihre Daten bleiben zu Hause',
        body: 'Budgets, Lieferantenverträge, IT-Landschaft, alles. Auf Ihren Servern, in Ihrem Netz. Kein Dritt-Datenverarbeiter, dem Sie Ihre Governance-Daten anvertrauen müssen, außer den Diensten, die Sie anbinden, etwa einem KI-Modellanbieter oder einem E-Mail-Relay. Auch die Agenten-Laufzeit und ihre Aktionen laufen dort, was zählt, wenn ein Prüfer fragt.',
      },
      {
        title: 'Compliance-ready',
        body: 'Row-Level Security isoliert Tenants. Argon2-Passworthashing. Ein Audit-Log der Änderungen, Anmeldungen und Exporte, mit einem CSV-Export, den Ihre Log-Werkzeuge unverändert lesen. HTTPS mit Zertifikaten, die Sie kontrollieren. Ihre VPC, Ihre Backups, Ihr SOC.',
      },
      {
        title: 'Air-Gap-freundlich',
        body: 'Docker-Compose-Deployment läuft in eingeschränkten Netzen. Sie laden die veröffentlichten Images herunter oder bauen sie aus dem öffentlichen Quellcode. Nach der Installation machen sie keine zwingenden ausgehenden Aufrufe für Kernfunktionen.',
      },
      {
        title: 'Ihr Takt',
        body: 'Kadratis veröffentlicht etwa einmal im Monat eine Version. Versionshinweise lesen, das Update testen und im Change-Fenster einspielen. Bei Bedarf eine bestimmte Version pinnen. Keine erzwungenen Updates, keine Überraschungs-Downtime.',
      },
    ],
  },

  license: {
    title: 'AGPL v3: Offenheit ohne Kompromisse',
    body:
      'Kadratis steht unter der GNU Affero General Public License v3. Alle klassischen Open-Source-Freiheiten: nutzen, lesen, ändern, verteilen. Die Copyleft-Klausel sorgt dafür, dass jeder, der eine modifizierte Version als Service betreibt, seine Änderungen teilt, so bleibt das Projekt wirklich offen.',
    bullets: [
      'Kommerzielle, interne oder externe Nutzung, keine Lizenzgebühren, keine Platzbegrenzung',
      'Lesen und prüfen des kompletten Quellcodes, nichts versteckt',
      'Anpassen und erweitern, der Code gehört Ihnen',
      'Beitragen, Ihre Verbesserungen kommen der Community zugute',
    ],
    linkLabel: 'AGPL v3 Lizenz lesen',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  deploy: {
    eyebrow: 'In Minuten installiert',
    title: 'Ein Prompt.\nUnter zwanzig Minuten.',
    intro:
      "Ein KI-Coding-Agent liest unsere Dokumentation, installiert alle Abhängigkeiten und konfiguriert den gesamten Stack (Docker, PostgreSQL, RustFS, nginx und TLS-Zertifikat) auf einem frischen Ubuntu-Server. Sie fügen einen Prompt ein, bestätigen die Schritte und melden sich an.",
    steps: [
      {
        title: 'Frischen Server vorbereiten',
        body: 'Ein frisch bereitgestellter Server mit Ubuntu 26.04 LTS (24.04 funktioniert ebenfalls), mindestens 4 GB RAM, sudo-Zugriff und ausgehendem Internetzugang während der Installation. Sie brauchen außerdem den Namen, unter dem Ihre Nutzer Kadratis öffnen, und das passende Zertifikat: Let’s Encrypt für einen öffentlichen Namen oder ein Zertifikat Ihrer internen Zertifizierungsstelle. Installieren Sie Ihren KI-Coding-Agenten auf dem Server (Claude Code, Codex oder ähnliches).',
      },
      {
        title: 'Temporär passwortloses sudo aktivieren',
        body: 'Damit der Agent bei jedem Schritt nicht nach Ihrem Passwort fragt. Am Ende wird das wieder entfernt.',
        code: 'echo "$USER ALL=(ALL) NOPASSWD:ALL" | sudo tee /etc/sudoers.d/90-install-nopasswd',
      },
      {
        title: 'Den Install-Prompt einfügen',
        body: 'Öffnen Sie Ihren Agenten und fügen Sie die Prompt-Vorlage aus der Doku ein. Tragen Sie die Adresse von Kadratis, Ihre Admin-E-Mail, die Art des Zertifikats und optional Ihren E-Mail-Transport (Resend oder SMTP) ein. Der Agent folgt dem Installationsbeispiel des Handbuchs: Er installiert Docker, PostgreSQL und den Speicher RustFS, klont Kadratis nach /opt/kanap auf den Branch stable (immer die neueste veröffentlichte Version), generiert die Geheimnisse, lädt die Images herunter und startet die Container. Danach richtet er nginx und TLS ein und prüft das Ergebnis. Der Agent bittet um Bestätigung, bevor er Befehle ausführt.',
      },
      {
        title: 'Anmelden und absichern',
        body: 'Melden Sie sich unter Ihrem Hostnamen mit den generierten Admin-Daten an, ändern Sie das Passwort und entfernen Sie den temporären passwortlosen sudo-Eintrag. Fertig. Das vollständige Installationsprotokoll wird unter ~/kanap-install.md gespeichert.',
      },
    ],
    docsCtaLabel: 'Anleitung zur KI-unterstützten Installation',
    docsHref: 'https://doc.kadratis.com/on-premise/installation-ai/',
    manualOption: {
      label: 'Lieber die volle Kontrolle?',
      title: 'Manuelle Installation: Ihr Stack, Ihre Regeln.',
      body: 'Bringen Sie Ihr eigenes PostgreSQL, Ihren S3-kompatiblen Speicher und Ihren Reverse-Proxy mit. Betreiben Sie es auf jedem Docker-fähigen Linux oder mit unserem Helm-Chart auf Ihrem Kubernetes-Cluster. Setzen Sie Kadratis in die Architektur, die Sie bereits betreiben, mit der Konfiguration, die zu Ihrer Umgebung passt. Gleiche Plattform, gleicher Code, jede Entscheidung in Ihrer Hand.',
      ctaLabel: 'Anleitung zur manuellen Installation',
      ctaHref: 'https://doc.kadratis.com/on-premise/installation/',
    },
  },

  requirements: {
    title: 'Was Sie brauchen',
    intro: 'Bescheidene Anforderungen für eine Plattform, die die gesamte IT steuert.',
    items: [
      { label: 'OS', value: 'Beliebiges Linux mit Docker (Ubuntu 24.04+, Debian 12+, RHEL 9+ empfohlen)' },
      { label: 'CPU', value: '2 vCPU minimum · 4+ empfohlen für 50+ Nutzer' },
      { label: 'RAM', value: '4 GB Minimum · 8 GB empfohlen, wenn PostgreSQL auf demselben Server läuft' },
      { label: 'Speicher', value: 'Mindestens 10 GB für die Plattform + Datenzuwachs, plus S3-kompatibler Objektspeicher' },
      { label: 'Datenbank', value: 'PostgreSQL 16+ mit citext, pgcrypto, uuid-ossp, pg_trgm und unaccent (von Ihnen bereitgestellt)' },
      { label: 'Netzwerk', value: 'HTTPS-Terminator Ihrer Wahl, nginx, Traefik, Cloud-LB' },
      { label: 'Ausgehend (optional)', value: 'Wechselkurs-APIs (World Bank, exchangerate-api.com) · LLM-Provider für Kad und Agenten · Microsoft Entra für SSO · Resend oder Ihr SMTP-Relay für E-Mail · Websuche-Anbieter · Quellen für Schwachstellen und Supportenden, falls aktiviert' },
    ],
  },

  operations: {
    title: 'Kadratis betreiben',
    intro: 'Gebaut, um wie jeder andere interne Dienst zu laufen.',
    items: [
      {
        title: 'Updates nach Plan',
        body: 'Der Branch stable zeigt immer auf die neueste veröffentlichte Version. Für ein Update die neuen Changelog-Einträge lesen (zuerst die mit "Action required"), ein Backup erstellen, dann stable pullen und die neuen Images herunterladen. Eine bestimmte Version über ihren Tag pinnen und mit dem Backup vor dem Update auf den vorherigen Tag zurückgehen. Migrations laufen beim Boot, idempotent.',
      },
      {
        title: 'Backups mit Ihren eigenen Werkzeugen',
        body: 'Standard-PostgreSQL und Dateispeicher. Sichern Sie beides mit der Pipeline, die Sie bereits betreiben.',
      },
      {
        title: 'Observability, die Sie schon haben',
        body: 'Container schreiben Logs auf stdout (auf etwa 50 MB je Container begrenzt) und zeigen ihren Zustand in docker ps. Die API bietet einen Health-Endpoint. Richten Sie Ihren bestehenden Stack darauf aus (Prometheus, Loki, Datadog, was Sie schon haben).',
      },
      {
        title: 'Branding inklusive',
        body: 'Logo hochladen, Primärfarbe setzen. Die Admin-Branding-Seite funktioniert in Self-Hosting wie in Cloud.',
      },
      {
        title: 'SSO über Entra ID oder OpenID Connect',
        body: 'Enterprise-SSO ist Teil der Plattform. Verbinden Sie Microsoft Entra ID oder Ihren eigenen OpenID-Connect-Server, zum Beispiel Keycloak.',
      },
      {
        title: 'Kad und Agenten nach Ihren Regeln',
        body: 'Ihr eigener LLM-Schlüssel für Kad und Ihre Agenten, OpenAI, Anthropic, Ollama oder ein beliebiger OpenAI-kompatibler Endpoint. Die Agenten-Laufzeit und ihre Aktionen laufen in Ihrer eigenen Installation. Als Inhalt verlässt sie nur, was Sie an den von Ihnen gewählten Anbieter senden, dazu kurze Websuche-Anfragen, wenn Sie die Websuche einschalten.',
      },
    ],
  },

  support: {
    title: 'Welcher Support passt zu Ihrer Installation?',
    body: 'Self-Hosting ist kostenlos. Sie können Support buchen und Ihre eigene Infrastruktur behalten.',
    bullets: [
      'Standardsupport für 2.490 € netto pro Jahr. Bevorzugter E-Mail-Support für den Produktivbetrieb, Antwort bei blockierenden Vorfällen innerhalb eines Arbeitstags und 90 Tage Support pro Version.',
      'Enterprise-Support für 12.490 € netto pro Jahr, Standardinstallation inklusive. Wir betreuen Produktion und Abnahmeumgebung, beginnen bei blockierenden Vorfällen innerhalb von 4 Geschäftsstunden mit der Bearbeitung, unterstützen Versionen ein Jahr und verfassen individuelle Update-Hinweise für Ihre Installation.',
    ],
    ctaLabel: 'Supportangebote vergleichen',
    ctaHref: '/offer',
  },

  cta: {
    title: 'Bereit für Self-Hosting?',
    body: 'Repo klonen, den Branch stable auschecken und den Stack in unter zwanzig Minuten starten. Kein Konto nötig, kein Countdown, nur Open Source.',
    primary: 'Von GitHub bereitstellen',
    secondary: 'Sprechen Sie mit uns',
  },
};

export default content;
