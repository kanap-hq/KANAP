import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Translate } from '../../lib/audit/auditLogLabels';
import { auditFields, sortAuditFields } from '../../lib/audit/auditLogValues';
import { AuditFieldsTable, AuditValueCell } from './AuditFieldsTable';

describe('AuditFieldsTable', () => {
  it('names the freeze an update changed in rows of one value, ahead of the change', () => {
    const t = i18n.getFixedT('fr', 'admin') as unknown as Translate;
    const fields = sortAuditFields(auditFields({
      action: 'update',
      table_name: 'freeze_states',
      before_json: { budget_year: 2029, scope: 'opex', column: 'budget', is_frozen: true },
      after_json: { budget_year: 2029, scope: 'opex', column: 'budget', is_frozen: false },
    }), t, 'fr');
    render(<AuditFieldsTable fields={fields} t={t} context={{ locale: 'fr', t, table: 'freeze_states' }} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Année budgétaire', '2029'],
      ['Portée', 'OPEX'],
      ['Colonne', 'Budget'],
      ['Gelé', 'Oui', 'Non'],
    ]);
    // One value across the two columns of the change.
    expect(within(rows[0]).getAllByRole('cell')[1]).toHaveAttribute('colspan', '2');
  });

  it('reads a restore as a change: before and after of the fields it changed', () => {
    const t = i18n.getFixedT('fr', 'admin') as unknown as Translate;
    const fields = sortAuditFields(auditFields({
      action: 'restored',
      table_name: 'tenants',
      before_json: { primary_color_light: '#0D47A1', primary_color_dark: null, has_logo: true, use_logo_in_dark: true },
      after_json: { primary_color_light: null, primary_color_dark: null, has_logo: false, use_logo_in_dark: true },
    }), t, 'fr');
    render(<AuditFieldsTable fields={fields} t={t} context={{ locale: 'fr', t, table: 'tenants' }} />);
    const [header, ...rows] = within(screen.getByRole('table')).getAllByRole('row');
    expect(within(header).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Champ', 'Avant', 'Après']);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Couleur primaire mode clair', '#0D47A1', '\u2014'],
      ['Logo du mode clair', 'Oui', 'Non'],
    ]);
  });

  it('names the choice of the workspace name in place of the logo', () => {
    const t = i18n.getFixedT('fr', 'admin') as unknown as Translate;
    const fields = sortAuditFields(auditFields({
      action: 'update',
      table_name: 'tenants',
      before_json: { use_workspace_name: false },
      after_json: { use_workspace_name: true },
    }), t, 'fr');
    render(<AuditFieldsTable fields={fields} t={t} context={{ locale: 'fr', t, table: 'tenants' }} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ["Utiliser le nom de l'espace de travail", 'Non', 'Oui'],
    ]);
  });

  it('shows a value as sent when reading it fails, and keeps the page up', () => {
    const failing = ((key: string) => { throw new Error(`no label for ${key}`); }) as unknown as Translate;
    render(<table><tbody><tr><AuditValueCell value={{ q: 'hosting' }} field="query" context={{ locale: 'en', t: failing, table: 'export' }} /></tr></tbody></table>);
    expect(screen.getByText('{"q":"hosting"}')).toBeTruthy();
  });

  it('reads a change of the installation security settings in words, the durations as stored', () => {
    // As the installation settings writer stores it: the changed settings only, a null value for "default".
    const t = i18n.getFixedT('en', 'admin') as unknown as Translate;
    const fields = sortAuditFields(auditFields({
      action: 'update',
      table_name: 'installation_security_settings',
      before_json: { session_idle_seconds: null, invitation_link_seconds: 604800, sign_in_event_retention_days: 365 },
      after_json: { session_idle_seconds: 1800, invitation_link_seconds: null, sign_in_event_retention_days: 90 },
    }), t, 'en');
    render(<AuditFieldsTable fields={fields} t={t} context={{ locale: 'en', t, table: 'installation_security_settings' }} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['Inactivity before sign-out (seconds)', '—', '1,800'],
      ['Invitation link (seconds)', '604,800', '—'],
      ['Sign-in event retention (days)', '365', '90'],
    ]);
  });
});
