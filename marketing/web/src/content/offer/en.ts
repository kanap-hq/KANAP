import type { OfferContent } from './types';

const content: OfferContent = {
  meta: {
    title: 'Plans and pricing',
    description: 'Compare free self-hosting, standard support and Enterprise support. Choose shared or dedicated Kadratis Cloud with no per-user or per-company fees.',
  },
  header: {
    eyebrow: 'Plans and pricing',
    title: 'One platform, three levels of service',
    lead: 'Every feature is included, with unlimited users and companies. Run Kadratis yourself or let us manage it for you.',
  },

  levels: [
    {
      title: 'Run it yourself',
      name: 'Self-hosted',
      badge: 'Open source',
      price: '€0',
      subPrice: 'Free forever',
      groups: [
        {
          features: [
            'Full feature set, no caps',
            'Unlimited users',
            'Kad and agents included, no AI feature gate',
            'Bring your own LLM key for Kad and agents',
            'Your data stays on your infrastructure',
            'Deploy with Docker Compose in minutes',
            'Open source under AGPL v3',
            'Community support via GitHub issues',
          ],
        },
      ],
      action: { label: 'Deploy from GitHub', href: 'https://github.com/kanap-hq/kanap' },
    },
    {
      title: 'The Kadratis team supports you',
      name: 'Standard support',
      badge: 'Self-hosted or shared cloud',
      price: '€2,490',
      period: '/year excl. VAT',
      subPrice: 'The same annual price for both options.',
      groups: [
        {
          headline: 'Priority email support for production',
          lines: [
            'If an incident blocks production, the Kadratis team responds within one business day.',
            'We support each version for 90 days.',
          ],
        },
        {
          features: [
            'Online signup.',
            'Over 20% off consulting days.',
            'You can request product enhancements.',
            { label: 'Shared cloud hosting in Germany with encrypted backups in France.', href: '/security#cloud' },
            'Use your own key for unlimited Kad messages.',
            'Your subscription helps fund the open source project.',
          ],
        },
      ],
      hosting: {
        question: 'Who hosts Kadratis?',
        selfHosted: {
          title: 'You, on your servers',
          description: 'We help you install and update Kadratis.',
          subscribe: 'Subscribe to support',
        },
        cloud: {
          title: 'We do, on shared Kadratis Cloud',
          monthly: 'Also available at €249/month excl. VAT',
          description: 'We host, update and back up Kadratis for you.',
          messages: 'Includes 1,500 Kad messages per month.',
          trial: 'Try Kadratis Cloud for free',
        },
      },
    },
    {
      title: 'The Kadratis team commits to service levels',
      name: 'Enterprise support',
      badge: 'On your servers or in a dedicated cloud',
      price: '€12,490',
      period: '/year excl. VAT',
      subPrice: 'One price, personalized support',
      groups: [
        {
          headline: 'A contract tailored to your organization',
          lines: ['Service commitments'],
          deadlines: [
            { label: 'Work on blocking incidents starts within', time: '4 business hours' },
            { label: 'Workaround target', time: '1 business day' },
            { label: 'Fix target', time: '5 business days' },
          ],
        },
        {
          features: [
            'Standard installation included at no extra charge',
            'Quarterly review of our support commitments, upcoming releases and your development priorities',
            'Priority review of your enhancement requests',
            { label: 'Release notes written specifically for your installation', highlight: true },
            'Coverage for production and user acceptance testing',
            'Phone escalation and video diagnostics',
            'Update at your own pace with one year of version support',
            'Your subscription helps fund the open source project.',
          ],
        },
      ],
      hosting: {
        question: 'Who hosts Kadratis?',
        selfHosted: {
          title: 'You, on your servers',
          description: 'We guide your team through to go-live on a dedicated virtual machine and tailor our commitments to your installation.',
        },
        cloud: {
          title: 'We host it on dedicated Kadratis Cloud',
          description: 'Your own production instance is included at no extra charge, hosted in France by default.',
          href: '/security#dedicated',
          backups: 'Encrypted backups with a separate provider or on your own infrastructure.',
          messages: '10,000 Kad messages per month included.',
        },
      },
      action: { label: 'Contact us', href: '/contact' },
      note: { label: 'Hosting on SecNumCloud-qualified infrastructure costs extra. Request a quote.', href: '/contact' },
    },
  ],
  comparison: 'Standard support gives you priority access to the Kadratis team. With Enterprise support, we tailor our commitments to your organization and your update schedule.',

  openSourceBanner: {
    title: 'Truly open source, AGPL v3',
    body:
      'The full Kadratis source code is on GitHub. Read it, audit it, extend it, contribute back. AGPL v3 ensures the code stays open, for everyone. No proprietary forks, no lock-in.',
    linkLabel: 'Read the license',
    linkHref: 'https://www.gnu.org/licenses/agpl-3.0.html',
  },

  services: {
    title: 'Expertise and advice at your own pace',
    intro: 'Kadratis is built for self-service adoption. If you want to go faster, paid plans include priority support and a reduced consulting rate.',
    support: {
      title: 'Priority support',
      subtitle: 'Included with any paid plan',
      body: 'Your team works directly with ours in writing. Enterprise support adds phone escalation and video diagnostics.',
      items: [
        'Bugs, errors, outages, access issues',
        'On-prem installation troubleshooting',
        '"Is this expected behaviour?" questions',
        'Quick clarifications',
      ],
    },
    consulting: {
      title: 'Consulting',
      subtitle: 'Paid · billed by the day',
      body: 'Delivered by an experienced CIO who knows your challenges first-hand. Optional help to get more value from Kadratis: IT audits, CIO advisory, features built for you. The daily rate is €1,190 without a contract and €950 with a support or hosting contract.',
      items: [
        'Custom installation, configuration, onboarding, training',
        'IT audit',
        'CIO advisory on your IT governance model',
        'Custom features developed to your needs',
      ],
    },
  },

  pilot: {
    title: 'Guided pilot',
    subtitle: '€2,900 fixed',
    body: 'We configure Kadratis with you, import your data, train your teams and guide them through their first steps with the platform.',
    items: [
      'Installation on your servers, or hosted setup',
      'Data import',
      'Team training and onboarding',
      'Kad and agents configured',
      'Integrations set up (Entra ID, Claude or ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Contact us',
    ctaHref: '/contact',
  },

  supportInvoice: {
    title: 'Request your invoice',
    eyebrow: 'Standard support on your servers',
    body:
      'We’ll send the annual invoice to your billing email address. Once we receive payment, your team gets standard support for your installation.',
    companyLabel: 'Company name',
    contactLabel: 'Contact name',
    billingEmailLabel: 'Billing email',
    countryLabel: 'Country',
    vatLabel: 'VAT number',
    vatHelpEu: 'Required for a company in the European Union.',
    address1Label: 'Address line 1',
    address2Label: 'Address line 2 (optional)',
    cityLabel: 'City',
    postalCodeLabel: 'Postal code',
    termsAccept: 'I accept the',
    termsLink: 'general terms of sale',
    captchaLabel: 'Security check',
    submitLabel: 'Request invoice',
    submittingLabel: 'Preparing invoice request...',
    requiredHint: 'Fields marked * are required.',
    doneTitle: 'Invoice requested',
    doneSent: 'We sent invoice {number} to {email}.',
    doneSentNoNumber: 'We sent the invoice to {email}.',
    doneOpen: 'You can also open it now.',
    successLinkLabel: 'Open invoice',
    doneClose: 'Close',
    errorGeneric: 'We could not submit your invoice request. Please try again or contact contact@kadratis.com.',
    errorRequired: 'Please fill in all required fields.',
    errorVatRequired: 'Enter your VAT number. It is required for a company in the European Union.',
    errorVatInvalid: 'This VAT number does not match the format of the selected country.',
    errorTerms: 'Accept the general terms of sale to request the invoice.',
    closeLabel: 'Close form',
  },

  faqTeaser: {
    title: 'Common questions',
    body: 'Licensing, self-hosting, cloud, Kad, support and billing. All answered.',
    ctaLabel: 'Read the FAQ',
  },

  cta: {
    title: 'Ready to get started?',
    body:
      'Deploy Kadratis yourself for free, or try the hosted version if you want us to operate it.',
    primary: 'Deploy free',
    secondary: 'Try hosted cloud',
  },
};

export default content;
