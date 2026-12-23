import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MenuItem, Select, TextField } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const stableT = (key: string) => key;
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));

import KanapDialog from './KanapDialog';

function Fields() {
  const [choice, setChoice] = React.useState('a');
  return (
    <>
      <TextField variant="standard" inputProps={{ 'aria-label': 'Code' }} />
      <TextField variant="standard" multiline inputProps={{ 'aria-label': 'Notes' }} />
      <Select
        variant="standard"
        value={choice}
        onChange={(event) => setChoice(String(event.target.value))}
        SelectDisplayProps={{ 'aria-label': 'Choice' } as React.HTMLAttributes<HTMLDivElement>}
      >
        <MenuItem value="a">Alpha</MenuItem>
        <MenuItem value="b">Beta</MenuItem>
      </Select>
    </>
  );
}

function renderDialog(onSave = vi.fn(), onClose = vi.fn()) {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <KanapDialog open title="Dialog" onClose={onClose} onSave={onSave}>
        <Fields />
      </KanapDialog>
    </ThemeProvider>,
  );
  return { onSave, onClose };
}

describe('KanapDialog Enter key', () => {
  it('submits on Enter in a one-line text input', () => {
    const { onSave } = renderDialog();
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('keeps Enter for a new line in a textarea', () => {
    const { onSave } = renderDialog();
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not submit when a select option is chosen with the keyboard', () => {
    const { onSave } = renderDialog();
    const select = screen.getByRole('combobox', { name: 'Choice' });
    fireEvent.keyDown(select, { key: 'Enter' });
    const listbox = screen.getByRole('listbox');
    fireEvent.keyDown(within(listbox).getByRole('option', { name: 'Beta' }), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Choice' })).toHaveTextContent('Beta');
  });

  it('does not submit on Enter from the cancel button', () => {
    const { onSave } = renderDialog();
    fireEvent.keyDown(screen.getByRole('button', { name: 'buttons.cancel' }), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not submit while the save is disabled', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={onSave} saveDisabled>
          <Fields />
        </KanapDialog>
      </ThemeProvider>,
    );
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows no save and never saves on a dialog that only shows', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={onSave} saveLabel="Save" showSave={false}>
          <Fields />
        </KanapDialog>
      </ThemeProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByRole('button', { name: 'buttons.cancel' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('KanapDialog native validation', () => {
  it('lets the main action through a field the browser would refuse once noValidate is set', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={onSave} saveLabel="Save" noValidate>
          <TextField variant="standard" type="number" required inputProps={{ min: 1, step: 1, 'aria-label': 'Hours' }} defaultValue="1.5" />
        </KanapDialog>
      </ThemeProvider>,
    );
    // Without noValidate the browser's constraint check (min 1, step 1) refuses the click first.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('KanapDialog place on screen', () => {
  it('keeps its top edge whatever its height, and shows a refusal beside the footer, outside the fields', () => {
    const at = (notice?: string) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={vi.fn()} saveLabel="Save" notice={notice && <p>{notice}</p>}>
          <Fields />
        </KanapDialog>
      </ThemeProvider>
    );
    const { rerender } = render(at());
    const container = document.querySelector('.MuiDialog-container')!;
    expect(container).toHaveStyle({ alignItems: 'flex-start' });
    const body = screen.getByLabelText('Code').closest('form')!.children[1];
    rerender(at('Refused'));
    const notice = screen.getByText('Refused').parentElement!;
    expect(notice.previousElementSibling).toBe(body);
    expect(notice.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'Save' }));
  });
});

describe('KanapDialog optional slots', () => {
  it('renders the subtitle and the secondary actions between cancel and the main action', () => {
    const onSecondary = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog
          open
          title="Dialog"
          subtitle="A quiet line"
          onClose={vi.fn()}
          onSave={vi.fn()}
          saveLabel="Main"
          secondaryActions={<button type="button" onClick={onSecondary}>Other</button>}
        >
          <div />
        </KanapDialog>
      </ThemeProvider>,
    );
    expect(screen.getByText('A quiet line')).toBeInTheDocument();
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names.slice(-3)).toEqual(['buttons.cancel', 'Other', 'Main']);
    fireEvent.click(screen.getByRole('button', { name: 'Other' }));
    expect(onSecondary).toHaveBeenCalledTimes(1);
  });

  it('draws the title adornment inside the title heading', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" titleAdornment={<span>hint</span>} onClose={vi.fn()} onSave={vi.fn()}>
          <div />
        </KanapDialog>
      </ThemeProvider>,
    );
    expect(screen.getByText('hint').closest('h2')).toHaveTextContent('Dialoghint');
  });
});

describe('KanapDialog footer buttons', () => {
  it('renders Cancel and the main action as pills of one size', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'buttons.cancel' })).toHaveClass('MuiButton-action');
    expect(screen.getByRole('button', { name: 'buttons.save' })).toHaveClass('MuiButton-action-primary');
  });

  it('renders a destructive main action as the danger pill', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={vi.fn()} saveLabel="Delete" saveVariant="action-danger">
          <div />
        </KanapDialog>
      </ThemeProvider>,
    );
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('MuiButton-action-danger');
  });
});

