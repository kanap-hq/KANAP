import { productLogoUrl } from '../config/product';

type HeaderLogoSource = {
  isPlatformHost?: boolean;
  logoUrl: string | null;
  darkLogoUrl?: string | null;
  useLogoInDark: boolean;
  /** The workspace chose its name in place of any logo. */
  useWorkspaceName?: boolean;
};

/**
 * The logo the header shows, or null for the text fallback. Dark mode takes the dark logo,
 * else the light one when the tenant allows it. Light mode never shows the dark logo: it is
 * drawn for a dark background.
 */
export function headerLogoUrl(source: HeaderLogoSource, mode: 'light' | 'dark'): string | null {
  if (mode !== 'dark') return source.logoUrl;
  if (source.darkLogoUrl) return source.darkLogoUrl;
  return source.useLogoInDark ? source.logoUrl : null;
}

/**
 * What the header and the sign-in page show: the workspace's own logo for the mode, as above, else
 * the product's full logo of that mode; null for the workspace name, only when the workspace chose
 * it in place of any logo. The platform console keeps its name.
 */
export function headerLogo(source: HeaderLogoSource, mode: 'light' | 'dark'): { url: string; product: boolean } | null {
  if (source.isPlatformHost || source.useWorkspaceName) return null;
  const url = headerLogoUrl(source, mode);
  return url ? { url, product: false } : { url: productLogoUrl(mode), product: true };
}
