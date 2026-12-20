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
      plans: [
        {
          name: 'Self-Hosted',
          badge: 'Open Source',
          target: 'Unbegrenzte Nutzer · unbegrenzte Arbeitsbereiche',
          price: '0 €',
          period: '',
          subPrice: 'Für immer kostenlos',
          features: [
            'Voller Funktionsumfang, keine Limits',
            'Kad und Agenten enthalten, kein KI-Feature-Gate',
            'Ihr eigener LLM-Schlüssel für Kad und Agenten',
            'Ihre Daten bleiben auf Ihrer Infrastruktur',
            'Docker-Compose-Deployment in Minuten',
            'Open Source unter AGPL v3',
            'Community-Support über GitHub Issues',
          ],
          ctaLabel: 'Von GitHub bereitstellen',
          ctaHref: 'https://github.com/kanap-hq/kanap',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Unser Team antwortet',
      plans: [
        {
          name: 'Self-Hosted Support',
          badge: 'Standardsupport',
          target: 'Unbegrenzte Nutzer · unbegrenzte Arbeitsbereiche',
          price: '2.490 €',
          period: '/Jahr',
          subPrice: 'Jährliche Abrechnung',
          features: [
            'Alles aus Self-Hosted',
            { label: 'Online-Abschluss zu den allgemeinen Geschäftsbedingungen von Kadratis', href: '/sales' },
            'Bevorzugter E-Mail-Support für den Produktivbetrieb',
            'Bei einem blockierenden Vorfall antworten wir innerhalb eines Arbeitstags',
            'Hilfe bei Installation und Updates',
            '90 Tage Support pro Version',
            'Über 20 % Rabatt auf Beratung',
            'Unterstützt das Open-Source-Projekt',
          ],
          ctaLabel: 'Abonnieren',
          ctaHref: '#support-invoice',
          ctaVariant: 'primary',
        },
        {
          name: 'Kadratis Cloud',
          badge: 'Gemeinsame Cloud · Standardsupport',
          target: 'Unbegrenzte Nutzer',
          price: '249 €',
          period: '/Mon',
          subPrice: 'oder 2.490 €/Jahr (2 Monate gratis)',
          features: [
            'Alles aus Self-Hosted',
            'Wir hosten, aktualisieren und sichern Kadratis für Sie',
            { label: 'Hosting in Deutschland und verschlüsselte Sicherungen in Frankreich', href: '/security#cloud' },
            '1.500 Kad-Nachrichten/Mon enthalten oder eigener Schlüssel ohne Limit',
            'Standardsupport mit bevorzugter Bearbeitung per E-Mail',
            'Über 20 % Rabatt auf Beratung',
            'Unterstützt das Open-Source-Projekt',
          ],
          ctaLabel: 'Testversion starten',
          ctaHref: '/trial/start',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Wir geben verbindliche Zusagen',
      plans: [
        {
          name: 'Enterprise-Support',
          badge: 'Vor Ort oder in der dedizierten Cloud mit Servicezusagen',
          highlight: 'Individuelle Update-Hinweise für Ihre Installation',
          price: '12.490 €',
          period: 'netto/Jahr',
          subPrice: 'Ein Preis für unbegrenzt viele Nutzer und Unternehmen',
          featured: true,
          features: [
            'Alle Leistungen des Standardsupports',
            'Ein auf Ihr Unternehmen zugeschnittener Vertrag mit Servicezusagen für Ihre Installation',
            'Support für Produktion und Abnahmeumgebung',
            'Bei einem blockierenden Vorfall beginnen wir innerhalb von 4 Geschäftsstunden mit der Bearbeitung. Unsere Ziele sind eine Übergangslösung innerhalb eines Arbeitstags und eine Korrektur binnen 5 Arbeitstagen',
            'Bei dringenden Fällen telefonische Eskalation und Diagnose per Video',
            'Updates in Ihrem Tempo, ein Jahr Support pro Version',
            'Quartalsgespräch zu eingehaltenen Fristen, kommenden Versionen und Ihren Prioritäten für die Weiterentwicklung',
            { label: 'Dedizierte Kadratis Cloud ohne Aufpreis. Eine Produktionsinstanz in Standardgröße nur für Ihr Unternehmen, standardmäßig in Frankreich', href: '/security#dedicated' },
            { label: 'Für Hosting auf einem SecNumCloud-qualifizierten Infrastrukturdienst kontaktieren Sie uns', href: '/contact' },
          ],
          ctaLabel: 'Kontakt aufnehmen',
          ctaHref: '/contact',
          ctaVariant: 'primary',
        },
      ],
    },
  ],
  comparison: 'Für den Standardsupport gelten unsere Bedingungen. Den Enterprise-Support richten wir nach Ihren Vorgaben aus.',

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
      body: 'Sie erreichen unser Team direkt per E-Mail. Mit Enterprise-Support können Sie dringende Fälle telefonisch eskalieren und per Video untersuchen lassen.',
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
      body: 'Durchgeführt von einem erfahrenen CIO, der Ihre Herausforderungen aus eigener Praxis kennt. Optionale Hilfe, um mehr Wert aus Kadratis zu ziehen: geplante Calls, tiefergehende Arbeit, Advisory, Funktionen nach Maß. Tarif: 1.150 € pro Tag, 900 € für Kunden mit Support- oder Hosting-Vertrag.',
      items: [
        'Einrichtung, Konfiguration, Onboarding, Schulung',
        'Workflow-Design und Best Practices',
        'CIO-Advisory zu Ihrem IT-Governance-Modell',
        'Entwicklung spezifischer Funktionen für Ihren Bedarf',
        'Vereinbarte Beratungsgespräche',
      ],
    },
  },

  pilot: {
    title: 'Begleiteter Pilot',
    subtitle: '2.900 € Festpreis',
    body: 'Ein Engagement, das Ihr Team auf Kadratis startet: Wir richten die Plattform mit Ihnen ein, importieren Ihre Daten, schulen Ihr Team, und am Ende arbeitet Ihr erster Agent.',
    items: [
      'Installation auf Ihren Servern oder Einrichtung in Kadratis Cloud',
      'Wir helfen beim Import Ihrer ersten Schlüsseldaten',
      'Schulung und Onboarding Ihres Teams',
      'Konfiguration von Kad und Agenten',
      'Einrichtung der Integrationen (Entra ID, Claude oder ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Kontaktieren Sie uns',
    ctaHref: '/contact',
    note: 'Den Rahmen stecken wir vorab gemeinsam in einem 30-minütigen Gespräch ab.',
  },

  supportInvoice: {
    title: 'Rechnung anfordern',
    eyebrow: 'Self-Hosted Support',
    body:
      'Wir erstellen Ihre jährliche Self-Hosted-Support-Rechnung und senden sie an Ihre Rechnungs-E-Mail. Nach Zahlung erhalten Sie Zugriff auf professionelle Supportleistungen.',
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
