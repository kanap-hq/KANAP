import type { ContactContent } from './types';

const content: ContactContent = {
  meta: {
    title: 'Kontakt',
    description: 'Kontaktieren Sie Kadratis für eine Demo, zum Enterprise-Support, zur dedizierten Cloud oder zur Bereitstellung. Wir antworten innerhalb eines Arbeitstags.',
  },
  header: {
    eyebrow: 'Kontakt',
    title: 'Wir freuen uns, von Ihnen zu hören.',
    lead: 'Erzählen Sie uns von Ihrem Vorhaben. Wir beraten Sie zur Bereitstellung und zum Enterprise-Support oder zeigen Ihnen Kadratis in einer Demo.',
  },
  responsePromise: 'Antwort innerhalb eines Werktags',
  highlightsLabel: 'Wobei wir helfen können',
  highlights: [
    'Produkt-Demos und Onboarding-Unterstützung',
    'Konnektor- und Agentenanfragen (sagen Sie uns, an welchem System ein Agent arbeiten soll)',
    'Einkaufs- und Abrechnungskoordination',
    'Beratung zu Self-Hosting-Installation und Upgrades',
    'Enterprise-Support und dedizierte Cloud',
  ],
  form: {
    nameLabel: 'Vollständiger Name',
    emailLabel: 'Geschäftliche E-Mail',
    companyLabel: 'Unternehmen',
    messageLabel: 'Wie können wir helfen?',
    messagePlaceholder: 'Erzählen Sie kurz, was Sie suchen.',
    captchaLabel: 'Sicherheitsprüfung',
    submitLabel: 'Nachricht senden',
    submitting: 'Wird gesendet…',
    successTitle: 'Nachricht gesendet.',
    successBody: 'Wir melden uns innerhalb eines Werktags.',
    errorGeneric: 'Etwas ist schiefgelaufen. Bitte erneut versuchen oder direkt an contact@kadratis.com schreiben.',
  },
  alternate: {
    label: 'Lieber direkt per E-Mail?',
    email: 'contact@kadratis.com',
  },
};

export default content;
