import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import FormattedNumberField from './FormattedNumberField';

function renderField(decimals?: number) {
  const onChange = vi.fn();
  render(<FormattedNumberField value="" onChange={onChange} decimals={decimals} inputProps={{ 'aria-label': 'value' }} />);
  return { input: screen.getByLabelText('value') as HTMLInputElement, onChange };
}

function lastValue(onChange: ReturnType<typeof vi.fn>): unknown {
  const calls = onChange.mock.calls;
  return calls[calls.length - 1]?.[0].target.value;
}

/** A controlled parent that stores what the field sends and hands it back, as the screens do. */
function Host({
  decimals,
  emit,
  seen,
  decimalSeparator,
  initial,
  restAsLocale,
}: {
  decimals?: number;
  emit?: 'number' | 'string';
  seen: unknown[];
  decimalSeparator?: '.' | ',';
  initial?: number | string;
  restAsLocale?: boolean;
}) {
  const [value, setValue] = React.useState<number | string>(initial ?? '');
  return (
    <FormattedNumberField
      value={value}
      decimals={decimals}
      emit={emit}
      decimalSeparator={decimalSeparator}
      restAsLocale={restAsLocale}
      onChange={(event) => {
        const next = event.target.value as unknown as number | string;
        seen.push(next);
        setValue(next);
      }}
      inputProps={{ 'aria-label': 'typed' }}
    />
  );
}

/** Types one character at a time, each keystroke on top of what the input shows. */
function typeChars(text: string, props: { decimals?: number; emit?: 'number' | 'string'; decimalSeparator?: '.' | ','; restAsLocale?: boolean }) {
  const seen: unknown[] = [];
  render(<Host {...props} seen={seen} />);
  const input = screen.getByLabelText('typed') as HTMLInputElement;
  for (const ch of text) fireEvent.change(input, { target: { value: input.value + ch } });
  return { input, seen, last: seen[seen.length - 1] };
}

