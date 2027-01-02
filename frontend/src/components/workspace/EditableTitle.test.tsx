import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import EditableTitle from './EditableTitle';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const LABEL = 'common:buttons.editTitle';

function renderTitle(props: Partial<React.ComponentProps<typeof EditableTitle>> = {}) {
  const onSave = props.onSave ?? vi.fn();
  const view = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <EditableTitle value="Payroll" fallback="New incident" canEdit onSave={onSave} {...props} />
    </ThemeProvider>,
  );
  return { ...view, onSave };
}

function cue(container: HTMLElement) {
  return container.querySelector('.editable-title-cue') as HTMLElement | null;
}

describe('EditableTitle', () => {
  it('is focusable and opens the field on Enter', () => {
    renderTitle();
    const title = screen.getByRole('button', { name: LABEL });
    expect(title).toHaveAttribute('tabindex', '0');
    expect(title).toHaveTextContent('Payroll');
    title.focus();
    expect(title).toHaveFocus();

    fireEvent.keyDown(title, { key: 'Enter' });
    const input = screen.getByRole('textbox', { name: LABEL });
    expect(input).toHaveValue('Payroll');
    expect(input).toHaveFocus();
  });

  it('opens on Space when the key is released, so the space is not typed into the field', () => {
    renderTitle();
    const title = screen.getByRole('button', { name: LABEL });
    fireEvent.keyDown(title, { key: ' ' });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.keyUp(title, { key: ' ' });
    expect(screen.getByRole('textbox')).toHaveValue('Payroll');
  });

  it('commits on Enter and cancels on Escape, then returns focus to the title', () => {
    const { onSave } = renderTitle();
    fireEvent.keyDown(screen.getByRole('button', { name: LABEL }), { key: 'Enter' });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '  Payroll renamed  ' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: LABEL })).toHaveFocus();
    expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('Payroll');

    fireEvent.keyDown(screen.getByRole('button', { name: LABEL }), { key: 'Enter' });
    const again = screen.getByRole('textbox');
    fireEvent.change(again, { target: { value: '  Payroll renamed  ' } });
    fireEvent.keyDown(again, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('Payroll renamed');
    expect(screen.getByRole('button', { name: LABEL })).toHaveFocus();
  });

  it('keeps an empty title open when a message says it is required', () => {
    const { onSave } = renderTitle({ requiredMessage: 'The name is required' });
    fireEvent.click(screen.getByText('Payroll'));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('The name is required');
    expect(screen.getByRole('textbox')).toHaveValue('   ');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the message under the title in the readable red of each mode', () => {
    for (const mode of ['light', 'dark'] as const) {
      const theme = createAppTheme(mode);
      const view = render(
        <ThemeProvider theme={theme}>
          <EditableTitle value="Payroll" fallback="New incident" canEdit error="Name taken" />
        </ThemeProvider>,
      );
      expect(screen.getByRole('alert')).toHaveStyle({ color: theme.palette.kanap.danger });
      view.unmount();
    }
  });

  it('shows a dashed underline and a pencil on an empty title', () => {
    const { container } = renderTitle({ value: '' });
    const text = screen.getByText('New incident');
    expect(text).toHaveStyle({ borderBottomStyle: 'dashed' });
    const pencil = cue(container);
    expect(pencil).not.toBeNull();
    expect(getComputedStyle(pencil as HTMLElement).display).not.toBe('none');
  });

  it('hides the pencil of a saved title until hover or focus', () => {
    const { container } = renderTitle();
    const pencil = cue(container);
    expect(pencil).not.toBeNull();
    expect(getComputedStyle(pencil as HTMLElement).display).toBe('none');
    expect(screen.getByText('Payroll')).not.toHaveStyle({ borderBottomStyle: 'dashed' });

    const title = screen.getByRole('button', { name: LABEL });
    title.focus();
    expect(getComputedStyle(pencil as HTMLElement).display).toBe('inline-block');
    expect(title).toHaveStyle({ backgroundColor: 'rgba(0, 0, 0, 0.04)' });
  });

  it('keeps a caller-supplied title size', () => {
    renderTitle({ typography: { fontSize: '1.25rem', fontWeight: 500, lineHeight: 1.334 } });
    const title = screen.getByRole('button', { name: LABEL });
    expect(getComputedStyle(title).fontSize).toBe('20px');
    expect(getComputedStyle(title).fontWeight).toBe('500');
  });

  it('opens in typing state with autoEdit, shows the fallback as placeholder and keeps an empty field open', () => {
    const { onSave } = renderTitle({ value: '', autoEdit: true });
    const input = screen.getByRole('textbox', { name: 'New incident' });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('placeholder', 'New incident');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends a name once with autoEdit, keeps the field until the value arrives, then rests and takes the focus', () => {
    const onSave = vi.fn();
    const { rerender } = renderTitle({ value: '', autoEdit: true, onSave });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '  Billing ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('Billing');
    expect(screen.getByRole('textbox')).toHaveValue('  Billing ');

    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value="Billing" fallback="New incident" canEdit onSave={onSave} />
      </ThemeProvider>,
    );
    const title = screen.getByRole('button', { name: LABEL });
    expect(title).toHaveTextContent('Billing');
    expect(title).toHaveFocus();
  });

  it('sends a name by Enter, and leaves the focus in the field the person went on to when the value arrives', () => {
    const onSave = vi.fn();
    const titleIn = (value: string) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value={value} fallback="New incident" canEdit autoEdit={!value} onSave={onSave} />
        <input aria-label="next field" />
      </ThemeProvider>
    );
    const { rerender } = render(titleIn(''));
    const input = screen.getByRole('textbox', { name: 'New incident' });
    fireEvent.change(input, { target: { value: 'Billing' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledWith('Billing');
    // The record is being created: the person clicks the next field, then types in it.
    const next = screen.getByRole('textbox', { name: 'next field' });
    next.focus();

    rerender(titleIn('Billing'));
    expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('Billing');
    expect(next).toHaveFocus();
  });

  describe('typed over after it was sent', () => {
    const titleIn = (value: string, onSave: (next: string) => void, error?: string) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value={value} fallback="New incident" canEdit autoEdit={!value} error={error} requiredMessage="Required" onSave={onSave} />
        <input aria-label="next field" />
      </ThemeProvider>
    );
    /** The name sent, then typed over, then `leave`; the value sent first arrives. */
    function typeOver(text: string, leave: (input: HTMLElement) => void) {
      const create = vi.fn();
      const rename = vi.fn();
      const { rerender } = render(titleIn('', create));
      const input = screen.getByRole('textbox', { name: 'New incident' });
      fireEvent.change(input, { target: { value: 'Billing' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.change(input, { target: { value: text } });
      leave(input);
      rerender(titleIn('Billing', rename));
      return { create, rename };
    }
    const toNextField = () => act(() => screen.getByRole('textbox', { name: 'next field' }).focus());

    it('renames the record with the name left in the field', () => {
      const { create, rename } = typeOver('Payments', toNextField);
      expect(create).toHaveBeenCalledTimes(1);
      expect(rename.mock.calls).toEqual([['Payments']]);
      expect(screen.getByRole('button', { name: LABEL })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: 'next field' })).toHaveFocus();
    });

    it('renames the record with the name given again by Enter', () => {
      const { rename } = typeOver('Payments', (input) => fireEvent.keyDown(input, { key: 'Enter' }));
      expect(rename.mock.calls).toEqual([['Payments']]);
    });

    it('asks for the name emptied, without taking the focus back', () => {
      const { rename } = typeOver('', toNextField);
      expect(screen.getByRole('alert')).toHaveTextContent('Required');
      expect(rename).not.toHaveBeenCalled();
      expect(screen.getByRole('textbox', { name: 'next field' })).toHaveFocus();
    });

    it('waits for the person who still types, and saves nothing for the same name', () => {
      const { rename } = typeOver('Pay', () => undefined);
      expect(rename).not.toHaveBeenCalled();
      expect(screen.getByDisplayValue('Pay')).toHaveFocus();
      cleanup();
      expect(typeOver('Billing', toNextField).rename).not.toHaveBeenCalled();
    });

    it('forgets what was typed over a name refused: the record takes the name given after', () => {
      const onSave = vi.fn();
      const { rerender } = render(titleIn('', onSave));
      const input = screen.getByRole('textbox', { name: 'New incident' });
      fireEvent.change(input, { target: { value: 'Billing' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.change(input, { target: { value: 'Bill' } });
      fireEvent.keyDown(input, { key: 'Enter' });
      rerender(titleIn('', onSave, 'Taken'));
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(onSave.mock.calls).toEqual([['Billing'], ['Bill'], ['Bill']]);
      rerender(titleIn('Billing suite', onSave));
      expect(onSave).toHaveBeenCalledTimes(3);
    });
  });

  it('keeps a name still to give in the field on a blur, wherever the focus goes, and sends nothing', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value="" fallback="New incident" canEdit autoEdit onSave={onSave} />
        <input aria-label="next field" />
        <a href="#elsewhere">menu</a>
      </ThemeProvider>,
    );
    const input = screen.getByRole('textbox', { name: 'New incident' });
    fireEvent.change(input, { target: { value: 'Billing' } });
    // Another field, a link, nowhere (another window).
    screen.getByRole('textbox', { name: 'next field' }).focus();
    input.focus();
    screen.getByRole('link', { name: 'menu' }).focus();
    input.focus();
    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'New incident' })).toHaveValue('Billing');
  });

  it('hands a name still to give to onBlurDraft on a blur, so the draft it belongs to decides', () => {
    const onSave = vi.fn();
    const onBlurDraft = vi.fn();
    renderTitle({ value: '', autoEdit: true, onSave, onBlurDraft });
    const input = screen.getByRole('textbox');
    fireEvent.blur(input);
    expect(onBlurDraft).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '  Billing ' } });
    fireEvent.blur(input);
    expect(onBlurDraft).toHaveBeenCalledWith('Billing');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toHaveValue('  Billing ');
  });

  it('saves a renamed title on a blur, as before', () => {
    const { onSave } = renderTitle();
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Payroll run' } });
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledWith('Payroll run');
    expect(screen.getByRole('button', { name: LABEL })).toHaveTextContent('Payroll');
  });

  it('commits on Tab and hands the focus on with onTab', () => {
    const onTab = vi.fn();
    const { onSave } = renderTitle({ onTab });
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Payroll run' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onSave).toHaveBeenCalledWith('Payroll run');
    expect(onTab).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: LABEL })).not.toHaveFocus();
  });

  it('sends a name still to give on Tab, and does not take the focus back when it arrives', () => {
    const onSave = vi.fn();
    const onTab = vi.fn();
    const { rerender } = renderTitle({ value: '', autoEdit: true, onSave, onTab });
    const input = screen.getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onTab).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'Billing' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    fireEvent.blur(input);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onTab).toHaveBeenCalledTimes(1);

    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value="Billing" fallback="New incident" canEdit onSave={onSave} onTab={onTab} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: LABEL })).not.toHaveFocus();
  });

  it('sends a name still to give on a Tab the record being created handled, and does not take the focus back', () => {
    const onSave = vi.fn();
    const handled = (event: React.KeyboardEvent) => event.preventDefault();
    const titleIn = (value: string) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <div onKeyDownCapture={handled}>
          <EditableTitle value={value} fallback="New incident" canEdit autoEdit={!value} onSave={onSave} />
        </div>
      </ThemeProvider>
    );
    const { rerender } = render(titleIn(''));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Billing' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onSave).toHaveBeenCalledWith('Billing');
    rerender(titleIn('Billing'));
    expect(screen.getByRole('button', { name: LABEL })).not.toHaveFocus();
  });

  it('keeps a refusal under a name still to give, until the person types again', () => {
    const onSave = vi.fn();
    const onDraftChange = vi.fn();
    renderTitle({ value: '', autoEdit: true, onSave, onDraftChange, error: 'This name is already used' });
    const input = screen.getByRole('textbox');
    expect(screen.getByText('This name is already used')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'Billing' } });
    expect(onDraftChange).toHaveBeenCalledWith('Billing');
    // The same name sent again after a refusal and a change: a new attempt.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave).toHaveBeenCalledWith('Billing');
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('fires onCancel on Escape in the empty autoEdit field', () => {
    const onCancel = vi.fn();
    const { onSave } = renderTitle({ value: '', autoEdit: true, onCancel });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('fires onCancel on one Escape with a name typed, and the blur that follows sends nothing', () => {
    const onCancel = vi.fn();
    const { onSave } = renderTitle({ value: '', autoEdit: true, onCancel });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Bill' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not fire onCancel without autoEdit', () => {
    const onCancel = vi.fn();
    renderTitle({ value: '', onCancel });
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: LABEL })).toHaveFocus();
  });

  it('emphasizes the empty field while typing, and turns plain once a character is typed', () => {
    renderTitle({ value: '', autoEdit: true, emphasizeEmpty: true });
    const input = screen.getByRole('textbox');
    // alpha(info.main, 0.08) of the light theme.
    const emptyBackground = getComputedStyle(input).backgroundColor;
    expect(emptyBackground).toMatch(/^rgba\(.*0\.08\)$/);
    expect(getComputedStyle(input).borderRadius).toBe('6px');
    // Its padding and border spill over the line, which keeps the height of the resting title.
    expect(getComputedStyle(input).marginTop).toBe('-3px');
    expect(getComputedStyle(input).marginBottom).toBe('-3px');
    fireEvent.change(input, { target: { value: 'B' } });
    expect(getComputedStyle(input).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('gives the empty field a stronger blue on the dark theme', () => {
    render(
      <ThemeProvider theme={createAppTheme('dark')}>
        <EditableTitle value="" fallback="New incident" canEdit autoEdit emphasizeEmpty onSave={vi.fn()} />
      </ThemeProvider>,
    );
    const style = getComputedStyle(screen.getByRole('textbox'));
    // alpha(info.main, 0.16) and alpha(info.main, 0.4) of the dark theme.
    expect(style.backgroundColor).toMatch(/^rgba\(.*0\.16\)$/);
    expect(style.borderTopColor).toMatch(/^rgba\(.*0\.4\)$/);
  });

  it('does not emphasize the field without emphasizeEmpty', () => {
    renderTitle({ value: '', autoEdit: true });
    expect(getComputedStyle(screen.getByRole('textbox')).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    // Only the underline spills below the line.
    expect(getComputedStyle(screen.getByRole('textbox')).marginBottom).toBe('-1px');
  });

  it('draws no cue when the title cannot be edited', () => {
    const { container } = renderTitle({ canEdit: false, value: '' });
    expect(screen.queryByRole('button', { name: LABEL })).toBeNull();
    expect(cue(container)).toBeNull();
    expect(screen.getByText('New incident')).not.toHaveStyle({ borderBottomStyle: 'dashed' });
    expect(screen.getByText('New incident')).toBeInTheDocument();
  });

  it('names the title still to give by its prompt, requires it, and keeps Edit title for a rename', () => {
    renderTitle({ value: '', autoEdit: true });
    const input = screen.getByRole('textbox', { name: 'New incident' });
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(screen.queryByRole('textbox', { name: LABEL })).toBeNull();
  });

  it('keeps Edit title and no aria-required on the title of an existing record', () => {
    renderTitle();
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    const input = screen.getByRole('textbox', { name: LABEL });
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('announces a refusal under the title and ties it to the field while it shows', () => {
    const { rerender } = renderTitle({ value: '', autoEdit: true, error: 'An application already has this name: APP-32.' });
    const input = screen.getByRole('textbox');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('An application already has this name: APP-32.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
    expect(alert.id).not.toBe('');
    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <EditableTitle value="" fallback="New incident" canEdit autoEdit onSave={vi.fn()} />
      </ThemeProvider>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-describedby');
  });

  it('ties the empty-title message of a required title to the field too', () => {
    renderTitle({ requiredMessage: 'The name is required' });
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: ' ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const alert = screen.getByRole('alert');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.getAttribute('aria-describedby')).toBe(alert.id);
  });
});
