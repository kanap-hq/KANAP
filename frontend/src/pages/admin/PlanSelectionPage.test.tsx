import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlanSelectionDialog from './PlanSelectionPage';
import api from '../../api';
import enAdmin from '../../locales/en/admin.json';
import { createAppTheme } from '../../config/ThemeContext';

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

// English strings from the admin namespace, with {{name}} interpolation and _one/_other
// plurals. One stable `t` for every render, so effects that depend on it do not loop.
const translation = vi.hoisted(() => ({ t: null as unknown as (key: string, options?: Record<string, unknown>) => string }));
const lookup = (path: string) => path.split('.').reduce<unknown>(
  (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
  enAdmin,
);
translation.t = (key: string, options?: Record<string, unknown>) => {
  const path = key.replace(/^admin:/, '');
  const count = options?.count;
  const value = typeof count === 'number'
    ? lookup(`${path}_${count === 1 ? 'one' : 'other'}`) ?? lookup(path)
    : lookup(path);
  const template = typeof value === 'string' ? value : String(options?.defaultValue ?? key);
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(options?.[name] ?? ''));
};
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: translation.t,
    i18n: { language: 'en', resolvedLanguage: 'en' },
    ready: true,
  }),
}));

const localeState = vi.hoisted(() => ({ value: 'en' }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => localeState.value }));

const TRIAL = { status: 'trialing', trial_days_remaining: 10, stripe_subscription_id: null, is_subscription_healthy: true };
const authState = vi.hoisted(() => ({
  subscription: null as any,
  claims: { isBillingAdmin: true },
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => authState,
}));

const PLANS = [
  {
    plan_key: 'max',
    display_name: 'Hosted KANAP',
    invoice_eligible: true,
    payment_options: {
      monthly: { card: true, bank_transfer: false },
      annual: { card: true, bank_transfer: true },
    },
    prices: { monthly: 24900, annual: 249000 },
    terms: { version: '2026-11-11', urls: { fr: 'https://kadratis.com/fr/sales', en: 'https://kadratis.com/sales' } },
  },
];

const TERMS = 'I accept the general terms of sale';

const theme = createAppTheme('light');

