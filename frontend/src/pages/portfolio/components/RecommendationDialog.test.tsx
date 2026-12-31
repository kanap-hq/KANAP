import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  SKIP_SCROLL_INTO_VIEW_TAG,
  type LexicalEditor,
  type TextNode,
} from 'lexical';
import { createAppTheme } from '../../../config/ThemeContext';
import RecommendationDialog from './RecommendationDialog';

const { t } = vi.hoisted(() => ({ t: (key: string) => key }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));

const TITLE = 'portfolio:dialogs.recommendation.title';

function renderDialog({ onImageUpload }: { onImageUpload?: (file: File, field: string) => Promise<string> } = {}) {
  const onClose = vi.fn();
  const onSubmit = vi.fn(async () => undefined);
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <RecommendationDialog
        open
        currentStatus="pending_review"
        allowedTransitions={[]}
        statusOptions={[]}
        onClose={onClose}
        onSubmit={onSubmit}
        onImageUpload={onImageUpload}
      />
    </ThemeProvider>,
  );
  return { onClose, onSubmit };
}

/** The rich text editor once it has loaded. */
async function loadedEditor() {
  const content = await waitFor(() => {
    const element = document.querySelector<HTMLElement>('.kanap-mdx-content');
    expect(element).not.toBeNull();
    return element as HTMLElement;
  }, { timeout: 5000 });
  await settle();
  return content;
}

const settle = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 60));
});

/** Picks the first decision outcome, so that the decision could be submitted. */
function pickOutcome() {
  const dialog = screen.getByRole('dialog', { name: TITLE });
  fireEvent.mouseDown(within(dialog).getAllByRole('combobox')[0]);
  fireEvent.click(within(screen.getByRole('listbox')).getAllByRole('option')[0]);
}

describe('RecommendationDialog', () => {
  it('carries its title, and Escape closes it without submitting', () => {
    const { onClose, onSubmit } = renderDialog();
    fireEvent.keyDown(screen.getByRole('dialog', { name: TITLE }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('scrolls as a whole when the window is lower than the dialog, so that its footer stays reachable', () => {
    renderDialog();
    expect(getComputedStyle(screen.getByRole('dialog', { name: TITLE })).overflowY).toBe('auto');
  });

  it('closes only the editor\'s block type menu on Escape, and the decision on a second Escape', async () => {
    const { onClose } = renderDialog();
    await loadedEditor();
    const blockType = screen.getByRole('button', { name: 'markdownEditor.mdx.toolbar.blockTypes.paragraph' });
    fireEvent.click(blockType);
    const menu = await screen.findByRole('menu', { name: 'markdownEditor.blockStyle' });
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'markdownEditor.blockStyle' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(blockType, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends an image pasted in its text', async () => {
    const onImageUpload = vi.fn(async () => '/api/capture.png');
    renderDialog({ onImageUpload });
    const content = await loadedEditor();
    const image = new File(['binary'], 'capture.png', { type: 'image/png' });
    await act(async () => { content.focus(); });
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => '', types: ['Files'], files: [image], items: [{ kind: 'file', type: image.type, getAsFile: () => image }] },
    });
    await act(async () => { content.dispatchEvent(paste); });
    await settle();

    // The app's own paste took it, not the editor's: its refusals have a message.
    expect(paste.defaultPrevented).toBe(true);
    expect(onImageUpload).toHaveBeenCalledTimes(1);
    expect(onImageUpload).toHaveBeenCalledWith(image, 'content');
  });

  it('stays open while the decision is on its way, then closes as before', async () => {
    const { onClose, onSubmit } = renderDialog();
    let answer: () => void = () => undefined;
    onSubmit.mockImplementation(() => new Promise<undefined>((resolve) => { answer = () => resolve(undefined); }));
    pickOutcome();
    fireEvent.click(screen.getByRole('button', { name: 'portfolio:dialogs.recommendation.actions.submit' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));

    const dialog = screen.getByRole('dialog', { name: TITLE });
    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => { answer(); });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('keeps the editor\'s link dialog open when the decision scrolls', async () => {
    renderDialog();
    await openLinkDialog();
    // The link dialog hides the decision from assistive technologies while it is open.
    fireEvent.scroll(screen.getByRole('dialog', { name: TITLE, hidden: true }));
    await settle();
    expect(screen.getByRole('dialog', { name: 'markdownLink.title' })).toBeInTheDocument();
  });

  it('saves a link on Enter in the address of the editor\'s link dialog, without submitting the decision', async () => {
    const { onClose, onSubmit } = renderDialog();
    pickOutcome();
    expect(screen.getByRole('button', { name: 'portfolio:dialogs.recommendation.actions.submit' })).toBeEnabled();

    const { content, linkDialog } = await openLinkDialog();
    const url = within(linkDialog).getByRole('textbox', { name: 'markdownLink.url' });
    fireEvent.change(url, { target: { value: 'https://exemple.test/a' } });
    fireEvent.keyDown(url, { key: 'Enter' });

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'markdownLink.title' })).toBeNull());
    await settle();
    expect(content.querySelector('a')?.getAttribute('href')).toBe('https://exemple.test/a');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument();
  });

  /** Types a word with the caret in it, then opens the link dialog from the toolbar. */
  async function openLinkDialog() {
    // The editor loads on demand; jsdom measures no selected range, hence a collapsed caret.
    const content = await loadedEditor();
    const editor = (content as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await act(async () => {
      content.focus();
    });
    await act(async () => {
      editor.update(() => {
        const paragraph = $createParagraphNode().append($createTextNode('voir'));
        $getRoot().clear().append(paragraph);
        (paragraph.getFirstChild() as TextNode).select(4, 4);
      }, { tag: SKIP_SCROLL_INTO_VIEW_TAG });
    });
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'markdownEditor.mdx.toolbar.link' }));
    const linkDialog = await screen.findByRole('dialog', { name: 'markdownLink.title' });
    return { content, linkDialog };
  }

  it('keeps Enter in the editor\'s image dialog from submitting the decision', async () => {
    const { onSubmit } = renderDialog({ onImageUpload: vi.fn(async () => '/image.png') });
    pickOutcome();
    await loadedEditor();
    fireEvent.click(screen.getByRole('button', { name: 'markdownEditor.mdx.toolbar.image' }));
    const alt = await screen.findByLabelText('markdownEditor.mdx.uploadImage.alt');
    fireEvent.keyDown(alt, { key: 'Enter' });
    await settle();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('closes only the editor\'s image dialog on Escape, and keeps the decision open', async () => {
    const { onClose } = renderDialog({ onImageUpload: vi.fn(async () => '/image.png') });
    await loadedEditor();
    fireEvent.click(screen.getByRole('button', { name: 'markdownEditor.mdx.toolbar.image' }));
    const alt = await screen.findByLabelText('markdownEditor.mdx.uploadImage.alt');
    fireEvent.keyDown(alt, { key: 'Escape' });
    await settle();
    expect(screen.queryByLabelText('markdownEditor.mdx.uploadImage.alt')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // Escape in the decision itself still closes it.
    fireEvent.keyDown(screen.getByRole('dialog', { name: TITLE }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
