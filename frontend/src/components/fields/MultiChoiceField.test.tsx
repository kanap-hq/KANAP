import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MenuItem, TextField } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import MultiChoiceField from './MultiChoiceField';
import { drawerFieldValueSx } from '../../theme/formSx';
import { reportFilterSelectSx } from '../reports/ReportLayout';
import { WINDOW_ROW_HEIGHT } from './WindowedListbox';

type Currency = { code: string; name: string };

const CURRENCIES: Currency[] = [
  { code: 'CHF', name: 'Swiss franc' },
  { code: 'EUR', name: 'Euro' },
  { code: 'GBP', name: 'Pound sterling' },
  { code: 'JPY', name: 'Yen' },
  { code: 'USD', name: 'US dollar' },
];

const byCode = (code: string) => CURRENCIES.find((currency) => currency.code === code)!;

function renderField(props: Partial<React.ComponentProps<typeof MultiChoiceField<Currency>>> = {}) {
  const onChange = vi.fn();
  const utils = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MultiChoiceField<Currency>
        options={CURRENCIES}
        value={[byCode('EUR'), byCode('USD')]}
        onChange={onChange}
        getOptionLabel={(currency) => `${currency.code} ${currency.name}`}
        getValueLabel={(currency) => currency.code}
        isOptionEqualToValue={(a, b) => a.code === b.code}
        placeholder="All currencies"
        ariaLabel="Allowed currencies"
        {...props}
      />
    </ThemeProvider>,
  );
  return { ...utils, onChange };
}

function open() {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Allowed currencies' }));
  return screen.getByRole('listbox');
}

function optionNames(listbox: HTMLElement) {
  return within(listbox).getAllByRole('option').map((option) => option.textContent);
}

afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

