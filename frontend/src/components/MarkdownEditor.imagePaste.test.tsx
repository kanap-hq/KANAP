import { screen } from '@testing-library/react';
import i18next from 'i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import frCommon from '../locales/fr/common.json';
import frErrors from '../locales/fr/errors.json';
import { mountEditor } from './markdownEditorTestSupport';

// The real French texts: the reason must read in the language of the person.
const instance = i18next.createInstance();
void instance.init({
  lng: 'fr',
  resources: { fr: { common: frCommon, errors: frErrors } },
  defaultNS: 'common',
  interpolation: { escapeValue: false },
});
const t = instance.getFixedT('fr');
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t, i18n: { language: 'fr', resolvedLanguage: 'fr' } }),
}));

// jsdom gives a selection no rectangle; the editor reads one to scroll to the text it inserts.
if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => new DOMRect();

const refusal = (data: Record<string, unknown>, status = 400) => ({ response: { status, data: { statusCode: status, ...data } } });
const NOT_FOUND = refusal({
  error: 'Bad Request', message: 'Unable to fetch remote image: HTTP 404', code: 'IMAGE_IMPORT_STATUS', params: { status: 404 },
});
const TIMEOUT = refusal({
  error: 'Bad Request', message: 'Unable to fetch remote image: the server did not send it in time', code: 'IMAGE_IMPORT_TIMEOUT',
});

const page = (...names: string[]) => [
  '<p>Un texte <strong>en gras</strong></p>',
  ...names.map((name) => `<p><img src="https://exemple.test/${name}.png" alt="${name}"></p>`),
].join('');

/** `gone*` answers 404, `slow*` does not answer in time, any other image is accepted. */
const importImage = async (sourceUrl: string) => {
  if (sourceUrl.includes('/gone')) throw NOT_FOUND;
  if (sourceUrl.includes('/slow')) throw TIMEOUT;
  return '/api/kept.png';
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MarkdownEditor: a paste with images the server refuses', () => {
  it('keeps the formatted text and says why one image was not added', async () => {
    const editor = await mountEditor('', { withDialogs: true, onImageUrlImport: importImage });

    await editor.pasteRich({ html: page('gone', 'kept'), text: 'Un texte en gras' });

    const dialog = await screen.findByRole('dialog', { name: 'Image non ajoutée' });
    expect(dialog).toHaveTextContent("Le site a refusé d'envoyer l'image (erreur 404).");
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(editor.lastChange()).toContain('**en gras**');
    expect(editor.lastChange()).toContain('![kept](/api/kept.png)');
    expect(editor.lastChange()).not.toContain('gone');
  });

  it('gives one message for several images, each reason once', async () => {
    const editor = await mountEditor('', { withDialogs: true, onImageUrlImport: importImage });

    await editor.pasteRich({ html: page('gone-1', 'gone-2'), text: 'Un texte en gras' });

    const dialog = await screen.findByRole('dialog', { name: '2 images non ajoutées' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(dialog.textContent?.match(/Le site a refusé/g)).toHaveLength(1);
  });

  it('gives the distinct reasons, one per line', async () => {
    const editor = await mountEditor('', { withDialogs: true, onImageUrlImport: importImage });

    await editor.pasteRich({ html: page('gone', 'slow'), text: 'Un texte en gras' });

    await screen.findByRole('dialog', { name: '2 images non ajoutées' });
    expect(screen.getByText(/Le site a refusé/).textContent)
      .toBe("Le site a refusé d'envoyer l'image (erreur 404).\nLe site n'a pas envoyé l'image à temps.");
  });

  it.each([
    ['too large', refusal({ error: 'Payload Too Large', message: 'File too large' }, 413), 'Cette image dépasse 20 Mo.'],
    ['without an answer', new Error('Network Error'), "L'image n'a pas pu être ajoutée."],
  ])('says why a screenshot pasted alone was not added: %s', async (_name, error, reason) => {
    const editor = await mountEditor('', { withDialogs: true, onImageUpload: async () => { throw error; } });

    await editor.pasteRich({ images: [new File(['binary'], 'capture.png', { type: 'image/png' })] });

    expect(await screen.findByRole('dialog', { name: 'Image non ajoutée' })).toHaveTextContent(reason);
  });

  it('shows no message when every image is accepted', async () => {
    const editor = await mountEditor('', { withDialogs: true, onImageUrlImport: importImage, onImageUpload: async () => '/api/capture.png' });

    await editor.pasteRich({ html: page('kept'), text: 'Un texte en gras' });
    expect(editor.lastChange()).toContain('![kept](/api/kept.png)');
    await editor.pasteRich({ images: [new File(['binary'], 'capture.png', { type: 'image/png' })] });
    expect(editor.lastChange()).toContain('![](/api/capture.png)');

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('writes the refusal to the console outside the provider of the dialogs', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const editor = await mountEditor('', { onImageUrlImport: importImage });

    await editor.pasteRich({ html: page('gone'), text: 'Un texte en gras' });

    expect(editor.lastChange()).toContain('**en gras**');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(logged).toHaveBeenCalledWith('Failed to add a pasted image', NOT_FOUND);
  });
});