describe('FormattedNumberField', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('keeps two decimals by default, as the budget amounts do', () => {
    const { input, onChange } = renderField();
    fireEvent.change(input, { target: { value: '1234.5678' } });
    expect(input.value).toBe('1 234.56');
    expect(lastValue(onChange)).toBe(1234.56);
  });

  it('keeps as many decimals as asked', () => {
    const { input, onChange } = renderField(6);
    fireEvent.change(input, { target: { value: '19,08333333' } });
    fireEvent.blur(input);
    expect(input.value).toBe('19.083333');
    expect(lastValue(onChange)).toBe(19.083333);
  });

  it('drops the decimals when asked for none', () => {
    const { input, onChange } = renderField(0);
    fireEvent.change(input, { target: { value: '12.9' } });
    expect(input.value).toBe('12');
    expect(lastValue(onChange)).toBe(12);
  });

  describe('typed character by character', () => {
    it('1.5 with 3 decimals', () => {
      const { input, last, seen } = typeChars('1.5', { decimals: 3, emit: 'string' });
      expect(input.value).toBe('1.5');
      expect(seen).toEqual(['1', '1', '1.5']);
      expect(last).toBe('1.5');
    });

    it('400.25 with 4 decimals', () => {
      const first = typeChars('400.25', { decimals: 4, emit: 'string' });
      expect(first.input.value).toBe('400.25');
      expect(first.last).toBe('400.25');
    });

    it('0.05 with 4 decimals keeps the zeros', () => {
      const { input, seen, last } = typeChars('0.05', { decimals: 4, emit: 'string' });
      expect(input.value).toBe('0.05');
      expect(seen).toEqual(['0', '0', '0.0', '0.05']);
      expect(last).toBe('0.05');
    });

    it('19.083333 with 6 decimals, and a seventh decimal is dropped', () => {
      const { input, last } = typeChars('19.0833339', { decimals: 6, emit: 'string' });
      expect(input.value).toBe('19.083333');
      expect(last).toBe('19.083333');
    });

    it('1234.56 with 2 decimals and a number parent (the budget amounts)', () => {
      const { input, last } = typeChars('1234.56', {});
      expect(input.value).toBe('1 234.56');
      expect(last).toBe(1234.56);
    });

    it('-400.5 keeps the minus sign', () => {
      const text = typeChars('-400.5', { decimals: 4, emit: 'string' });
      expect(text.input.value).toBe('-400.5');
      expect(text.seen[0]).toBe('');
      expect(text.last).toBe('-400.5');
    });

    it('-400.5 with a number parent', () => {
      const { input, last } = typeChars('-400.5', { decimals: 4 });
      expect(input.value).toBe('-400.5');
      expect(last).toBe(-400.5);
    });

    it('a comma is read as the decimal point', () => {
      const { input, last } = typeChars('19,5', { decimals: 6, emit: 'string' });
      // As typed while it may still become 19,500; in the field's form once it is left.
      expect(input.value).toBe('19,5');
      fireEvent.blur(input);
      expect(input.value).toBe('19.5');
      expect(last).toBe('19.5');
    });

    it('shows a comma when that is the decimal mark, and still emits a point', () => {
      const { input, last } = typeChars('12,5', { decimals: 3, emit: 'string', decimalSeparator: ',' });
      expect(input.value).toBe('12,5');
      expect(last).toBe('12.5');
    });

    it('in French, typing 12,5 emits 12.5 with the language mark', async () => {
      await i18n.changeLanguage('fr');
      const { input, last } = typeChars('12,5', {});
      expect(input.value).toBe('12,5');
      expect(last).toBe(12.5);
    });

    it('does not rewrite 400.10 when the parent hands back the same value', () => {
      const asString = typeChars('400.10', { decimals: 4, emit: 'string' });
      expect(asString.input.value).toBe('400.10');
      expect(asString.last).toBe('400.10');
    });

    it('does not rewrite 400.10 with a number parent either', () => {
      const { input, last } = typeChars('400.10', { decimals: 4 });
      expect(input.value).toBe('400.10');
      expect(last).toBe(400.1);
    });

    it('groups thousands while typing and a pasted value too', () => {
      const { input, last } = typeChars('12345.5', { decimals: 4, emit: 'string' });
      expect(input.value).toBe('12 345.5');
      expect(last).toBe('12345.5');
      fireEvent.change(input, { target: { value: '1.5' } });
      expect(input.value).toBe('1.5');
    });
  });

  it('shows 1 234,50 for 1234.50 in French, German and Spanish, and 1 234.50 in English', async () => {
    for (const locale of ['fr', 'de', 'es'] as const) {
      await i18n.changeLanguage(locale);
      const view = render(<FormattedNumberField value="1234.50" onChange={() => {}} inputProps={{ 'aria-label': 'amount' }} />);
      expect(screen.getByLabelText('amount')).toHaveValue('1 234,50');
      view.unmount();
    }
    await i18n.changeLanguage('en');
    render(<FormattedNumberField value="1234.50" onChange={() => {}} inputProps={{ 'aria-label': 'amount' }} />);
    expect(screen.getByLabelText('amount')).toHaveValue('1 234.50');
  });

  it('an explicit decimal mark wins over the language', async () => {
    await i18n.changeLanguage('fr');
    render(<FormattedNumberField value="1234.50" decimalSeparator="." onChange={() => {}} inputProps={{ 'aria-label': 'forced' }} />);
    expect(screen.getByLabelText('forced')).toHaveValue('1 234.50');
  });

  it('shows a new value from the parent', () => {
    function Parent() {
      const [value, setValue] = React.useState<string>('20');
      return (
        <>
          <FormattedNumberField value={value} emit="string" onChange={(e) => setValue(String(e.target.value))} inputProps={{ 'aria-label': 'f' }} />
          <button type="button" onClick={() => setValue('18.5')}>reset</button>
        </>
      );
    }
    render(<Parent />);
    const input = screen.getByLabelText('f') as HTMLInputElement;
    expect(input.value).toBe('20');
    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(input.value).toBe('18.5');
  });

  describe('restAsLocale, the amount read at a glance (the budget annual amount)', () => {
    it('reads at rest as the language writes amounts: 18,000 in English, 18.000 in German and Spanish, 18 000 in French', async () => {
      const rests: Array<[string, string]> = [
        ['en', '18,000'],
        ['de', '18.000'],
        ['es', '18.000'],
        ['fr', '18 000'],
      ];
      for (const [locale, expected] of rests) {
        await i18n.changeLanguage(locale);
        const view = render(<Host initial={18000} restAsLocale seen={[]} />);
        expect(screen.getByLabelText('typed')).toHaveValue(expected);
        view.unmount();
      }
    });

    it('keeps the decimals it has: 1,234.5 in English, 1 234,5 in French', async () => {
      const en = render(<Host initial={1234.5} restAsLocale seen={[]} />);
      expect(screen.getByLabelText('typed')).toHaveValue('1,234.5');
      en.unmount();
      await i18n.changeLanguage('fr');
      render(<Host initial={1234.5} restAsLocale seen={[]} />);
      expect(screen.getByLabelText('typed')).toHaveValue('1 234,5');
    });

    it('on focus it goes back to the input form, on blur back to the language, and sends nothing', () => {
      const seen: unknown[] = [];
      render(<Host initial={18000} restAsLocale seen={seen} />);
      const input = screen.getByLabelText('typed') as HTMLInputElement;
      expect(input.value).toBe('18,000');
      fireEvent.focus(input);
      expect(input.value).toBe('18 000');
      fireEvent.blur(input);
      expect(input.value).toBe('18,000');
      expect(seen).toEqual([]);
    });

    it('keeps the whole amount selected when Tab reaches it, and leaves the caret of a click alone', () => {
      render(<Host initial={18000} restAsLocale seen={[]} />);
      const input = screen.getByLabelText('typed') as HTMLInputElement;
      input.setSelectionRange(0, input.value.length);
      fireEvent.focus(input);
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['18 000', 0, 6]);
      fireEvent.blur(input);
      input.setSelectionRange(2, 2);
      fireEvent.focus(input);
      expect(input.selectionStart).toBe(input.selectionEnd);
    });

    it('the German rest 18.000 never becomes eighteen: focus shows the input form, blur the rest, nothing sent', async () => {
      await i18n.changeLanguage('de');
      const seen: unknown[] = [];
      render(<Host initial={18000} restAsLocale seen={seen} />);
      const input = screen.getByLabelText('typed') as HTMLInputElement;
      expect(input.value).toBe('18.000');
      fireEvent.focus(input);
      expect(input.value).toBe('18 000');
      fireEvent.blur(input);
      expect(input.value).toBe('18.000');
      expect(seen).toEqual([]);
    });

    it('typing keeps the input form and the value it sends, character by character', () => {
      const { input, seen, last } = typeChars('1234.56', { restAsLocale: true });
      expect(input.value).toBe('1 234.56');
      expect(seen).toEqual([1, 12, 123, 1234, 1234, 1234.5, 1234.56]);
      expect(last).toBe(1234.56);
    });

    it('blurring after typing shows the rest in the language, with no extra value sent', () => {
      const { input, seen, last } = typeChars('18500.50', { restAsLocale: true });
      expect(input.value).toBe('18 500.50');
      expect(last).toBe(18500.5);
      fireEvent.blur(input);
      expect(input.value).toBe('18,500.5');
      expect(seen).toHaveLength(8);
    });

    it('a minus survives typing and the rest', () => {
      const { input, last } = typeChars('-400.5', { decimals: 4, restAsLocale: true });
      expect(input.value).toBe('-400.5');
      expect(last).toBe(-400.5);
      fireEvent.blur(input);
      expect(input.value).toBe('-400.5');
    });

    it('without the option the field keeps the input form at every moment', () => {
      const seen: unknown[] = [];
      render(<Host initial={18000} seen={seen} />);
      const input = screen.getByLabelText('typed') as HTMLInputElement;
      expect(input.value).toBe('18 000');
      fireEvent.focus(input);
      expect(input.value).toBe('18 000');
      fireEvent.blur(input);
      expect(input.value).toBe('18 000');
      expect(seen).toEqual([]);
    });
  });

  describe('an amount written as the application writes it', () => {
    const typed: Array<[string, string, number]> = [
      ['en', '12,500', 12500], ['en', '1,250,000', 1250000], ['en', '12500.50', 12500.5], ['en', '1,250.75', 1250.75],
      ['fr', '12.500', 12500], ['fr', '1.250.000', 1250000], ['fr', '12 500,50', 12500.5], ['fr', '12.5', 12.5],
      ['de', '350.000', 350000], ['de', '1.250,75', 1250.75], ['es', '350.000', 350000], ['es', '12.5', 12.5],
    ];
    it.each(typed)('%s: %s typed key by key gives %d', async (locale, text, expected) => {
      await i18n.changeLanguage(locale);
      const { input, last } = typeChars(text, { restAsLocale: true });
      expect(last).toBe(expected);
      fireEvent.blur(input);
      expect(input).not.toHaveAttribute('aria-invalid', 'true');
    });

    it('takes a pasted amount with its currency', async () => {
      await i18n.changeLanguage('fr');
      const { input, onChange } = renderField();
      for (const text of ['650 000 €', '650000 EUR', 'EUR 650.000']) {
        fireEvent.change(input, { target: { value: text } });
        expect(lastValue(onChange)).toBe(650000);
      }
    });
  });

  it.each(['12k', 'abc', '1.250.0'])('never cuts or clears on %s: the value held comes back, and the text is named', async (text) => {
    await i18n.changeLanguage('fr');
    const seen: unknown[] = [];
    render(<Host initial={45000} seen={seen} restAsLocale />);
    const input = screen.getByLabelText('typed') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: text.slice(0, 2) } });
    fireEvent.change(input, { target: { value: text } });
    expect(seen[seen.length - 1]).toBe(45000);
    fireEvent.blur(input);
    expect(input.value.replace(/\s/g, ' ')).toBe('45 000');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText((shown) => shown.includes(text))).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '46' } });
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });
});