describe('MultiChoiceField closed', () => {
  it('reads the chosen values as text, with no chip', () => {
    const { container } = renderField();
    const field = screen.getByRole('combobox', { name: 'Allowed currencies' });
    expect(field.textContent).toBe('EUR, USD');
    expect(container.querySelector('.MuiChip-root')).toBeNull();
    expect(field.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the field placeholder when nothing is chosen', () => {
    renderField({ value: [] });
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('All currencies');
  });

  it('sums up what does not fit as +N, with every value in a tooltip', async () => {
    // jsdom has no layout: the text box is 100 px wide and each character 10 px.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.hasAttribute('data-multi-choice-text') ? 100 : (this.getAttribute('data-text') ?? this.textContent ?? '').length * 10;
      return { width, height: 16, top: 0, left: 0, right: width, bottom: 16, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    renderField({ value: [byCode('EUR'), byCode('USD'), byCode('GBP'), byCode('CHF')] });
    const field = screen.getByRole('combobox', { name: 'Allowed currencies' });
    // "EUR, USD" is 80 px; with "+2" (20 px and its gap) it no longer fits, so one name and +3.
    expect(field.textContent).toBe('EUR+3');
    fireEvent.mouseOver(within(field).getByText('EUR'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('EUR, USD, GBP, CHF');
  });

  // Whatever the closed field reads, a cut text is given whole in a tooltip; a text that fits gets none.
  const TEXTS: Array<[string, (text: string) => Partial<React.ComponentProps<typeof MultiChoiceField<Currency>>>]> = [
    ['a failure', (text) => ({ value: [], loadError: text })],
    ['the all row', (text) => ({ value: [], allLabel: text })],
    ['every value ticked', (text) => ({ value: CURRENCIES, allChosenLabel: text })],
    ['a placeholder', (text) => ({ value: [], placeholder: text })],
  ];
  it.each(TEXTS.flatMap(([kind, props]) => [
    [kind, 'Could not read the currencies', props] as const,
    [kind, 'Short', props] as const,
  ]))('reads %s "%s" whole in a tooltip only when it is cut', async (_kind, text, props) => {
    // jsdom has no layout: the text box is 100 px wide and each character 10 px.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.hasAttribute('data-multi-choice-text') ? 100 : (this.getAttribute('data-text') ?? this.textContent ?? '').length * 10;
      return { width, height: 16, top: 0, left: 0, right: width, bottom: 16, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    renderField(props(text));
    const field = screen.getByRole('combobox', { name: 'Allowed currencies' });
    expect(field.textContent).toBe(text);
    fireEvent.mouseOver(within(field).getByText(text));
    if (text.length * 10 > 100) {
      expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
    } else {
      await new Promise((resolve) => { setTimeout(resolve, 150); });
      expect(screen.queryByRole('tooltip')).toBeNull();
    }
  });

  it('is as high as a single-choice field: its text box takes the line height of its own font', () => {
    // A property row sets the field text to 13px, under the 14px of the field's root.
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Currency>
          options={CURRENCIES}
          value={[byCode('EUR')]}
          onChange={() => undefined}
          getOptionLabel={(currency) => currency.code}
          ariaLabel="Allowed currencies"
          sx={drawerFieldValueSx}
        />
        <TextField sx={drawerFieldValueSx} inputProps={{ 'aria-label': 'Reporting currency' }} />
      </ThemeProvider>,
    );
    const text = getComputedStyle(screen.getByRole('combobox', { name: 'Allowed currencies' }));
    const single = getComputedStyle(screen.getByRole('textbox', { name: 'Reporting currency' }));
    // The single field's input is 1.4375em of its own 13px font high (18.6875px); the line height
    // inherited from the root would be 1.4375em of 14px (20.125px), a pixel more.
    expect(single.height).toBe('18.6875px');
    expect(text.height).toBe(single.height);
    expect(text.lineHeight).toBe(single.height);
    expect(text.paddingTop).toBe(single.paddingTop);
    expect(text.paddingBottom).toBe(single.paddingBottom);
  });

  it('shows the text without arrow nor list when read-only', () => {
    const { container } = renderField({ readOnly: true });
    const field = screen.getByRole('combobox', { name: 'Allowed currencies' });
    expect(field.textContent).toBe('EUR, USD');
    expect(container.querySelector('.MuiSelect-icon')).toBeNull();
    fireEvent.mouseDown(field);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('MultiChoiceField open', () => {
  it('lists the chosen values first, checked, then a separator, then the others', () => {
    renderField();
    const listbox = open();
    expect(optionNames(listbox)).toEqual(['EUR Euro', 'USD US dollar', 'CHF Swiss franc', 'GBP Pound sterling', 'JPY Yen']);
    const options = within(listbox).getAllByRole('option');
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'true', 'false', 'false', 'false']);
    expect((within(options[0]).getByRole('checkbox', { hidden: true }) as HTMLInputElement).checked).toBe(true);
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(1);
    expect(listbox.getAttribute('aria-multiselectable')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'Allowed currencies', hidden: true }).getAttribute('aria-expanded')).toBe('true');
  });

  it('is as wide as its rows, never narrower than the field, up to a ceiling', () => {
    renderField();
    open();
    const paper = document.querySelector('.MuiPopover-paper') as HTMLElement;
    expect(paper).toHaveStyle({ width: 'max-content', minWidth: '240px', maxWidth: '420px' });
  });

  it('sizes a windowed list on its longest label, as it draws only some of its rows', () => {
    renderField({ windowed: true });
    open();
    const paper = document.querySelector('.MuiPopover-paper') as HTMLElement;
    // The longest label ("GBP Pound sterling", 18 characters) sets the width: jsdom reads
    // calc(18ch + 72px) with a character 8px wide.
    expect(getComputedStyle(paper).width).toBe('216px');
    expect(paper).toHaveStyle({ minWidth: '240px', maxWidth: '420px' });
  });

  it('puts the search field in the focus', () => {
    renderField();
    open();
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Search' }));
  });

  it('checks and unchecks without closing, one change per tick', () => {
    const { onChange } = renderField();
    const listbox = open();
    fireEvent.click(within(listbox).getByRole('option', { name: /GBP/ }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].map((c: Currency) => c.code)).toEqual(['EUR', 'USD', 'GBP']);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.click(within(listbox).getByRole('option', { name: /USD/ }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].map((c: Currency) => c.code)).toEqual(['EUR']);
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('keeps the rows in place while ticking', () => {
    function Controlled() {
      const [value, setValue] = React.useState<Currency[]>([byCode('EUR')]);
      return (
        <ThemeProvider theme={createAppTheme('light')}>
          <MultiChoiceField<Currency>
            options={CURRENCIES}
            value={value}
            onChange={setValue}
            getOptionLabel={(currency) => currency.code}
            isOptionEqualToValue={(a, b) => a.code === b.code}
            ariaLabel="Allowed currencies"
          />
        </ThemeProvider>
      );
    }
    render(<Controlled />);
    const listbox = open();
    fireEvent.click(within(listbox).getByRole('option', { name: 'JPY' }));
    fireEvent.click(within(listbox).getByRole('option', { name: 'EUR' }));
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['EUR', 'CHF', 'GBP', 'JPY', 'USD']);
    expect(screen.getByRole('combobox', { name: 'Allowed currencies', hidden: true }).textContent).toBe('JPY');
  });

  it('filters the list with the search text, the chosen values included', () => {
    renderField();
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'us' } });
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['USD US dollar']);
  });

  it('keeps the chosen values on top when the options do not hold them', () => {
    renderField({ options: [byCode('CHF'), byCode('JPY')] });
    expect(optionNames(open())).toEqual(['EUR Euro', 'USD US dollar', 'CHF Swiss franc', 'JPY Yen']);
  });

  it('shows a locked value checked and inactive, with its reason', () => {
    const { onChange } = renderField({
      getOptionDisabled: (currency) => currency.code === 'EUR',
      getOptionNote: (currency) => (currency.code === 'EUR' ? 'Reporting currency' : undefined),
    });
    const listbox = open();
    const locked = within(listbox).getByRole('option', { name: /EUR/ });
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    expect(locked.getAttribute('aria-selected')).toBe('true');
    expect(locked).toHaveTextContent('Reporting currency');
    fireEvent.click(locked);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the reason of a choice that cannot be ticked on hover and under the arrows, its label read inactive', async () => {
    const { onChange } = renderField({
      getOptionDisabled: (currency) => currency.code === 'JPY',
      getOptionHint: (currency) => (currency.code === 'JPY' ? 'Not offered in this workspace' : null),
    });
    const listbox = open();
    const inactive = within(listbox).getByRole('option', { name: /JPY/ });
    expect(inactive).toHaveAttribute('aria-disabled', 'true');
    expect(getComputedStyle(inactive).pointerEvents).not.toBe('none');
    expect(getComputedStyle(within(inactive).getByText('JPY Yen')).color).not.toBe(getComputedStyle(within(listbox).getByText('CHF Swiss franc')).color);
    fireEvent.mouseOver(inactive);
    expect(await screen.findByRole('tooltip', {}, { timeout: 2000 })).toHaveTextContent('Not offered in this workspace');
    fireEvent.click(inactive);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stops the arrows on a choice that cannot be ticked when it has a reason, and shows it at once', async () => {
    const { onChange } = renderField({
      getOptionDisabled: (currency) => currency.code === 'JPY',
      getOptionHint: (currency) => (currency.code === 'JPY' ? 'Not offered in this workspace' : null),
    });
    open();
    const search = screen.getAllByRole('combobox').find((element) => element.tagName === 'INPUT') as HTMLElement;
    const highlighted = () => document.getElementById(String(search.getAttribute('aria-activedescendant')))?.textContent ?? '';
    // EUR and USD (chosen), then CHF, GBP, JPY.
    for (let i = 0; i < 5 && !highlighted().includes('JPY'); i += 1) fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(highlighted()).toContain('JPY');
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Not offered in this workspace');
    fireEvent.keyDown(search, { key: ' ' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });

  // jsdom lays nothing out: this reads what the row declares, which keeps the label and its note
  // apart at any width (the note goes under a label that leaves it no room on its line).
  it('lets a row with a note wrap its note under its label rather than draw one over the other', () => {
    renderField({ getOptionNote: (currency) => (currency.code === 'EUR' ? 'Reporting currency' : undefined) });
    const listbox = open();
    const note = within(within(listbox).getByRole('option', { name: /EUR/ })).getByText('Reporting currency');
    const row = getComputedStyle(note.parentElement!);
    const label = getComputedStyle(note.previousElementSibling!);
    expect({
      row: [row.display, row.flexWrap, row.minWidth],
      label: [label.flexGrow, label.minWidth, label.overflowWrap],
      note: [getComputedStyle(note).flexShrink, getComputedStyle(note).minWidth],
    }).toEqual({ row: ['flex', 'wrap', '0px'], label: ['1', '0px', 'anywhere'], note: ['1', '0px'] });
    // A row without a note keeps its single line.
    expect(within(within(listbox).getByRole('option', { name: /USD/ })).getByText(/USD/).parentElement).toHaveAttribute('role', 'option');
  });

  it('shows a row held anyway ticked, inactive and first, and never sends it', () => {
    const { onChange } = renderField({
      value: [byCode('USD')],
      getOptionImplied: (currency) => currency.code === 'GBP',
      getOptionNote: (currency) => (currency.code === 'GBP' ? 'Always allowed' : undefined),
    });
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('USD');
    const listbox = open();
    expect(optionNames(listbox).slice(0, 2)).toEqual(['USD US dollar', 'GBP Pound sterlingAlways allowed']);
    const held = within(listbox).getByRole('option', { name: /GBP/ });
    expect(held).toHaveAttribute('aria-selected', 'true');
    expect(held).toHaveAttribute('aria-disabled', 'true');
    expect((within(held).getByRole('checkbox', { hidden: true }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(held);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(listbox).getByRole('option', { name: /EUR/ }));
    expect(onChange.mock.calls[0][0].map((c: Currency) => c.code)).toEqual(['USD', 'EUR']);
  });

  it('lists a row marked first above the chosen values, set apart, ticked or not', () => {
    renderField({ getOptionFirst: (currency) => currency.code === 'JPY' });
    const listbox = open();
    expect(optionNames(listbox)).toEqual(['JPY Yen', 'EUR Euro', 'USD US dollar', 'CHF Swiss franc', 'GBP Pound sterling']);
    expect(within(listbox).getByRole('option', { name: /JPY/ })).toHaveAttribute('aria-selected', 'false');
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(2);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'eu' } });
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['EUR Euro']);
  });

  it('ticks with the keyboard and closes on Escape, back on the field', async () => {
    const { onChange } = renderField();
    const field = screen.getByRole('combobox', { name: 'Allowed currencies' });
    open();
    const search = screen.getByRole('combobox', { name: 'Search' });
    // The list opens on the first chosen value; the arrows move from there.
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: ' ' });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].map((c: Currency) => c.code)).toEqual(['EUR']);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].map((c: Currency) => c.code)).toEqual(['EUR', 'USD', 'CHF']);
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it('types a space in the search unless an option was reached with the arrows', () => {
    const { onChange } = renderField();
    open();
    const search = screen.getByRole('combobox', { name: 'Search' }) as HTMLInputElement;
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.change(search, { target: { value: 'us' } });
    fireEvent.keyDown(search, { key: ' ' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('leaves the list on Tab', () => {
    renderField();
    open();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Tab' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('offers "All" and "None" under the list only to a field that asks for them, and lets Tab reach them', () => {
    const onChooseAll = vi.fn();
    const onChooseNone = vi.fn();
    const { unmount } = renderField();
    open();
    expect(screen.queryByRole('button', { name: 'None' })).toBeNull();
    unmount();
    const { onChange } = renderField({ onChooseAll, onChooseNone });
    open();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Tab' });
    // The list that scrolls is no stop on the way.
    expect(screen.getByRole('listbox')).toHaveAttribute('tabindex', '-1');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    expect(onChooseAll).toHaveBeenCalledTimes(1);
    expect(onChooseNone).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'eur' } });
    expect(screen.queryByRole('button', { name: 'All' })).toBeNull();
  });

  it('never drops a value on Backspace in an empty search', () => {
    const { onChange } = renderField();
    open();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Backspace' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers to add the typed text when the field takes new values', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<string>
          options={[]}
          value={['backend']}
          onChange={onChange}
          getOptionLabel={(label) => label}
          createOption={(text) => text}
          ariaLabel="Labels"
        />
      </ThemeProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Labels' }));
    const search = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'urgent' } });
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['Add “urgent”']);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(['backend', 'urgent']);
    fireEvent.change(search, { target: { value: 'backend' } });
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['backend']);
  });

  it('ticks and unticks plain string options with the pointer', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<string>
          options={['planned', 'in_progress', 'done']}
          value={['planned', 'in_progress']}
          onChange={onChange}
          getOptionLabel={(status) => status}
          ariaLabel="Statuses"
        />
      </ThemeProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Statuses' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'planned' }));
    expect(onChange).toHaveBeenLastCalledWith(['in_progress']);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'done' }));
    expect(onChange).toHaveBeenLastCalledWith(['planned', 'in_progress', 'done']);
  });

  it('never ticks an inactive plain string option, nor unticks a locked one', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<string>
          options={['planned', 'in_progress', 'done']}
          value={['planned']}
          onChange={onChange}
          getOptionLabel={(status) => status}
          getOptionDisabled={(status) => status !== 'in_progress'}
          ariaLabel="Statuses"
        />
      </ThemeProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Statuses' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'done' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'planned' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'in_progress' }));
    expect(onChange).toHaveBeenLastCalledWith(['planned', 'in_progress']);
  });

  it('closes when the person clicks outside', async () => {
    renderField();
    open();
    const backdrop = document.querySelector('.MuiBackdrop-root') as HTMLElement;
    await act(async () => {
      fireEvent.click(backdrop);
    });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('MultiChoiceField where nothing chosen means every value', () => {
  function Controlled({ initial = [] as Currency[], onChange = vi.fn() }: { initial?: Currency[]; onChange?: (value: Currency[]) => void }) {
    const [value, setValue] = React.useState<Currency[]>(initial);
    return (
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Currency>
          options={CURRENCIES}
          value={value}
          onChange={(next) => { onChange(next); setValue(next); }}
          getOptionLabel={(currency) => currency.code}
          isOptionEqualToValue={(a, b) => a.code === b.code}
          allLabel="All currencies"
          ariaLabel="Currencies"
        />
      </ThemeProvider>
    );
  }
  const field = () => screen.getByRole('combobox', { name: 'Currencies', hidden: true });

  it('reads the all text when empty, in the normal text colour', () => {
    render(<Controlled />);
    expect(field().textContent).toBe('All currencies');
    const text = within(field()).getByText('All currencies');
    expect(getComputedStyle(text).color).not.toBe(getComputedStyle(within(renderPlaceholder()).getByText('Pick')).color);
  });

  it('leads the list with the all row, ticked and inactive while nothing is chosen', () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    fireEvent.mouseDown(field());
    const listbox = screen.getByRole('listbox');
    expect(optionNames(listbox)).toEqual(['All currencies', 'CHF', 'EUR', 'GBP', 'JPY', 'USD']);
    const all = within(listbox).getByRole('option', { name: 'All currencies' });
    expect(all).toHaveAttribute('aria-selected', 'true');
    expect(all).toHaveAttribute('aria-disabled', 'true');
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(1);
    fireEvent.click(all);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('narrows to a value ticked, back to all when the last one is unticked', () => {
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);
    fireEvent.mouseDown(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'GBP' }));
    expect(onChange.mock.calls[0][0].map((c: Currency) => c.code)).toEqual(['GBP']);
    const all = within(screen.getByRole('listbox')).getByRole('option', { name: 'All currencies' });
    expect(all).toHaveAttribute('aria-selected', 'false');
    expect(all).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'GBP' }));
    expect(onChange.mock.calls[1][0]).toEqual([]);
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'All currencies' })).toHaveAttribute('aria-selected', 'true');
  });

  it('clears the value when the all row is ticked', () => {
    const onChange = vi.fn();
    render(<Controlled initial={[byCode('EUR'), byCode('USD')]} onChange={onChange} />);
    expect(field().textContent).toBe('EUR, USD');
    fireEvent.mouseDown(field());
    const listbox = screen.getByRole('listbox');
    expect(optionNames(listbox)).toEqual(['All currencies', 'EUR', 'USD', 'CHF', 'GBP', 'JPY']);
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(2);
    fireEvent.click(within(listbox).getByRole('option', { name: 'All currencies' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    expect(field().textContent).toBe('All currencies');
  });

  it('hides the all row from a search that does not match it', () => {
    render(<Controlled />);
    fireEvent.mouseDown(field());
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'eu' } });
    expect(optionNames(screen.getByRole('listbox'))).toEqual(['EUR']);
  });
});

