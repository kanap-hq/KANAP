/** /offer page content shape. */

interface OfferLink {
  label: string;
  href: string;
}

interface OfferGroup {
  title?: string;
  features: (string | { label: string; href?: string; highlight?: boolean })[];
  action?: OfferLink;
}

export interface StandardSupport {
  priority: string;
  response: string;
  versions: string;
  question: string;
  selfHosted: { title: string; description: string; subscribe: string };
  cloud: { title: string; monthly: string; description: string; messages: string; trial: string };
  more: { title: string; items: (string | OfferLink)[] };
}

interface PlanHeader {
  title: string;
  name: string;
  badge: string;
  target?: string;
  price: string;
  period?: string;
  subPrice: string;
}

export type OfferPlan = PlanHeader & (
  | { standard: StandardSupport; groups?: never; note?: never }
  | { groups: OfferGroup[]; note?: OfferLink; standard?: never }
);

export interface ServiceCard {
  title: string;
  subtitle: string;
  body: string;
  items: string[];
}

/** The fixed-price "Guided pilot" card, third block of the services section. */
export interface PilotCard extends ServiceCard {
  ctaLabel: string;
  ctaHref: string;
  note: string;
}

export interface OfferContent {
  meta: {
    title: string;
    description: string;
  };
  header: {
    eyebrow: string;
    title: string;
    lead: string;
  };
  levels: OfferPlan[];
  comparison: string;
  openSourceBanner: {
    title: string;
    body: string;
    linkLabel: string;
    linkHref: string;
  };
  services: {
    title: string;
    intro: string;
    support: ServiceCard;
    consulting: ServiceCard;
  };
  pilot: PilotCard;
  supportInvoice: {
    title: string;
    eyebrow: string;
    body: string;
    companyLabel: string;
    contactLabel: string;
    billingEmailLabel: string;
    countryLabel: string;
    vatLabel: string;
    /** Shown under the VAT field when the country is in the European Union. */
    vatHelpEu: string;
    address1Label: string;
    address2Label: string;
    cityLabel: string;
    postalCodeLabel: string;
    /** Checkbox text before the link to the general terms of sale. */
    termsAccept: string;
    termsLink: string;
    captchaLabel: string;
    submitLabel: string;
    submittingLabel: string;
    /** Above the form: what the asterisk after a label means. */
    requiredHint: string;
    /** The confirmation that replaces the form once the invoice is created. */
    doneTitle: string;
    /** `{number}` and `{email}` are replaced. */
    doneSent: string;
    /** When Stripe returned no invoice number; `{email}` is replaced. */
    doneSentNoNumber: string;
    /** After the sentence when the invoice can be opened. */
    doneOpen: string;
    successLinkLabel: string;
    doneClose: string;
    errorGeneric: string;
    errorRequired: string;
    errorVatRequired: string;
    errorVatInvalid: string;
    errorTerms: string;
    closeLabel: string;
  };
  faqTeaser: {
    title: string;
    body: string;
    ctaLabel: string;
  };
  cta: {
    title: string;
    body: string;
    primary: string;
    secondary: string;
  };
}