// jsdom does not lay out: "keeps its size" is held by the structure the browser needs (the
// spinner over the label, no icon box beside it). The stable width is seen in a browser.
describe('KanapDialog main action while it works', () => {
  it('keeps its size and its name while saving, stays disabled and never saves twice', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={onSave} saveLabel="Save" saveLoading>
          <Fields />
        </KanapDialog>
      </ThemeProvider>,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('aria-busy', 'true');
    // No icon takes space beside the label: the spinner sits over it, the label keeps its place.
    expect(save.querySelector('.MuiButton-startIcon')).toBeNull();
    expect(within(save).getByRole('progressbar')).toHaveStyle({ position: 'absolute' });
    expect(within(save).getByText('Save')).toHaveStyle({ color: 'rgba(0, 0, 0, 0)' });
    // A second submit while it works does nothing, Enter included.
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Enter' });
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('KanapDialog footer and mounting', () => {
  it('draws no footer when asked, and the cross still closes it', () => {
    const onClose = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={onClose} onSave={vi.fn()} showFooter={false}>
          <div>content</div>
        </KanapDialog>
      </ThemeProvider>,
    );
    expect(screen.queryByRole('button', { name: 'buttons.cancel' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'buttons.save' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never saves from Enter in a field when it draws no footer', () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={onSave} showFooter={false}>
          <Fields />
        </KanapDialog>
      </ThemeProvider>,
    );
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Enter' });
    fireEvent.submit(screen.getByRole('dialog', { name: 'Dialog' }).querySelector('form') as HTMLFormElement);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps its content mounted while closed only when asked', () => {
    const renderClosed = (keepMounted: boolean) => render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open={false} title="Dialog" onClose={vi.fn()} onSave={vi.fn()} keepMounted={keepMounted}>
          <div>kept content</div>
        </KanapDialog>
      </ThemeProvider>,
    );
    const view = renderClosed(false);
    expect(screen.queryByText('kept content')).toBeNull();
    view.unmount();
    renderClosed(true);
    expect(screen.getByText('kept content')).toBeInTheDocument();
  });
});

describe('KanapDialog focus settings', () => {
  type FocusProps = { disableEnforceFocus?: boolean; disableAutoFocus?: boolean; disableRestoreFocus?: boolean };

  function FocusHarness({ open, ...focusProps }: FocusProps & { open: boolean }) {
    return (
      <ThemeProvider theme={createAppTheme('light')}>
        <button type="button">outside</button>
        <KanapDialog open={open} title="Dialog" onClose={vi.fn()} onSave={vi.fn()} {...focusProps}>
          <div>content</div>
        </KanapDialog>
      </ThemeProvider>
    );
  }

  const outside = () => screen.getByRole('button', { name: 'outside', hidden: true });

  it.each([false, true])('takes the focus when it opens unless asked not to (disableAutoFocus=%s)', (disableAutoFocus) => {
    const view = render(<FocusHarness open={false} disableAutoFocus={disableAutoFocus} />);
    outside().focus();
    view.rerender(<FocusHarness open disableAutoFocus={disableAutoFocus} />);
    expect(document.activeElement === outside()).toBe(disableAutoFocus);
  });

  it.each([false, true])('lets the focus leave it only when asked (disableEnforceFocus=%s)', (disableEnforceFocus) => {
    render(<FocusHarness open disableEnforceFocus={disableEnforceFocus} />);
    outside().focus();
    expect(document.activeElement === outside()).toBe(disableEnforceFocus);
  });

  it.each([false, true])('gives the focus back to the opener on close unless asked not to (disableRestoreFocus=%s)', (disableRestoreFocus) => {
    const view = render(<FocusHarness open={false} disableRestoreFocus={disableRestoreFocus} />);
    outside().focus();
    view.rerender(<FocusHarness open disableRestoreFocus={disableRestoreFocus} />);
    expect(document.activeElement).not.toBe(outside());
    view.rerender(<FocusHarness open={false} disableRestoreFocus={disableRestoreFocus} />);
    expect(document.activeElement === outside()).toBe(!disableRestoreFocus);
  });
});

// jsdom does not lay out: these tests hold the structure and the styles the browser needs to keep
// the title and the footer in view. The scrolling itself is seen in a browser.
describe('KanapDialog scrolling body', () => {
  function dialogParts(props: Record<string, unknown> = {}) {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Dialog" onClose={vi.fn()} onSave={vi.fn()} {...props}>
          <Fields />
        </KanapDialog>
      </ThemeProvider>,
    );
    const form = screen.getByRole('dialog', { name: 'Dialog' }).querySelector('form') as HTMLElement;
    const style = (element: Element) => window.getComputedStyle(element);
    const scrolling = [...form.children].filter((child) => style(child).getPropertyValue('overflow-y') === 'auto');
    return { form, header: form.children[0], footer: form.children[2], scrolling };
  }

  it('scrolls the body alone: the title and the footer are its siblings, not inside it', () => {
    const { form, scrolling } = dialogParts();
    expect(scrolling).toHaveLength(1);
    const body = scrolling[0];
    expect(body.parentElement).toBe(form);
    expect(body.contains(screen.getByRole('heading', { name: 'Dialog' }))).toBe(false);
    expect(body.contains(screen.getByRole('button', { name: 'buttons.save' }))).toBe(false);
  });

  it('scrolls the body alone when the dialog draws no footer', () => {
    const { scrolling } = dialogParts({ showFooter: false });
    expect(scrolling).toHaveLength(1);
    expect(scrolling[0].contains(screen.getByRole('heading', { name: 'Dialog' }))).toBe(false);
  });

  it('lets the body take the height the title and the footer leave, and keeps those two at their size', () => {
    const { form, header, footer, scrolling } = dialogParts();
    const style = (element: Element) => window.getComputedStyle(element);
    expect(style(form).getPropertyValue('display')).toBe('flex');
    expect(style(form).getPropertyValue('flex-direction')).toBe('column');
    expect(style(form).getPropertyValue('min-height')).toBe('0px');
    expect(style(scrolling[0]).getPropertyValue('flex-grow')).toBe('1');
    expect(style(scrolling[0]).getPropertyValue('min-height')).toBe('0px');
    expect(style(scrolling[0]).getPropertyValue('scroll-padding-block')).toBe('18px');
    expect(style(header).getPropertyValue('flex-shrink')).toBe('0');
    expect(style(footer).getPropertyValue('flex-shrink')).toBe('0');
  });
});

// A dialog opened from inside another dialog (a picker's "create" dialog) is a React child of the
// outer one: its form events bubble through the portal and must not submit the outer form.
describe('KanapDialog nested in another dialog', () => {
  it('submits and presses Enter in the inner dialog without saving the outer one', () => {
    const outerSave = vi.fn();
    const innerSave = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialog open title="Outer" onClose={vi.fn()} onSave={outerSave} saveLabel="Outer save">
          <KanapDialog open title="Inner" onClose={vi.fn()} onSave={innerSave} saveLabel="Inner save">
            <TextField variant="standard" inputProps={{ 'aria-label': 'Inner field' }} />
          </KanapDialog>
        </KanapDialog>
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Inner save' }));
    expect(innerSave).toHaveBeenCalledTimes(1);
    expect(outerSave).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Inner field' }), { key: 'Enter' });
    expect(innerSave).toHaveBeenCalledTimes(2);
    expect(outerSave).not.toHaveBeenCalled();
  });
});
