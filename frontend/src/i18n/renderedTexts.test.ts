import { describe, expect, it } from 'vitest';
import i18n, { i18nReady } from './index';

const NARROW_NO_BREAK_SPACE = '\u202f';

/**
 * What a reader sees, on the app's own instance (every language in memory: `src/test/setup.ts`
 * swaps in the eager locale source). An i18next upgrade that moves one of these texts is a
 * behaviour change, not a dependency bump: the plural form chosen, the number written, the key
 * shown for a text nobody wrote, the language a missing key falls back to, the namespace read.
 */
describe('rendered texts', () => {
  it('picks the plural form of the language, in French and in English', async () => {
    await i18nReady;

    expect(i18n.t('common:delete.usages.contracts', { count: 1, lng: 'en' })).toBe('1 contract');
    expect(i18n.t('common:delete.usages.contracts', { count: 3, lng: 'en' })).toBe('3 contracts');
    expect(i18n.t('common:delete.usages.contracts', { count: 1, lng: 'fr' })).toBe('1 contrat');
    expect(i18n.t('common:delete.usages.contracts', { count: 3, lng: 'fr' })).toBe('3 contrats');
  });

  it('writes an interpolated number as it is, and through the count formatter when the text asks it', async () => {
    await i18nReady;

    expect(i18n.t('common:delete.usages.contracts', { count: 1234, lng: 'en' })).toBe('1234 contracts');
    expect(i18n.t('common:filters.resultCount', { count: 1234, lng: 'en' })).toBe('1,234 results');
    expect(i18n.t('common:filters.resultCount', { count: 1234, lng: 'fr' })).toBe(`1${NARROW_NO_BREAK_SPACE}234 résultats`);
  });

  it('shows the key when no text carries it', async () => {
    await i18nReady;

    // The namespace prefix is not part of what is shown: the key on its own.
    expect(i18n.t('common:renderedTextsProbe.noSuchText', { lng: 'en' })).toBe('renderedTextsProbe.noSuchText');
    expect(i18n.t('renderedTextsProbe.noSuchText', { lng: 'fr' })).toBe('renderedTextsProbe.noSuchText');
  });

  it('falls back to English for a key the active language does not carry', async () => {
    await i18nReady;
    // No shipped key is missing in one language and present in another, so the probe is added to
    // English alone: reading it in French has to give the English text.
    i18n.addResourceBundle('en', 'common', { renderedTextsProbe: { englishOnly: 'Only in English' } }, true, true);

    expect(i18n.t('common:renderedTextsProbe.englishOnly', { lng: 'fr' })).toBe('Only in English');
    expect(i18n.t('common:renderedTextsProbe.englishOnly', { lng: 'de' })).toBe('Only in English');
    expect(i18n.t('common:renderedTextsProbe.englishOnly', { lng: 'en' })).toBe('Only in English');
  });

  it('reads another namespace, and the default one without a prefix', async () => {
    await i18nReady;

    expect(i18n.t('auth:reset.submit', { lng: 'en' })).toBe('Update password');
    expect(i18n.t('auth:reset.submit', { lng: 'fr' })).toBe('Mettre à jour le mot de passe');
    expect(i18n.t('delete.usages.contracts', { count: 2, lng: 'fr' })).toBe('2 contrats');
  });
});