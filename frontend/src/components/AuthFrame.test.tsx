import { render, screen } from '@testing-library/react';
import { afterAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { PRODUCT_NAME } from '../config/product';

const theme = vi.hoisted(() => ({ resolvedMode: 'light' as 'light' | 'dark' }));
vi.mock('../config/ThemeContext', () => ({
  useThemeMode: () => ({ mode: 'system', resolvedMode: theme.resolvedMode, setMode: vi.fn() }),
}));
const tenant = vi.hoisted(() => ({
  value: {
    isPlatformHost: false,
    logoUrl: null as string | null,
    tenantName: 'Acme' as string | null,
    organisationName: 'Acme Industries',
    useLogoInDark: false,
    useWorkspaceName: false,
  },
}));
vi.mock('../tenant/TenantContext', () => ({
  useTenant: () => tenant.value,
}));

import AuthFrame from './AuthFrame';

describe('AuthFrame', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  it('shows the full product logo, named for screen readers, when the tenant has no logo', () => {
    render(<AuthFrame><div /></AuthFrame>);
    const logo = screen.getByRole('img', { name: PRODUCT_NAME });
    expect(logo).toHaveAttribute('src', '/brand/kadratis-logo-couleur.svg');
    // A fixed box in the logo's proportions, 32 px high as a workspace logo.
    expect(getComputedStyle(logo).height).toBe('32px');
    expect(parseFloat(getComputedStyle(logo).width)).toBeCloseTo(32 * 603 / 145, 1);
    expect(screen.queryByText('Acme Industries')).not.toBeInTheDocument();
  });

  it('shows the inverted product logo on the dark bar', () => {
    theme.resolvedMode = 'dark';
    try {
      render(<AuthFrame><div /></AuthFrame>);
      expect(screen.getByRole('img', { name: PRODUCT_NAME })).toHaveAttribute('src', '/brand/kadratis-logo-inverse.svg');
    } finally {
      theme.resolvedMode = 'light';
    }
  });

  it('shows the product logo of the mode where the workspace has no logo for it', () => {
    tenant.value = { ...tenant.value, logoUrl: '/api/public/branding/logo?v=1', useLogoInDark: false };
    theme.resolvedMode = 'dark';
    try {
      render(<AuthFrame><div /></AuthFrame>);
      expect(screen.getByRole('img', { name: PRODUCT_NAME })).toHaveAttribute('src', '/brand/kadratis-logo-inverse.svg');
      expect(screen.queryByText('Acme Industries')).not.toBeInTheDocument();
    } finally {
      theme.resolvedMode = 'light';
      tenant.value = { ...tenant.value, logoUrl: null };
    }
  });

  it('names the workspace next to the product symbol when it chose its name, with or without a logo', () => {
    for (const logoUrl of [null, '/api/public/branding/logo?v=1']) {
      tenant.value = { ...tenant.value, logoUrl, useWorkspaceName: true };
      try {
        const { unmount } = render(<AuthFrame><div /></AuthFrame>);
        expect(screen.getByText('Acme Industries')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: PRODUCT_NAME })).toHaveAttribute('src', '/brand/kadratis-symbole-couleur.svg');
        unmount();
      } finally {
        tenant.value = { ...tenant.value, logoUrl: null, useWorkspaceName: false };
      }
    }
  });

  it('shows the tenant\'s logo, named after the organisation, instead of the name', () => {
    tenant.value = { ...tenant.value, logoUrl: '/api/public/branding/logo?v=1' };
    try {
      render(<AuthFrame><div /></AuthFrame>);
      expect(screen.getByRole('img', { name: 'Acme Industries' })).toHaveAttribute('src', '/api/public/branding/logo?v=1');
      expect(screen.queryByText('Acme Industries')).not.toBeInTheDocument();
    } finally {
      tenant.value = { ...tenant.value, logoUrl: null };
    }
  });

  it('names the theme switch and its mode in the reader\'s language', async () => {
    await i18n.changeLanguage('fr');
    render(<AuthFrame><div /></AuthFrame>);
    expect(screen.getByRole('button', { name: 'Thème\u00a0: Système' })).toBeInTheDocument();
  });
});