function renderPlaceholder() {
  const { container } = render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MultiChoiceField<Currency> options={CURRENCIES} value={[]} onChange={() => undefined} getOptionLabel={(c) => c.code} placeholder="Pick" ariaLabel="Other" />
    </ThemeProvider>,
  );
  return container;
}

describe('MultiChoiceField where everything ticked means every value', () => {
  it('reads the all text when every option is chosen, the names otherwise', () => {
    const { rerender } = renderField({ value: [...CURRENCIES], allChosenLabel: 'All currencies' });
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('All currencies');
    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Currency>
          options={CURRENCIES}
          value={CURRENCIES.slice(0, 4)}
          onChange={() => undefined}
          getOptionLabel={(currency) => currency.code}
          isOptionEqualToValue={(a, b) => a.code === b.code}
          allChosenLabel="All currencies"
          ariaLabel="Allowed currencies"
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('CHF, EUR, GBP, JPY');
  });

  it('reads the names when the value is not exactly the options', () => {
    const { rerender } = renderField({ value: [...CURRENCIES, byCode('CHF')], allChosenLabel: 'All currencies' });
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('CHF, EUR, GBP, JPY, USD, CHF');
    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Currency>
          options={CURRENCIES.slice(0, 4)}
          value={[...CURRENCIES]}
          onChange={() => undefined}
          getOptionLabel={(currency) => currency.code}
          isOptionEqualToValue={(a, b) => a.code === b.code}
          allChosenLabel="All currencies"
          ariaLabel="Allowed currencies"
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Allowed currencies' }).textContent).toBe('CHF, EUR, GBP, JPY, USD');
  });

  it('keeps every box ticked in the list, and a tick removes one value', () => {
    const { onChange } = renderField({ value: [...CURRENCIES], allChosenLabel: 'All currencies' });
    const listbox = open();
    expect(within(listbox).getAllByRole('option').every((option) => option.getAttribute('aria-selected') === 'true')).toBe(true);
    fireEvent.click(within(listbox).getByRole('option', { name: /GBP/ }));
    expect(onChange.mock.calls[0][0].map((c: Currency) => c.code)).toEqual(['CHF', 'EUR', 'JPY', 'USD']);
  });
});

