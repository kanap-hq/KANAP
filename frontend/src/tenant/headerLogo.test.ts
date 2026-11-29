import { describe, expect, it } from 'vitest';
import { headerLogo, headerLogoUrl } from './headerLogo';

describe('headerLogoUrl', () => {
  const both = { logoUrl: '/light', darkLogoUrl: '/dark', useLogoInDark: false };

  it('shows the light logo in light mode, never the dark one', () => {
    expect(headerLogoUrl(both, 'light')).toBe('/light');
    expect(headerLogoUrl({ logoUrl: null, darkLogoUrl: '/dark', useLogoInDark: true }, 'light')).toBeNull();
  });

  it('shows the dark logo in dark mode whatever the switch says', () => {
    expect(headerLogoUrl(both, 'dark')).toBe('/dark');
  });

  it('falls back to the light logo in dark mode only when allowed', () => {
    expect(headerLogoUrl({ logoUrl: '/light', darkLogoUrl: null, useLogoInDark: true }, 'dark')).toBe('/light');
    expect(headerLogoUrl({ logoUrl: '/light', darkLogoUrl: null, useLogoInDark: false }, 'dark')).toBeNull();
    expect(headerLogoUrl({ logoUrl: '/light', useLogoInDark: true }, 'dark')).toBe('/light');
  });
});

describe('headerLogo', () => {
  const none = { logoUrl: null, darkLogoUrl: null, useLogoInDark: true };

  it('shows the full product logo of each mode when the workspace has none of its own', () => {
    expect(headerLogo(none, 'light')).toEqual({ url: '/brand/kadratis-logo-couleur.svg', product: true });
    expect(headerLogo(none, 'dark')).toEqual({ url: '/brand/kadratis-logo-inverse.svg', product: true });
  });

  it('shows the workspace\'s own logo for the mode, else the product logo of that mode', () => {
    expect(headerLogo({ logoUrl: '/light', darkLogoUrl: '/dark', useLogoInDark: false }, 'dark')).toEqual({ url: '/dark', product: false });
    expect(headerLogo({ logoUrl: '/light', darkLogoUrl: null, useLogoInDark: true }, 'dark')).toEqual({ url: '/light', product: false });
    expect(headerLogo({ logoUrl: '/light', darkLogoUrl: null, useLogoInDark: false }, 'light')).toEqual({ url: '/light', product: false });
    // A light logo kept out of dark mode: the product logo there, never the name.
    expect(headerLogo({ logoUrl: '/light', darkLogoUrl: null, useLogoInDark: false }, 'dark')).toEqual({ url: '/brand/kadratis-logo-inverse.svg', product: true });
    // A dark logo only: the product logo in light mode.
    expect(headerLogo({ logoUrl: null, darkLogoUrl: '/dark', useLogoInDark: true }, 'light')).toEqual({ url: '/brand/kadratis-logo-couleur.svg', product: true });
    expect(headerLogo({ logoUrl: null, darkLogoUrl: '/dark', useLogoInDark: true }, 'dark')).toEqual({ url: '/dark', product: false });
  });

  it('shows the name in place of any logo when the workspace chose it', () => {
    expect(headerLogo({ ...none, useWorkspaceName: true }, 'light')).toBeNull();
    expect(headerLogo({ logoUrl: '/light', darkLogoUrl: '/dark', useLogoInDark: true, useWorkspaceName: true }, 'dark')).toBeNull();
  });

  it('leaves the platform console as it is', () => {
    expect(headerLogo({ ...none, isPlatformHost: true }, 'light')).toBeNull();
  });
});
