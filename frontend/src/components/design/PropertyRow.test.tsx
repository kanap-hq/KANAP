import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { Autocomplete, Checkbox, MenuItem, Select, Switch, TextField } from '@mui/material';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { PropertyRow } from './PropertyRow';

const renderRow = (node: React.ReactElement) => render(<ThemeProvider theme={createAppTheme('light')}>{node}</ThemeProvider>);

describe('PropertyRow hint', () => {
  it('puts the hint in a tooltip beside the label, with no line under the field', async () => {
    renderRow(<PropertyRow label="Reporting currency" hint="Used for reports and totals." required><input aria-label="value" /></PropertyRow>);
    const icon = screen.getByLabelText('Used for reports and totals.');
    expect(icon.parentElement).toHaveTextContent('Reporting currency*');
    expect(screen.queryByText('Used for reports and totals.')).toBeNull();
    fireEvent.mouseOver(icon);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Used for reports and totals.');
  });

  it('shows no icon without a hint', () => {
    renderRow(<PropertyRow label="Allowed currencies"><input aria-label="value" /></PropertyRow>);
    expect(screen.queryByRole('img')).toBeNull();
  });
});

describe('PropertyRow missing', () => {
  it('turns the label red and marks the field invalid while missing, and puts it back after', () => {
    const theme = createAppTheme('light');
    const { rerender } = renderRow(<PropertyRow label="Site" required missing><input aria-label="site" /></PropertyRow>);
    const label = screen.getByText('Site').closest('.kanap-field-label') as HTMLElement;
    expect(label).toHaveAttribute('data-missing');
    expect(label).toHaveStyle({ color: theme.palette.kanap.danger });
    expect(screen.getByRole('textbox', { name: 'site' })).toHaveAttribute('aria-invalid', 'true');
    rerender(<ThemeProvider theme={theme}><PropertyRow label="Site" required><input aria-label="site" /></PropertyRow></ThemeProvider>);
    expect(screen.getByText('Site').closest('.kanap-field-label')).not.toHaveAttribute('data-missing');
    expect(screen.getByRole('textbox', { name: 'site' })).not.toHaveAttribute('aria-invalid');
  });
});

describe('PropertyRow missing signal beyond the colour', () => {
  it('draws an icon with a name and a tooltip after the label and its asterisk, and says why the field is invalid', async () => {
    renderRow(<PropertyRow label="Account" required missing><input aria-label="account" /></PropertyRow>);
    const icon = screen.getByRole('img', { name: 'common:creation.missingMark' });
    const label = screen.getByText('Account').closest('.kanap-field-label') as HTMLElement;
    expect(label).toContainElement(icon);
    expect(label.textContent).toBe('Account*');
    expect(label.lastElementChild).toBe(icon);
    fireEvent.mouseOver(icon);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('common:creation.missingMark');
    const input = screen.getByRole('textbox', { name: 'account' });
    const described = input.getAttribute('aria-describedby');
    expect(described).toBeTruthy();
    expect(document.getElementById(described as string)).toHaveTextContent('common:creation.missingMark');
  });

  it('keeps the description a control already has, and gives everything back once the field is not missing', () => {
    const theme = createAppTheme('light');
    const row = (missing: boolean) => (
      <ThemeProvider theme={theme}>
        <PropertyRow label="Account" required missing={missing}>
          <input aria-label="account" aria-describedby="own-help" />
        </PropertyRow>
      </ThemeProvider>
    );
    const { rerender } = render(<>{row(true)}<p id="own-help">Own help</p></>);
    const tokens = screen.getByRole('textbox', { name: 'account' }).getAttribute('aria-describedby')?.split(' ');
    expect(tokens).toContain('own-help');
    expect(tokens).toHaveLength(2);
    rerender(<>{row(true)}<p id="own-help">Own help</p></>);
    expect(screen.getByRole('textbox', { name: 'account' }).getAttribute('aria-describedby')?.split(' ')).toHaveLength(2);
    rerender(<>{row(false)}<p id="own-help">Own help</p></>);
    const input = screen.getByRole('textbox', { name: 'account' });
    expect(input.getAttribute('aria-describedby')).toBe('own-help');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('img', { name: 'common:creation.missingMark' })).toBeNull();
  });

  it('leaves no aria-describedby on a control that had none, once the field is not missing', () => {
    const theme = createAppTheme('light');
    const { rerender } = renderRow(<PropertyRow label="Site" missing><input aria-label="site" /></PropertyRow>);
    expect(screen.getByRole('textbox', { name: 'site' })).toHaveAttribute('aria-describedby');
    rerender(<ThemeProvider theme={theme}><PropertyRow label="Site"><input aria-label="site" /></PropertyRow></ThemeProvider>);
    expect(screen.getByRole('textbox', { name: 'site' })).not.toHaveAttribute('aria-describedby');
  });
});

