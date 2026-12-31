import type { OfferContent } from './types';

const content: OfferContent = {
  meta: {
    title: 'Angebot und Preise',
    description: 'Freie Software, Standardsupport und Enterprise-Support im Vergleich. Selbst hosten oder die gemeinsame oder dedizierte Kadratis Cloud nutzen. Keine Gebühren pro Nutzer oder Unternehmen.',
  },
  header: {
    eyebrow: 'Angebot und Preise',
    title: 'Eine Plattform, drei Servicestufen',
    lead: 'Sie erhalten alle Funktionen für unbegrenzt viele Nutzer und Unternehmen. Betreiben Sie Kadratis selbst oder überlassen Sie uns den Betrieb.',
  },

  levels: [
    {
      title: 'Sie arbeiten eigenständig',
      name: 'Self-Hosted',
      badge: 'Open Source',
      price: '0 €',
      subPrice: 'Für immer kostenlos',
      groups: [
        {
          features: [
            'Voller Funktionsumfang, keine Limits',
            'Unbegrenzte Nutzer',
            'Kad und Agenten enthalten, kein KI-Feature-Gate',
            'Ihr eigener LLM-Schlüssel für Kad und Agenten',
            'Ihre Daten bleiben auf Ihrer Infrastruktur',
            'Docker-Compose-Deployment in Minuten',
            'Open Source unter AGPL v3',
            'Community-Support über GitHub Issues',
          ],
        },
      ],
      action: { label: 'Von GitHub bereitstellen', href: 'https://github.com/kanap-hq/kanap' },
    },
    {
      title: 'Das Kadratis-Team unterstützt Sie',
      name: 'Standardsupport',
      badge: 'Auf Ihren Servern oder in der gemeinsamen Cloud',
      price: '2.490 €',
      period: 'netto/Jahr',
      subPrice: 'Beide Varianten haben denselben Jahrespreis.',
      groups: [
        {
          headline: 'Bevorzugter E-Mail-Support für den Produktivbetrieb',
          lines: [
            'Bei einem blockierenden Vorfall antwortet Ihnen das Kadratis-Team innerhalb eines Arbeitstags.',
            'Wir unterstützen jede Version 90 Tage lang.',
          ],
        },
        {
          features: [
            'Online-Abschluss.',
            'Über 20 % Rabatt auf Beratung.',
            'Sie können Weiterentwicklungen des Produkts anfragen.',
            { label: 'Gemeinsame Cloud mit Hosting in Deutschland und verschlüsselten Sicherungen in Frankreich.', href: '/security#cloud' },
            'Mit Ihrem eigenen Schlüssel senden Sie unbegrenzt viele Kad-Nachrichten.',
            'Ihr Abonnement unterstützt das Open-Source-Projekt.',
          ],
        },
      ],
      hosting: {
        question: 'Wer betreibt Kadratis?',
        selfHosted: {
          title: 'Sie selbst auf Ihren Servern',
          description: 'Wir helfen Ihnen bei der Installation und bei Updates.',
          subscribe: 'Support abonnieren',
        },
        cloud: {
          title: 'Wir in der gemeinsamen Kadratis Cloud',
          monthly: 'Auch für 249 € netto pro Monat erhältlich',
          description: 'Wir übernehmen Hosting, Updates und Sicherungen für Sie.',
          messages: '1.500 Kad-Nachrichten pro Monat inklusive.',
          trial: 'Kadratis Cloud kostenlos testen',
        },
      },
    },
    {
      title: 'Das Kadratis-Team gibt Ihnen verbindliche Zusagen',
      name: 'Enterprise-Support',
      badge: 'Auf Ihren Servern oder in einer dedizierten Cloud',
      price: '12.490 €',
      period: 'netto/Jahr',
      subPrice: 'Ein Preis, persönliche Betreuung',
      groups: [
        {
          headline: 'Ein Vertrag für die Anforderungen Ihres Unternehmens',
          lines: ['Servicezusagen'],
          deadlines: [
            { label: 'Verbindlicher Bearbeitungsbeginn bei blockierenden Vorfällen', time: '4 Geschäftsstunden' },
            { label: 'Ziel für eine Übergangslösung', time: '1 Arbeitstag' },
            { label: 'Ziel für die Fehlerbehebung', time: '5 Arbeitstage' },
          ],
        },
        {
          features: [
            'Standardinstallation ohne Aufpreis enthalten',
            'Quartalsgespräch zu unseren Supportzusagen, kommenden Versionen und Ihren Prioritäten für die Weiterentwicklung',
            'Vorrangige Prüfung Ihrer Entwicklungswünsche',
            { label: 'Update-Hinweise speziell für Ihre Installation', highlight: true },
            'Support für Produktion und Abnahmeumgebung',
            'Telefonische Eskalation und Diagnose per Video',
            'Updates in Ihrem Tempo, ein Jahr Support pro Version',
            'Ihr Abonnement unterstützt das Open-Source-Projekt.',
          ],
        },
      ],
      hosting: {
        question: 'Wer betreibt Kadratis?',
        selfHosted: {
          title: 'Sie selbst auf Ihren Servern',
          description: 'Wir begleiten Ihr Team bis zur Inbetriebnahme auf einer dedizierten virtuellen Maschine und stimmen unsere Zusagen auf Ihre Installation ab.',
        },
        cloud: {
          title: 'Wir in der dedizierten Kadratis Cloud',
          description: 'Sie erhalten ohne Aufpreis eine eigene Produktionsinstanz, standardmäßig in Frankreich.',
          href: '/security#dedicated',
          backups: 'Verschlüsselte Sicherungen bei einem anderen Anbieter oder auf Ihrer eigenen Infrastruktur.',
          messages: '10.000 Kad-Nachrichten pro Monat inklusive.',
        },
      },
      action: { label: 'Kontakt aufnehmen', href: '/contact' },
      note: { label: 'Hosting auf SecNumCloud-qualifizierter Infrastruktur ist gegen Aufpreis möglich. Fordern Sie ein Angebot an.', href: '/contact' },
    },
  ],
  comparison: 'Schon mit dem Standardsupport erreichen Sie das Kadratis-Team vorrangig. Beim Enterprise-Support stimmen wir unsere Zusagen auf Ihr Unternehmen und Ihren Update-Rhythmus ab.',

  openSourceBanner: {
    title: 'Wirklich Open Source, AGPL v3',
    body:
      'Der komplette Quellcode von Kadratis liegt auf GitHub. Lesen, prüfen, erweitern, beitragen. Die AGPL v3 sorgt dafür, dass der Code offen bleibt, für alle. Keine proprietären Forks, kein Lock-in.',
    linkLabel: 'Lizenz lesen',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  services: {
    title: 'Expertise und Beratung in Ihrem Tempo',
    intro: 'Kadratis ist für selbstständige Einführung gebaut. Wenn Sie schneller vorankommen möchten, enthalten bezahlte Angebote prioritären Support und einen reduzierten Beratungstarif.',
    support: {
      title: 'Prioritärer Support',
      subtitle: 'In jedem kostenpflichtigen Plan enthalten',
      body: 'Sie erreichen unser Team direkt per E-Mail. Mit dem Enterprise-Support können Sie Vorfälle telefonisch eskalieren und per Video untersuchen lassen.',
      items: [
        'Bugs, Fehler, Ausfälle, Zugriffsprobleme',
        'Hilfe bei On-Premise-Installation',
        'Fragen zu erwartetem Verhalten',
        'Schnelle Klarstellungen',
      ],
    },
    consulting: {
      title: 'Beratung',
      subtitle: 'Kostenpflichtig · Abrechnung pro Tag',
      body: 'Durchgeführt von einem erfahrenen CIO, der Ihre Herausforderungen aus eigener Praxis kennt. Optionale Hilfe, um mehr Wert aus Kadratis zu ziehen: IT-Audits, CIO advisory, Funktionen nach Maß. Der Tagessatz beträgt 1.190 € ohne Vertrag und 950 € mit Support- oder Hosting-Vertrag.',
      items: [
        'Individuelle Installation, Konfiguration, Onboarding, Schulung',
        'IT-Audit',
        'CIO advisory zu Ihrem IT-Governance-Modell',
        'Entwicklung spezifischer Funktionen für Ihren Bedarf',
      ],
    },
  },

  pilot: {
    title: 'Begleiteter Pilot',
    subtitle: '2.900 € Festpreis',
    body: 'Wir konfigurieren Kadratis gemeinsam mit Ihnen, importieren Ihre Daten, schulen Ihre Teams und begleiten sie bei den ersten Schritten.',
    items: [
      'Installation auf Ihren Servern oder Einrichtung in Kadratis Cloud',
      'Datenimport',
      'Schulung und Onboarding Ihres Teams',
      'Konfiguration von Kad und Agenten',
      'Einrichtung der Integrationen (Entra ID, Claude oder ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Kontaktieren Sie uns',
    ctaHref: '/contact',
  },

  supportInvoice: {
    title: 'Rechnung anfordern',
    eyebrow: 'Standardsupport auf Ihren Servern',
    body:
      'Wir senden die Jahresrechnung an die angegebene Rechnungsadresse per E-Mail. Nach Zahlungseingang erhält Ihr Team Standardsupport für Ihre Installation.',
    companyLabel: 'Firmenname',
    contactLabel: 'Kontaktperson',
    billingEmailLabel: 'Rechnungs-E-Mail',
    countryLabel: 'Land',
    vatLabel: 'USt-IdNr.',
    vatHelpEu: 'Pflichtangabe für Unternehmen in der Europäischen Union.',
    address1Label: 'Adresszeile 1',
    address2Label: 'Adresszeile 2 (optional)',
    cityLabel: 'Stadt',
    postalCodeLabel: 'Postleitzahl',
    termsAccept: 'Ich akzeptiere die',
    termsLink: 'Allgemeinen Geschäftsbedingungen',
    captchaLabel: 'Sicherheitsprüfung',
    submitLabel: 'Rechnung anfordern',
    submittingLabel: 'Rechnungsanfrage wird vorbereitet...',
    requiredHint: 'Mit * markierte Felder sind Pflichtfelder.',
    doneTitle: 'Rechnung angefordert',
    doneSent: 'Wir haben die Rechnung {number} an {email} gesendet.',
    doneSentNoNumber: 'Wir haben die Rechnung an {email} gesendet.',
    doneOpen: 'Sie können sie auch jetzt öffnen.',
    successLinkLabel: 'Rechnung öffnen',
    doneClose: 'Schließen',
    errorGeneric: 'Die Rechnungsanfrage konnte nicht gesendet werden. Bitte erneut versuchen oder contact@kadratis.com kontaktieren.',
    errorRequired: 'Bitte füllen Sie alle Pflichtfelder aus.',
    errorVatRequired: 'Geben Sie Ihre USt-IdNr. ein. Sie ist für Unternehmen in der Europäischen Union erforderlich.',
    errorVatInvalid: 'Diese USt-IdNr. entspricht nicht dem Format des gewählten Landes.',
    errorTerms: 'Akzeptieren Sie die Allgemeinen Geschäftsbedingungen, um die Rechnung anzufordern.',
    closeLabel: 'Formular schließen',
  },

  faqTeaser: {
    title: 'Häufige Fragen',
    body: 'Lizenz, Self-Hosting, Cloud, Kad, Support und Abrechnung. Hier sind alle Antworten.',
    ctaLabel: 'FAQ lesen',
  },

  cta: {
    title: 'Bereit loszulegen?',
    body:
      'Stellen Sie Kadratis kostenlos selbst bereit oder testen Sie die gehostete Version, wenn wir den Betrieb übernehmen sollen.',
    primary: 'Kostenlos bereitstellen',
    secondary: 'Kadratis Cloud testen',
  },
};

export default content;
