import type { ContactContent } from './types';

const content: ContactContent = {
  meta: {
    title: 'Contact',
    description: 'Contact Kadratis about a demo, Enterprise support, dedicated cloud or deployment. We reply within one business day.',
  },
  header: {
    eyebrow: 'Contact',
    title: 'We\'d love to hear from you.',
    lead: 'Tell us about your project, whether you need a demo, deployment advice or an Enterprise support contract.',
  },
  responsePromise: 'Reply within one business day',
  highlightsLabel: 'What we can help with',
  highlights: [
    'Product demos and onboarding guidance',
    'Connector and agent requests (tell us which system you need an agent to work)',
    'Procurement and billing coordination',
    'Self-hosting install and upgrade advice',
    'Enterprise support and dedicated cloud',
  ],
  form: {
    nameLabel: 'Full name',
    emailLabel: 'Work email',
    companyLabel: 'Company',
    messageLabel: 'How can we help?',
    messagePlaceholder: 'Tell us a bit about what you\'re looking for.',
    captchaLabel: 'Security check',
    submitLabel: 'Send message',
    submitting: 'Sending…',
    successTitle: 'Message sent.',
    successBody: 'We\'ll get back to you within one business day.',
    errorGeneric: 'Something went wrong. Please try again or email contact@kadratis.com directly.',
  },
  alternate: {
    label: 'Prefer plain email?',
    email: 'contact@kadratis.com',
  },
};

export default content;
