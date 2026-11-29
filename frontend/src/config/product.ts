/**
 * The names the application shows. Not configurable: one value per version, the same in the cloud
 * and on-premise. The backend holds the same constants (`backend/src/config/product.ts`).
 */

/** The product: what a workspace runs on. Shown when the workspace has no organisation name. */
export const PRODUCT_NAME = 'Kadratis';

/** The integrated AI agent: the chat, its menu and its settings. Written `{{agent}}` in the texts. */
export const AGENT_NAME = 'Kad';

/**
 * The product's symbol (`public/brand`) for a background of the given mode: in colour on a light
 * background, inverted on a dark one.
 */
export function productSymbolUrl(mode: 'light' | 'dark'): string {
  return mode === 'dark' ? '/brand/kadratis-symbole-inverse.svg' : '/brand/kadratis-symbole-couleur.svg';
}

/**
 * The product's full logo, the symbol and the name (`public/brand`, the site's files), for a
 * background of the given mode: the logo of a workspace that has none of its own.
 */
/** The width over the height of the product's full logo (603 x 145): its box is set before the file loads. */
export const PRODUCT_LOGO_RATIO = 603 / 145;

export function productLogoUrl(mode: 'light' | 'dark'): string {
  return mode === 'dark' ? '/brand/kadratis-logo-inverse.svg' : '/brand/kadratis-logo-couleur.svg';
}