function renderDialog(props: Partial<React.ComponentProps<typeof PlanSelectionDialog>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <PlanSelectionDialog open onClose={vi.fn()} {...props} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

// The footer buttons exist before the plan loads (disabled): wait for the plan first.
async function planLoaded() {
  await screen.findByText('Hosted KANAP');
}

async function switchToAnnual() {
  await planLoaded();
  fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
}

function acceptTerms() {
  fireEvent.click(screen.getByRole('checkbox', { name: TERMS }));
}

describe('PlanSelectionDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (api.get as any).mockResolvedValue({ data: PLANS });
    authState.subscription = { ...TRIAL };
    localeState.value = 'en';
  });

  it('lists the missing invoice fields and disables both pay buttons', async () => {
    const onComplete = vi.fn();
    renderDialog({ invoiceMissingFields: ['email', 'addressLine1', 'vatNumber'], onCompleteInvoiceDetails: onComplete });
    await switchToAnnual();

    expect(
      screen.getByText('Complete the invoicing information before subscribing: email, address line 1, VAT number.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pay by bank transfer' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Complete invoicing information' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('enables both pay buttons when the invoice details are complete', async () => {
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();
    acceptTerms();

    expect(screen.queryByText(/before subscribing/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Pay by bank transfer' })).toBeEnabled();
  });

  it('shows the API refusal in plain words, without the raw code', async () => {
    (api.post as any).mockRejectedValue({
      response: { data: { message: 'BILLING_PROFILE_INCOMPLETE', missing: ['company', 'country'] } },
    });
    renderDialog({ invoiceMissingFields: [] });
    await planLoaded();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));

    expect(
      await screen.findByText('Complete the invoicing information before subscribing: company, country.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('BILLING_PROFILE_INCOMPLETE')).not.toBeInTheDocument();
  });

  it('clears the error of a refused attempt when the dialog opens again', async () => {
    (api.post as any).mockRejectedValue({ response: { data: { message: 'VAT_NUMBER_INVALID' } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = (open: boolean) => (
      <ThemeProvider theme={theme}>
        <QueryClientProvider client={client}>
          <PlanSelectionDialog open={open} onClose={vi.fn()} invoiceMissingFields={[]} />
        </QueryClientProvider>
      </ThemeProvider>
    );
    const { rerender } = render(view(true));
    await planLoaded();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));
    const refusal = 'The VAT number was not accepted. Check it in the invoicing information.';
    expect(await screen.findByText(refusal)).toBeInTheDocument();

    rerender(view(false));
    rerender(view(true));
    await planLoaded();
    // The terms are accepted again on each opening.
    expect(screen.getByRole('checkbox', { name: TERMS })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeDisabled();
    acceptTerms();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeEnabled();
    expect(screen.queryByText(refusal)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('explains a refused VAT number', async () => {
    (api.post as any).mockRejectedValue({ response: { data: { message: 'VAT_NUMBER_INVALID' } } });
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by bank transfer' }));

    expect(
      await screen.findByText('The VAT number was not accepted. Check it in the invoicing information.'),
    ).toBeInTheDocument();
  });

  it('offers bank transfer only for an interval that allows it', async () => {
    renderDialog({ invoiceMissingFields: [] });
    await planLoaded();
    acceptTerms();

    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeEnabled();
    expect(screen.getByText('€249.00')).toBeInTheDocument();
    expect(screen.getByText('per month')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pay by bank transfer' })).not.toBeInTheDocument();

    await switchToAnnual();
    expect(screen.getByRole('button', { name: 'Annual' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('€2,490.00')).toBeInTheDocument();
    expect(screen.getByText('per year')).toBeInTheDocument();
    expect(screen.getByText('€207.50 per month, billed annually')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay by bank transfer' })).toBeEnabled();
  });

  it('keeps both pay buttons disabled until the general terms of sale are accepted', async () => {
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();

    expect(screen.getByRole('checkbox', { name: TERMS })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pay by bank transfer' })).toBeDisabled();

    acceptTerms();
    expect(screen.getByRole('button', { name: 'Pay by card' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Pay by bank transfer' })).toBeEnabled();
  });

  it('sends the page\'s changes before paying by card, and stays when one is refused', async () => {
    (api.post as any).mockResolvedValue({ data: {} });
    let settle: (sent: boolean) => void = () => undefined;
    const beforeLeave = vi.fn(() => new Promise<boolean>((resolve) => { settle = resolve; }));
    renderDialog({ invoiceMissingFields: [], beforeLeave });
    await planLoaded();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));
    await waitFor(() => expect(beforeLeave).toHaveBeenCalledTimes(1));
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => { settle(false); });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));
    await waitFor(() => expect(beforeLeave).toHaveBeenCalledTimes(2));
    await act(async () => { settle(true); });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/billing/checkout', expect.objectContaining({ plan_key: 'max' })));
  });

  it('sends the accepted terms version with the card and the bank transfer requests', async () => {
    (api.post as any).mockResolvedValue({ data: {} });
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();
    acceptTerms();

    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));
    expect(await screen.findByText('Checkout URL is unavailable.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by bank transfer' }));
    expect(await screen.findByText('Invoice created.')).toBeInTheDocument();

    expect(api.post).toHaveBeenCalledWith('/billing/checkout', expect.objectContaining({
      plan_key: 'max',
      interval: 'annual',
      terms_version: '2026-11-11',
    }));
    expect(api.post).toHaveBeenCalledWith('/billing/request-invoice', {
      plan_key: 'max',
      subscription_type: 'annual',
      terms_version: '2026-11-11',
    });
  });

  it('links to the terms in the reader\'s language, in a new tab', async () => {
    renderDialog();
    await planLoaded();
    const english = screen.getByRole('link', { name: 'general terms of sale' });
    expect(english).toHaveAttribute('href', 'https://kadratis.com/sales');
    expect(english).toHaveAttribute('target', '_blank');
    cleanup();

    localeState.value = 'fr';
    renderDialog();
    await planLoaded();
    expect(screen.getByRole('link', { name: 'general terms of sale' })).toHaveAttribute('href', 'https://kadratis.com/fr/sales');
  });

  it('explains a refusal for terms not accepted', async () => {
    (api.post as any).mockRejectedValue({ response: { data: { message: 'TERMS_NOT_ACCEPTED' } } });
    renderDialog({ invoiceMissingFields: [] });
    await planLoaded();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));

    expect(
      await screen.findByText('The general terms of sale could not be confirmed. Reload the page and accept them again.'),
    ).toBeInTheDocument();
  });

  it('says to pay the pending invoice when the subscription is unpaid', async () => {
    (api.post as any).mockRejectedValue({ response: { data: { message: 'SUBSCRIPTION_PAYMENT_PENDING' } } });
    authState.subscription = { status: 'past_due', stripe_subscription_id: 'sub_1', is_subscription_healthy: false };
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();
    acceptTerms();
    const refusal = 'Pay the pending invoice first, then change your plan.';

    fireEvent.click(screen.getByRole('button', { name: 'Pay by card' }));
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pay by bank transfer' }));
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(screen.queryByText('SUBSCRIPTION_PAYMENT_PENDING')).not.toBeInTheDocument();
  });

  it('says to undo the cancellation when the subscription is ending', async () => {
    (api.post as any).mockRejectedValue({ response: { data: { message: 'SUBSCRIPTION_ENDING', ends_at: '2099-10-04T00:00:00.000Z' } } });
    authState.subscription = { status: 'active', stripe_subscription_id: 'sub_1', is_subscription_healthy: true };
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();
    acceptTerms();
    const refusal = 'Your subscription ends on 4 Oct 99: undo the cancellation before changing plan.';

    fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change plan (bank transfer)' }));
    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(screen.queryByText('SUBSCRIPTION_ENDING')).not.toBeInTheDocument();
  });

  it('shows the trial end and the days left under the title', async () => {
    const year = new Date().getFullYear();
    authState.subscription = { ...TRIAL, trial_end: `${year}-10-20`, trial_days_remaining: 14 };
    renderDialog();

    expect(await screen.findByText(`Your trial ends 20 Oct ${String(year).slice(-2)} · 14 days left`)).toBeInTheDocument();
  });

  it('says when the trial has ended', async () => {
    authState.subscription = { ...TRIAL, trial_days_remaining: 0 };
    renderDialog();

    expect(await screen.findByText('Your trial has ended')).toBeInTheDocument();
  });

  it('shows no trial line and keeps the card plan change open for a running subscription', async () => {
    authState.subscription = {
      status: 'active',
      stripe_subscription_id: 'sub_1',
      is_subscription_healthy: true,
    };
    renderDialog({ invoiceMissingFields: ['email'] });
    await switchToAnnual();
    acceptTerms();

    expect(screen.queryByText(/trial/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Change plan (bank transfer)' })).toBeDisabled();
  });

  it('requires the terms for a plan change and sends their version', async () => {
    (api.post as any).mockResolvedValue({ data: {} });
    authState.subscription = { status: 'active', stripe_subscription_id: 'sub_1', is_subscription_healthy: true };
    renderDialog({ invoiceMissingFields: [] });
    await switchToAnnual();

    expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeDisabled();
    acceptTerms();
    fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));

    await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith('/billing/change-plan', {
      plan_key: 'max',
      subscription_type: 'annual',
      terms_version: '2026-11-11',
      success_url: `${window.location.origin}/admin/billing`,
      cancel_url: `${window.location.origin}/admin/billing`,
    }));
  });

  it('shows the annual saving only when Annual is selected', async () => {
    renderDialog({ invoiceMissingFields: [] });
    await planLoaded();
    expect(screen.queryByText('2 months free')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
    expect(screen.getByText('2 months free')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(screen.queryByText('2 months free')).not.toBeInTheDocument();
  });

  describe('plan change on a running subscription', () => {
    const RUNNING = { status: 'active', stripe_subscription_id: 'sub_1', is_subscription_healthy: true };
    const MONTHLY_PLAN = { ...RUNNING, plan_name: 'Hosted KANAP', subscription_type: 'monthly' as const };
    const originalLocation = window.location;
    let assigned = '';

    beforeEach(() => {
      authState.subscription = { ...RUNNING };
      assigned = '';
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: {
          ...originalLocation,
          origin: originalLocation.origin,
          set href(value: string) {
            assigned = value;
          },
          get href() {
            return assigned || originalLocation.href;
          },
        },
      });
    });

    afterEach(() => {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    });

    it('disables both actions on the current plan and interval, with a hint', async () => {
      // The billing page passes its fresher subscription; the one read at sign-in is older.
      renderDialog({ invoiceMissingFields: [], subscription: MONTHLY_PLAN });
      await planLoaded();
      acceptTerms();

      expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeDisabled();
      expect(screen.getByText('This is your current plan.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
      expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Change plan (bank transfer)' })).toBeEnabled();
      expect(screen.queryByText('This is your current plan.')).not.toBeInTheDocument();

      cleanup();
      renderDialog({ invoiceMissingFields: [], subscription: { ...MONTHLY_PLAN, subscription_type: 'annual' } });
      await switchToAnnual();
      acceptTerms();
      expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Change plan (bank transfer)' })).toBeDisabled();
      expect(screen.getByText('This is your current plan.')).toBeInTheDocument();
    });

    it('confirms a paid change with its invoice and reloads the billing data', async () => {
      (api.post as any).mockResolvedValue({
        data: {
          change: {
            status: 'paid',
            invoice: { number: 'KAN-0012', amount: 224100, currency: 'EUR', hosted_invoice_url: 'https://invoice.stripe.test/in_new' },
          },
        },
      });
      const onSuccess = vi.fn();
      const onClose = vi.fn();
      renderDialog({ invoiceMissingFields: [], subscription: MONTHLY_PLAN, onSuccess, onClose });
      await switchToAnnual();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));

      expect(await screen.findByText('Your plan is now annual. Invoice KAN-0012, €2,241.00, paid.')).toBeInTheDocument();
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
      expect(assigned).toBe('');
    });

    it('confirms a bank transfer invoice in the dialog and opens it in a new tab', async () => {
      (api.post as any).mockResolvedValue({
        data: {
          hosted_invoice_url: 'https://invoice.stripe.test/in_transfer',
          invoice: {
            number: 'KAN-0027',
            amount: 224100,
            currency: 'EUR',
            hosted_invoice_url: 'https://invoice.stripe.test/in_transfer',
            due_date: '2026-11-13T12:00:00.000Z',
          },
        },
      });
      const onSuccess = vi.fn();
      const onClose = vi.fn();
      renderDialog({ invoiceMissingFields: [], subscription: MONTHLY_PLAN, onSuccess, onClose });
      await switchToAnnual();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (bank transfer)' }));

      expect(await screen.findByText(
        'Invoice KAN-0027 created: €2,241.00, to pay by bank transfer before 13 Nov 26. The bank details are on the invoice.',
      )).toBeInTheDocument();
      const link = screen.getByRole('link', { name: 'Open invoice' });
      expect(link).toHaveAttribute('href', 'https://invoice.stripe.test/in_transfer');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
      expect(assigned).toBe('');
    });

    it('confirms a bank transfer invoice without its number in a shorter line', async () => {
      (api.post as any).mockResolvedValue({ data: { hosted_invoice_url: 'https://invoice.stripe.test/in_transfer' } });
      renderDialog({ invoiceMissingFields: [], subscription: MONTHLY_PLAN });
      await switchToAnnual();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (bank transfer)' }));

      expect(await screen.findByText('Invoice created, to pay by bank transfer. The bank details are on the invoice.')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Open invoice' })).toHaveAttribute('href', 'https://invoice.stripe.test/in_transfer');
      expect(assigned).toBe('');
    });

    it('sends the customer to the invoice when the card payment needs them', async () => {
      (api.post as any).mockResolvedValue({
        data: {
          change: {
            status: 'requires_payment',
            invoice: { number: 'KAN-0013', amount: 224100, currency: 'EUR', hosted_invoice_url: 'https://invoice.stripe.test/in_open' },
          },
        },
      });
      const onSuccess = vi.fn();
      renderDialog({ invoiceMissingFields: [], subscription: MONTHLY_PLAN, onSuccess });
      await switchToAnnual();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));

      await vi.waitFor(() => expect(assigned).toBe('https://invoice.stripe.test/in_open'));
      expect(screen.queryByText(/Your plan is now/)).not.toBeInTheDocument();
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });

    it('announces a switch to monthly at the end of the annual period', async () => {
      (api.post as any).mockResolvedValue({
        data: { change: { status: 'scheduled', effective_at: '2027-10-14T10:00:00.000Z' } },
      });
      renderDialog({ invoiceMissingFields: [], subscription: { ...MONTHLY_PLAN, subscription_type: 'annual' } });
      await planLoaded();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));

      expect(await screen.findByText('Your plan switches to monthly on 14 Oct 27.')).toBeInTheDocument();
      expect(api.post).toHaveBeenCalledWith('/billing/change-plan', {
        plan_key: 'max',
        subscription_type: 'monthly',
        terms_version: '2026-11-11',
        success_url: `${window.location.origin}/admin/billing`,
        cancel_url: `${window.location.origin}/admin/billing`,
      });
      expect(assigned).toBe('');
    });

    const ANNUAL_TRANSFER = { ...MONTHLY_PLAN, subscription_type: 'annual' as const };
    const PLANNED_SWITCH = { interval: 'monthly' as const, effective_at: '2027-10-14T10:00:00.000Z' };

    it('sends the customer to the card setup page when the switch needs a card', async () => {
      (api.post as any).mockResolvedValue({
        data: { change: { status: 'requires_card', setup_url: 'https://checkout.stripe.test/cs_setup' } },
      });
      const onSuccess = vi.fn();
      renderDialog({ invoiceMissingFields: [], subscription: ANNUAL_TRANSFER, onSuccess });
      await planLoaded();
      acceptTerms();
      fireEvent.click(screen.getByRole('button', { name: 'Change plan (card)' }));

      await vi.waitFor(() => expect(assigned).toBe('https://checkout.stripe.test/cs_setup'));
      expect(screen.queryByText(/switches to monthly/)).not.toBeInTheDocument();
    });

    it('explains a planned switch and keeps the current plan without new terms', async () => {
      (api.post as any).mockResolvedValue({ data: { ...ANNUAL_TRANSFER, scheduled_change: null } });
      const onSuccess = vi.fn();
      renderDialog({ invoiceMissingFields: [], subscription: { ...ANNUAL_TRANSFER, scheduled_change: PLANNED_SWITCH }, onSuccess });
      await planLoaded();

      expect(screen.getByText('Your plan switches to monthly on 14 Oct 27.')).toBeInTheDocument();
      // Monthly is already planned: nothing to change.
      acceptTerms();
      expect(screen.getByRole('button', { name: 'Change plan (card)' })).toBeDisabled();

      // The current annual plan keeps it: no terms to accept, no plan change.
      fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
      expect(screen.queryByRole('checkbox', { name: TERMS })).not.toBeInTheDocument();
      expect(screen.queryByText('This is your current plan.')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Keep annual' }));

      expect(await screen.findByText('Your plan stays annual.')).toBeInTheDocument();
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(api.post).toHaveBeenCalledWith('/billing/scheduled-change/cancel');
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });

    it('opens on the interval to confirm, with the card saved notice', async () => {
      renderDialog({
        invoiceMissingFields: [],
        subscription: MONTHLY_PLAN,
        initialInterval: 'annual',
        notice: 'Card saved. Confirm the switch.',
      });
      await planLoaded();
      expect(screen.getByText('Card saved. Confirm the switch.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Annual' })).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
