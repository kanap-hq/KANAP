import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TextField } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import MultiChoiceField from './MultiChoiceField';
import { drawerFieldValueSx } from '../../theme/formSx';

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
