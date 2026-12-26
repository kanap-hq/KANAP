/** Trial funnel page content shape (shared across 5 pages). */

export interface TrialPageCopy {
  title: string;
  description: string;
  eyebrow: string;
  heading: string;
  lead: string;
}

export interface TrialFormCopy extends TrialPageCopy {
  benefits: string[];
  form: {
    firstNameLabel: string;
    lastNameLabel: string;
    orgLabel: string;
    countryLabel: string;
    /** Shown in the country list when the typed text matches no country. */
    countryNoMatch: string;
    slugLabel: string;
    slugDomain: string;
    emailLabel: string;
    submitLabel: string;
    submitting: string;
    errorGeneric: string;
    errorRequired: string;
    errorEmail: string;
    errorSlug: string;
    captchaLabel: string;
    privacyNote: string;
  };
  countryOptions: { value: string; label: string }[];
}

export interface TrialCheckEmailCopy extends TrialPageCopy {
  whatNext: string;
  steps: string[];
  noEmailTitle: string;
  noEmailBody: string;
  resendLabel: string;
  restartLabel: string;
}

export interface TrialActivateCopy extends TrialPageCopy {
  activateLabel: string;
  progressValidating: string;
  progressCreating: string;
  progressRedirecting: string;
  successPrefix: string;
  redirectNote: string;
  /** Another click already creates this workspace: what to do meanwhile. */
  inProgress: string;
}

export interface TrialErrorCopy extends TrialPageCopy {
  body: string;
  restartLabel: string;
  contactLabel: string;
}

export interface TrialContent {
  start: TrialFormCopy;
  checkEmail: TrialCheckEmailCopy;
  activate: TrialActivateCopy;
  expired: TrialErrorCopy;
  failed: TrialErrorCopy;
}
