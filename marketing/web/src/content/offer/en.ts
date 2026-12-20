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
      plans: [
        {
          name: 'Self-hosted',
          badge: 'Open source',
          target: 'Unlimited users · unlimited workspaces',
          price: '€0',
          period: '',
          subPrice: 'Free forever',
          features: [
            'Full feature set, no caps',
            'Kad and agents included, no AI feature gate',
            'Bring your own LLM key for Kad and agents',
            'Your data stays on your infrastructure',
            'Deploy with Docker Compose in minutes',
            'Open source under AGPL v3',
            'Community support via GitHub issues',
          ],
          ctaLabel: 'Deploy from GitHub',
          ctaHref: 'https://github.com/kanap-hq/kanap',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Get answers from our team',
      plans: [
        {
          name: 'Self-hosted support',
          badge: 'Standard support',
          target: 'Unlimited users · unlimited workspaces',
          price: '€2,490',
          period: '/yr',
          subPrice: 'Annual billing',
          features: [
            'Everything in Self-hosted',
            { label: 'Subscribe online under the Kadratis terms of sale', href: '/sales' },
            'Priority email support for production',
            'Our team responds to blocking incidents within one business day',
            'Help with installation and updates',
            'Versions supported for 90 days',
            'Over 20% off consulting days',
            'Helps fund the open source project',
          ],
          ctaLabel: 'Subscribe',
          ctaHref: '#support-invoice',
          ctaVariant: 'primary',
        },
        {
          name: 'Kadratis Cloud',
          badge: 'Shared cloud · standard support',
          target: 'Unlimited users',
          price: '€249',
          period: '/mo',
          subPrice: 'or €2,490/yr (2 months free)',
          features: [
            'Everything in Self-hosted',
            'We host, update, and back up Kadratis for you',
            { label: 'Hosting in Germany and encrypted backups in France', href: '/security#cloud' },
            '1,500 Kad messages/mo included, or bring your own key, unlimited',
            'Standard support with priority email',
            'Over 20% off consulting days',
            'Helps fund the open source project',
          ],
          ctaLabel: 'Start free trial',
          ctaHref: '/trial/start',
          ctaVariant: 'primary',
        },
      ],
    },
    {
      title: 'Get service commitments',
      plans: [
        {
          name: 'Enterprise support',
          badge: 'On-premises or dedicated cloud with service commitments',
          highlight: 'Release notes written for your installation',
          price: '€12,490',
          period: '/year excl. VAT',
          subPrice: 'One price, unlimited users and companies',
          featured: true,
          features: [
            'Everything in standard support',
            'A contract tailored to your organization, with service commitments specific to your installation',
            'Coverage for production and user acceptance testing',
            'We start work on blocking incidents within 4 business hours. We aim to provide a workaround within 1 business day and a fix within 5 business days',
            'Phone escalation and video diagnostics for urgent issues',
            'Update at your own pace with one year of version support',
            'Quarterly review of response times, upcoming releases and the improvements you want to prioritize',
            { label: 'Dedicated Kadratis Cloud at no extra charge. A standard-sized production instance for your organization alone, hosted in France by default', href: '/security#dedicated' },
            { label: 'Contact us for hosting on a SecNumCloud-qualified infrastructure service', href: '/contact' },
          ],
          ctaLabel: 'Contact us',
          ctaHref: '/contact',
          ctaVariant: 'primary',
        },
      ],
    },
  ],
  comparison: 'Standard support comes with our terms. Enterprise support fits yours.',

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
      body: 'Your team works directly with ours in writing. Enterprise support adds phone escalation and video diagnostics for urgent issues.',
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
      body: 'Delivered by an experienced CIO who knows your challenges first-hand. Optional help to get more value from Kadratis: scheduled calls, deeper work, advisory, features built for you. Rate: €1,150 a day, €900 for customers with a support or hosting plan.',
      items: [
        'Setup, configuration, onboarding, training',
        'Workflow design and best practices',
        'CIO advisory on your IT governance model',
        'Custom features developed to your needs',
        'Scheduled consulting calls',
      ],
    },
  },

  pilot: {
    title: 'Guided pilot',
    subtitle: '€2,900 fixed',
    body: 'One engagement that launches your team on Kadratis: we set it up with you, bring your data in, train your people, and leave your first agent at work.',
    items: [
      'Installation on your servers, or hosted setup',
      'We help you import your first key data',
      'Team training and onboarding',
      'Kad and agents configured',
      'Integrations set up (Entra ID, Claude or ChatGPT, NetBox…)',
    ],
    ctaLabel: 'Contact us',
    ctaHref: '/contact',
    note: 'We scope it together on a 30-minute call first.',
  },

  supportInvoice: {
    title: 'Request your invoice',
    eyebrow: 'Self-hosted support',
    body:
      'We will create your annual Self-Hosted Support invoice and send it to your billing email. Upon payment, you get access to professional support services.',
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