describe('MultiChoiceField windowed', () => {
  type Line = { id: string; label: string };
  const LINES: Line[] = Array.from({ length: 2000 }, (_, i) => ({ id: `l-${i}`, label: `Line ${String(i).padStart(4, '0')}` }));

  function renderLines(props: Partial<React.ComponentProps<typeof MultiChoiceField<Line>>> = {}) {
    const onChange = vi.fn();
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Line>
          options={LINES}
          value={[]}
          onChange={onChange}
          getOptionLabel={(line) => line.label}
          getOptionKey={(line) => line.id}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          ariaLabel="Lines"
          windowed
          {...props}
        />
      </ThemeProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Lines' }));
    return { onChange, listbox: screen.getByRole('listbox') };
  }

  it('draws only the rows in view of 2,000 rows, the height of the others kept', async () => {
    const { listbox } = renderLines();
    const drawn = within(listbox).getAllByRole('option');
    expect(drawn.length).toBeGreaterThan(10);
    expect(drawn.length).toBeLessThan(100);
    expect(drawn[0].textContent).toBe('Line 0000');
    expect(drawn[0]).not.toHaveAttribute('title');
    fireEvent.mouseOver(drawn[0]);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Line 0000');
    fireEvent.mouseLeave(drawn[0]);
    const spacer = listbox.querySelector('li[aria-hidden]') as HTMLElement;
    expect(spacer.style.height).toBe(`${(LINES.length - drawn.length) * WINDOW_ROW_HEIGHT}px`);
    Object.defineProperty(listbox, 'scrollTop', { value: 1500 * WINDOW_ROW_HEIGHT, configurable: true });
    fireEvent.scroll(listbox);
    const moved = within(listbox).getAllByRole('option').map((option) => option.textContent);
    expect(moved).toContain('Line 1500');
    expect(moved).not.toContain('Line 0100');
    expect(moved[0]).toBe('Line 0000');
    expect(moved[moved.length - 1]).toBe('Line 1999');
  });

  it('keeps the highlighted row drawn: arrows past the window, Page down, End, Home', () => {
    renderLines();
    const search = screen.getByRole('combobox', { name: 'Search' });
    const highlighted = () => {
      const id = search.getAttribute('aria-activedescendant');
      return id ? document.getElementById(id)?.textContent : null;
    };
    for (let i = 0; i < 60; i += 1) fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(highlighted()).toBe('Line 0059');
    fireEvent.keyDown(search, { key: 'PageDown' });
    expect(highlighted()).toBe('Line 0064');
    fireEvent.keyDown(search, { key: 'End' });
    expect(highlighted()).toBe('Line 1999');
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(highlighted()).toBe('Line 1998');
    fireEvent.keyDown(search, { key: 'Home' });
    expect(highlighted()).toBe('Line 0000');
    expect(within(screen.getByRole('listbox')).getAllByRole('option').length).toBeLessThan(100);
  }, 20_000);

  it('moves the highlight without drawing every row again', () => {
    const renderOption = vi.fn((line: Line) => line.label);
    renderLines({ renderOption });
    const search = screen.getByRole('combobox', { name: 'Search' });
    const before = renderOption.mock.calls.length;
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'End' });
    expect(renderOption.mock.calls.length).toBe(before);
  });

  const highlightedIn = (search: HTMLElement) => () => {
    const id = search.getAttribute('aria-activedescendant');
    return id ? document.getElementById(id)?.textContent : null;
  };

  it('reaches the first and the last row with Home and End under an inactive all row', () => {
    renderLines({ allLabel: 'All lines' });
    const search = screen.getByRole('combobox', { name: 'Search' });
    const highlighted = highlightedIn(search);
    fireEvent.keyDown(search, { key: 'End' });
    expect(highlighted()).toBe('Line 1999');
    fireEvent.keyDown(search, { key: 'Home' });
    expect(highlighted()).toBe('Line 0000');
    fireEvent.keyDown(search, { key: 'PageDown' });
    expect(highlighted()).toBe('Line 0005');
    fireEvent.keyDown(search, { key: 'End' });
    fireEvent.keyDown(search, { key: 'PageUp' });
    expect(highlighted()).toBe('Line 1994');
    fireEvent.keyDown(search, { key: 'Home' });
    expect(highlighted()).toBe('Line 0000');
    expect(within(screen.getByRole('listbox')).getAllByRole('option').length).toBeLessThan(100);
  });

  it('reaches the all row with Home once it can be ticked', () => {
    const { onChange } = renderLines({ allLabel: 'All lines', value: [LINES[3]] });
    const search = screen.getByRole('combobox', { name: 'Search' });
    const highlighted = highlightedIn(search);
    fireEvent.keyDown(search, { key: 'End' });
    expect(highlighted()).toBe('Line 1999');
    fireEvent.keyDown(search, { key: 'Home' });
    expect(highlighted()).toBe('All lines');
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('opens again on the top of the list after End and Escape', () => {
    renderLines({ allLabel: 'All lines' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'End' });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search' }), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Lines' }));
    const drawn = within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);
    expect(drawn).toContain('Line 0010');
    expect(drawn).not.toContain('Line 1990');
  });

  it('tells a screen reader the size of the list and the place of each drawn row', () => {
    const { listbox } = renderLines({ allLabel: 'All lines' });
    const drawn = within(listbox).getAllByRole('option');
    expect(drawn[0]).toHaveAttribute('aria-setsize', '2001');
    expect(drawn[0]).toHaveAttribute('aria-posinset', '1');
    expect(drawn[1]).toHaveAttribute('aria-posinset', '2');
    expect(drawn[drawn.length - 1]).toHaveAttribute('aria-posinset', '2001');
  });

  it('scrolls a row reached with the arrows into view below the list padding', () => {
    const { listbox } = renderLines();
    let scrolled = 0;
    Object.defineProperty(listbox, 'scrollTop', { get: () => scrolled, set: (next: number) => { scrolled = next; }, configurable: true });
    const search = screen.getByRole('combobox', { name: 'Search' });
    // jsdom measures no height: the list assumes 800 px. Row 30 ends 4 px (the padding) + 31 rows down.
    for (let i = 0; i < 31; i += 1) fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(highlightedIn(search)()).toBe('Line 0030');
    expect(scrolled).toBe(4 + 31 * WINDOW_ROW_HEIGHT - 800);
  });

  it('shortens the list with the search, and ticks a row found', () => {
    const { onChange } = renderLines();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'Line 1234' } });
    const listbox = screen.getByRole('listbox');
    expect(optionNames(listbox)).toEqual(['Line 1234']);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Line 1234' }));
    expect(onChange).toHaveBeenCalledWith([LINES[1234]]);
  });

  it('counts the separators and the group headers in the height of the rows left out', () => {
    const { listbox } = renderLines({
      value: [LINES[0]],
      allLabel: 'All lines',
      groupBy: (line) => (Number(line.id.slice(2)) < 1000 ? 'First thousand' : 'Second thousand'),
    });
    // All, the chosen line, then the others under two headers; the window ends far before the second header.
    const drawn = within(listbox).getAllByRole('option').map((option) => option.textContent);
    expect(drawn.slice(0, 3)).toEqual(['All lines', 'Line 0000', 'Line 0001']);
    expect(within(listbox).getByText('First thousand')).toBeTruthy();
    expect(within(listbox).queryByText('Second thousand')).toBeNull();
    expect(listbox.querySelectorAll('[data-multi-choice-separator]')).toHaveLength(2);
    const after = Array.from(listbox.querySelectorAll('li[aria-hidden]')).pop() as HTMLElement;
    // The rows left out between the window and the last row (2,001 listed, All included), and one header.
    const listed = within(listbox).getAllByRole('option').length;
    expect(after.style.height).toBe(`${(2001 - listed) * WINDOW_ROW_HEIGHT + 24}px`);
  });
});

describe('MultiChoiceField in a filter bar', () => {
  it('takes the text size and the height of a filter select next to it', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MultiChoiceField<Currency>
          options={CURRENCIES}
          value={[byCode('EUR')]}
          onChange={() => undefined}
          getOptionLabel={(currency) => currency.code}
          ariaLabel="Currencies"
          size="small"
          sx={reportFilterSelectSx}
        />
        <TextField select size="small" value="eur" sx={reportFilterSelectSx} SelectProps={{ SelectDisplayProps: { 'aria-label': 'Reporting currency' } as React.HTMLAttributes<HTMLDivElement> }}>
          <MenuItem value="eur">EUR</MenuItem>
        </TextField>
      </ThemeProvider>,
    );
    const multi = getComputedStyle(screen.getByRole('combobox', { name: 'Currencies' }));
    const single = getComputedStyle(screen.getByRole('combobox', { name: 'Reporting currency' }));
    expect(multi.fontSize).toBe(single.fontSize);
    // The single select is 1.4375em high at least, more than its line (1.4em): the field is as high.
    expect(multi.height).toBe(single.minHeight);
    expect(multi.paddingTop).toBe(single.paddingTop);
    expect(multi.paddingBottom).toBe(single.paddingBottom);
  });
});
