import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountEditor } from './markdownEditorTestSupport';

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t }),
}));

describe('MarkdownEditor: the text area of an editor at full height', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it('keeps the element around the text out of flex, and the browser says nothing', async () => {
    const editor = await mountEditor('un texte', { fillHeight: true });

    // Chrome warns of the text when the element it sits in is a flex container: it then moves the
    // focus to the text on a click outside of it. The editor reads the display of that element,
    // so both readings below say the same thing.
    const parent = editor.content().parentElement;
    expect(parent?.tagName).toBe('DIV');
    expect(parent ? getComputedStyle(parent).display : '').not.toBe('flex');
    const flexWarnings = warn.mock.calls.filter((call: unknown[]) => String(call[0]).includes('content editable'));
    expect(flexWarnings).toEqual([]);

    editor.unmount();
  });
});