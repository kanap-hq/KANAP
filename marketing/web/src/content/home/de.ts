import type { HomeContent } from './types';

const content: HomeContent = {
  meta: {
    title: 'IT-Budget, IT-Landschaft und Projekte, Open Source',
    description:
      'IT-Budget, Anwendungslandschaft, Projektportfolio und Dokumentation in einem Datenbestand, mit integriertem KI-Agenten. Open Source.',
  },

  hero: {
    eyebrow: 'Open Source · von einem CIO für CIOs entwickelt',
    title: 'IT-Budget, Anwendungen und Projekte in einem einzigen Datenbestand.',
    lead: 'Eine Anwendung trägt ihr Budget, ihre Dokumentation, ihre Projekte und ihre Compliance-Daten. Fragen Sie Kad, den integrierten KI-Agenten, zu all diesen Daten. Open Source, kostenlos selbst zu hosten.',
    primaryCta: 'Mit Beispieldaten testen',
    secondaryCta: 'Kostenlos bereitstellen',
    trialNote: 'Test der gehosteten Version · Beispieldaten in einer Minute geladen · AGPL v3, vollständiger Quellcode auf GitHub.',
  },

  layers: {
    eyebrow: 'IT-Budget',
    title: 'Ihr IT-Budget, ohne Tabellenkalkulation.',
    intro:
      'OPEX und CAPEX über mehrere Jahre, in Spalten, die Sie selbst benennen: Budget, Revision, erwartetes Jahresergebnis. Sie kopieren eine Version ins Folgejahr, vergleichen sie mit der vorherigen und frieren sie nach der Freigabe ein.',
    items: [
      {
        title: 'Hochrechnung und Budget des Folgejahres',
        body: 'Festigen Sie die Hochrechnung Zeile für Zeile, kopieren Sie sie in das Budget des Folgejahres, passen Sie über Menge × Preis an und frieren Sie die genehmigte Version ein. Die Wechselkurse werden mit ihr festgeschrieben.',
      },
      {
        title: 'Leistungsverrechnung und Analyse',
        body: 'Verteilen Sie jede Zeile auf Gesellschaften, Abteilungen und Kostenstellen, verrechnen Sie mit klaren Regeln, analysieren Sie nach Analysedimension und konsolidieren Sie auf Ihrem Kontenplan.',
      },
      {
        title: 'Personal und Kosten pro FTE',
        body: 'Erfassen Sie FTE auf den betroffenen Zeilen: Kadratis leitet daraus den monatlichen Personalbestand und die Kosten pro FTE ab, als Betrag oder als Tagessatz, direkt neben den Beträgen.',
      },
    ],
    outro: 'Jede Zeile hängt an ihrer Anwendung, ihrem Vertrag oder ihrem Projekt: Vom Budget aus sehen Sie, was die IT betreibt und was es kostet.',
    guide: { label: 'Leitfaden: OPEX und CAPEX im IT-Budget', href: '/blog/opex-und-capex-im-it-budget' },
  },

  pillars: {
    eyebrow: 'Alles ist verknüpft',
    title: 'Ein Datenbestand statt Tabellenkalkulation, Wiki und Projekttool.',
    items: [
      {
        title: 'Eine Budgetzeile führt zu dem, was sie begründet.',
        body: 'Jede OPEX- oder CAPEX-Position ist mit ihren Anwendungen, Verträgen, Lieferanten und Projekten verknüpft. Sie wissen, wofür Sie zahlen, und warum.',
      },
      {
        title: 'Eine Anwendung zeigt, was sie kostet.',
        body: 'Ihr Datensatz vereint Umgebungen, Schnittstellen, Server, Verträge und Ausgaben: genug, um über eine Bereinigung auf Basis von Fakten zu entscheiden.',
      },
      {
        title: 'Ein Vertrag zeigt, wozu er verpflichtet.',
        body: 'Jahresbetrag, automatische Verlängerung, Kündigungsfrist, berechneter Kündigungstermin und verknüpfte Budgetzeilen: Verlängerungen werden vor der Frist vorbereitet, nicht danach.',
      },
    ],
  },

  modules: {
    eyebrow: 'Die gesamte IT-Governance',
    title: 'Vier Säulen, ein KI-Agent, dieselben Daten.',
    intro:
      'Jedes Modul funktioniert für sich: Beginnen Sie mit dem Budget und ergänzen Sie Landschaft, Portfolio oder Dokumentation, wenn Sie so weit sind. Alle arbeiten auf demselben Datenbestand.',
    items: [
      {
        slug: '/features/budget',
        title: 'IT-Budget',
        blurb:
          'Für den CIO und seine Partner im Finanzbereich. Mehrjahresbudget, Hochrechnung und Folgejahresbudget, Leistungsverrechnung, Konsolidierung, Personal. Zahlen, die Ihr CFO prüfen kann.',
        bullets: [
          'OPEX und CAPEX, Spalten für Budget, Revision und Hochrechnung',
          'Versionen kopieren und einfrieren',
          'Leistungsverrechnung, Analysedimensionen, Konsolidierung',
          'Monatlicher Personalbestand und Kosten pro FTE',
        ],
        ctaLabel: 'Budget entdecken',
      },
      {
        slug: '/features/it-landscape',
        title: 'IT-Landschaft',
        blurb:
          'Für Architekten, Anwendungsverantwortliche, Infrastruktur- und Sicherheitsteams. Anwendungen, Technologien und Server dokumentiert, Schwachstellen und Supportende bis zur Fachanwendung verfolgt.',
        bullets: [
          'Anwendungen, Schnittstellen und Datenflüsse',
          'Technologien, Versionen und Supportende',
          'Schwachstellen bis zur Fachanwendung',
          'Server, Import aus NetBox, interaktive Karten',
        ],
        ctaLabel: 'Landschaft entdecken',
      },
      {
        slug: '/features/portfolio',
        title: 'Projektportfolio',
        blurb:
          'Für Projektleiter und IT-Verantwortliche. Bewerten Sie Anfragen, planen Sie eine Roadmap, die die Kapazität berücksichtigt, und verfolgen Sie Projekte bis zur Lieferung.',
        bullets: [
          'Bewertung von Anfragen mit gewichteten Kriterien',
          'Kapazitätsbasierte Roadmap-Planung',
          'Engpass- und Auslastungsanalyse',
          'Projekte, Meilensteine und Aufgaben',
        ],
        ctaLabel: 'Portfolio entdecken',
      },
      {
        slug: '/features/knowledge',
        title: 'Dokumentation',
        blurb:
          'Für das ganze Team, zuerst für Support und Betrieb. Betriebshandbücher, Entscheidungen und Architekturnotizen, geprüft, versioniert und mit den beschriebenen Anwendungen und Projekten verknüpft.',
        bullets: [
          'Markdown-Editor mit Prüfablauf',
          'Bibliotheken, Ordner, Dokumenttypen',
          'Versionen und Export als PDF, DOCX, ODT',
          'Links zu Anwendungen, Projekten, Assets, Aufgaben',
        ],
        ctaLabel: 'Dokumentation entdecken',
      },
      {
        slug: '/features/ai',
        title: 'Kad, der integrierte KI-Agent',
        blurb:
          'Für jede Rolle. Stellen Sie eine Frage in natürlicher Sprache zum Budget, zur Landschaft oder zu den Projekten: Kad antwortet aus dem gesamten Datenbestand und bereitet Änderungen vor, die Sie freigeben.',
        bullets: [
          'Fragen in natürlicher Sprache über alle Module',
          'Änderungen als Vorschau, angewendet nach Freigabe',
          'Schreibgeschützter MCP-Server für Ihre KI-Clients',
          'Nutzung in der gehosteten Version inklusive, oder eigener Schlüssel',
        ],
        ctaLabel: 'Kad entdecken',
      },
      {
        slug: '/features/agents',
        title: 'Helpdesk-Agent',
        blurb:
          'Für Support-Teams. Der Agent liest jedes Ticket Ihres Service Desks (heute GLPI) im Licht Ihrer Anwendungen und Dokumentation und schlägt eine Antwort, eine interne Notiz oder eine Ticketänderung vor.',
        bullets: [
          'Arbeitet mit Ihrem echten Datenbestand',
          'Jede Aktionsart beginnt mit Freigabe',
          'Automatisch, sobald die Erfahrung es rechtfertigt',
          'Jede Aktion protokolliert, Autonomie widerrufbar',
        ],
        ctaLabel: 'Agent entdecken',
      },
    ],
  },

  crossCutting: {
    eyebrow: 'Für Unternehmen gemacht',
    title: 'Ein System, unter Ihrer Kontrolle.',
    intro:
      'Die Module teilen dieselben Daten, dieselben Berechtigungen und dasselbe Audit-Protokoll: Eine von Kad vorbereitete Änderung wird wie jede andere protokolliert.',
    items: [
      {
        title: 'Umfassende Beziehungen',
        body: 'Kosten verknüpft mit Anwendungen, Anwendungen mit Verträgen, Projekten und Servern, Dokumentation mit allem.',
      },
      {
        title: 'Berichte und Dashboards',
        body: 'Fertige Budgetberichte, Trends, Versionsvergleiche, Export als CSV und PNG.',
      },
      {
        title: 'Mehrere Gesellschaften und Währungen',
        body: 'Mehrere Gesellschaften, mehrere Währungen, beim Einfrieren festgeschriebene Kurse und Konsolidierung auf Ihrem Kontenplan.',
      },
      {
        title: 'Rollenbasierte Zugriffskontrolle',
        body: 'Feingranulare Berechtigungen pro Modul: Leser, Mitwirkender, Mitglied, Administrator.',
      },
      {
        title: 'Vollständiges Audit-Protokoll',
        body: 'Jede Änderung protokolliert, auch die über Kad, mit Vorher und Nachher. Aktionen des Agenten haben einen eigenen Verlauf.',
      },
      {
        title: 'SSO mit Entra ID oder OpenID Connect',
        body: 'Single Sign-on für Unternehmen: eine Identität für die ganze Organisation.',
      },
    ],
  },

  vision: {
    eyebrow: 'KI auf einem vollständigen Datenbestand',
    title: 'KI, die hilft, weil alles an einem Ort ist.',
    body: 'Ein KI-Assistent ist nur so gut wie die Daten, die er sieht. In Kadratis sieht er Budget, Anwendungen, Verträge, Projekte und Dokumentation zugleich und kann daher beantworten: „Warum läuft die Hochrechnung bei der Infrastruktur aus dem Ruder?“ oder „Welche Anwendungen hängen von diesem Vertrag ab?“.\nEr bereitet die Änderungen vor, Sie geben sie frei. Nichts ändert sich ohne Sie, und alles wird protokolliert.',
  },

  cta: {
    title: 'Führen Sie Ihre IT auf einem System, das Ihnen gehört.',
    body: 'Die gemeinsame Kadratis Cloud umfasst Standardsupport und verschlüsselte Sicherungen in Frankreich. Der Enterprise-Support umfasst die dedizierte Cloud, standardmäßig in Frankreich. Self-Hosting ist kostenlos.',
    primary: 'Mit Beispieldaten testen',
    secondary: 'Kostenlos bereitstellen',
  },
};

export default content;