describe('PropertyRow names its field', () => {
  const themed = (node: React.ReactNode) => <ThemeProvider theme={createAppTheme('light')}>{node}</ThemeProvider>;

  it('names a plain input after the label', () => {
    renderRow(<PropertyRow label="Host name"><input /></PropertyRow>);
    expect(screen.getByRole('textbox', { name: 'Host name' })).toBeInTheDocument();
  });

  it('names a MUI Select, also one whose aria-labelledby points only to itself', () => {
    renderRow(
      <>
        <PropertyRow label="Category"><Select value="a" variant="standard"><MenuItem value="a">Alpha</MenuItem></Select></PropertyRow>
        <PropertyRow label="Team"><TextField select name="team" value="a" variant="standard"><MenuItem value="a">Alpha</MenuItem></TextField></PropertyRow>
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('Alpha');
    expect(screen.getByRole('combobox', { name: 'Team' })).toHaveTextContent('Alpha');
  });

  it('names an autocomplete', () => {
    renderRow(
      <PropertyRow label="Currency">
        <Autocomplete options={['EUR']} value="EUR" renderInput={(params) => <TextField {...params} variant="standard" />} />
      </PropertyRow>,
    );
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('EUR');
  });

  it('names a multiline field, whose hidden copy does not count', () => {
    renderRow(<PropertyRow label="Notes"><TextField multiline variant="standard" /></PropertyRow>);
    expect(screen.getByRole('textbox', { name: 'Notes' })).toBeInTheDocument();
  });

  it('leaves the asterisk and the missing icon out of the name', () => {
    renderRow(<PropertyRow label="Site" required missing><input /></PropertyRow>);
    expect(screen.getByRole('textbox', { name: 'Site' })).toBeInTheDocument();
  });

  it('keeps the name a control already has', () => {
    renderRow(
      <>
        <PropertyRow label="Row one"><input aria-label="Own aria" /></PropertyRow>
        <PropertyRow label="Row two"><label htmlFor="own-field">Own label</label><input id="own-field" /></PropertyRow>
        <PropertyRow label="Row three"><span id="own-ref">Own ref</span><input aria-labelledby="own-ref" /></PropertyRow>
        {/* A row hides a nested label by CSS: it still names its input in a browser, not in jsdom. */}
        <PropertyRow label="Row four"><TextField label="Own text field" variant="standard" inputProps={{ 'data-testid': 'own-text-field' }} /></PropertyRow>
      </>,
    );
    for (const name of ['Own aria', 'Own label', 'Own ref']) {
      expect(screen.getByRole('textbox', { name })).toBeInTheDocument();
    }
    expect(screen.getByTestId('own-text-field')).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByRole('textbox', { name: 'Own aria' })).not.toHaveAttribute('aria-labelledby');
  });

  it('names the one unnamed control beside a named one, and none of two unnamed ones', () => {
    renderRow(
      <>
        <PropertyRow label="Related to"><input aria-label="Type" /><input data-testid="item" /></PropertyRow>
        <PropertyRow label="Period"><input data-testid="from" /><input data-testid="to" /></PropertyRow>
      </>,
    );
    expect(screen.getByTestId('item')).toHaveAccessibleName('Related to');
    expect(screen.getByTestId('from')).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByTestId('to')).not.toHaveAttribute('aria-labelledby');
  });

  it('takes the name back once a second unnamed control appears, or the control gets its own', () => {
    const row = (second: boolean, ariaLabel?: string) => themed(
      <PropertyRow label="Period"><input data-testid="from" aria-label={ariaLabel} />{second ? <input data-testid="to" /> : null}</PropertyRow>,
    );
    const { rerender } = render(row(false));
    expect(screen.getByTestId('from')).toHaveAccessibleName('Period');
    rerender(row(true));
    expect(screen.getByTestId('from')).not.toHaveAttribute('aria-labelledby');
    rerender(row(false));
    expect(screen.getByTestId('from')).toHaveAccessibleName('Period');
    rerender(row(false, 'Start'));
    expect(screen.getByTestId('from')).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByTestId('from')).toHaveAccessibleName('Start');
  });

  it('does not rename a check box, a switch or a button, and they do not stop the field from being named', () => {
    renderRow(
      <PropertyRow label="Server">
        <Checkbox />
        <Switch />
        <button type="button">Add</button>
        <input type="button" value="Run" />
        <input data-testid="field" />
      </PropertyRow>,
    );
    expect(screen.getByRole('button', { name: 'Add' })).not.toHaveAttribute('aria-labelledby');
    expect(screen.getByRole('button', { name: 'Run' })).not.toHaveAttribute('aria-labelledby');
    screen.getAllByRole('checkbox').forEach((box) => expect(box).not.toHaveAttribute('aria-labelledby'));
    expect(screen.getByTestId('field')).toHaveAccessibleName('Server');
  });

  it('names the switch of a row that holds nothing else to fill, and leaves a check box alone', () => {
    renderRow(<PropertyRow label="Enabled"><Switch /></PropertyRow>);
    expect(screen.getByRole('checkbox')).toHaveAccessibleName('Enabled');
    cleanup();
    renderRow(<PropertyRow label="Enabled"><Checkbox /></PropertyRow>);
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('aria-labelledby');
  });
});
