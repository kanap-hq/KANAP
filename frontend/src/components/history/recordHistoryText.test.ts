import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Translate } from '../../lib/audit/auditLogLabels';
import {
  historyActionText,
  historyActorText,
  historyChildTitle,
  historyLines,
  historySubjectText,
  historyValueText,
  type HistoryTextContext,
  type RecordHistoryChange,
  type RecordHistoryItem,
} from './recordHistoryText';
import { AGENT_NAME } from '../../config/product';
import { auditFieldLabel, auditFields, auditRowLabel, sortAuditFields } from '../../lib/audit/auditLogValues';

const t = i18n.getFixedT('en', ['admin', 'ops', 'common']) as unknown as Translate;
const context: HistoryTextContext = { t, locale: 'en' };
const ID = '11111111-2222-4333-8444-555555555555';

function item(subject: RecordHistoryItem['subject'], changes: RecordHistoryChange[]): RecordHistoryItem {
  return {
    id: ID,
    at: '2026-10-15T12:34:00.000Z',
    action: 'update',
    actor: { kind: 'user', name: 'Ava Reader' },
    subject,
    changes,
  };
}

describe('history values', () => {
  it('names a visible reference with its business reference', () => {
    expect(historyValueText({ kind: 'project', id: ID, label: 'Portal', reference: 'PRJ-7' }, 'project_id', context))
      .toBe('Portal (PRJ-7)');
    expect(historyValueText({ kind: 'contract', id: ID, label: 'Beta Contract' }, 'contract_id', context))
      .toBe('Beta Contract');
  });

  it('names a shipped contract type in the reader\'s language while it keeps its name, as the contributor\'s page does', () => {
    const fr: HistoryTextContext = { t: i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate, locale: 'fr' };
    expect(historyValueText({ kind: 'portfolio_employment_type', id: ID, label: 'Internal', code: 'internal' }, 'employment_type_id', fr))
      .toBe('Interne');
    // Renamed, or a type of the workspace: the server sends no code, the name shows as stored.
    expect(historyValueText({ kind: 'portfolio_team', id: ID, label: 'Data' }, 'team_id', fr)).toBe('Data');
    expect(historyValueText({ kind: 'portfolio_employment_type', id: ID, label: 'External' }, 'employment_type_id', fr))
      .toBe('External');
  });

  it('writes a contributor\'s project availability with the unit of the page', () => {
    const fr: HistoryTextContext = { t: i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate, locale: 'fr', table: 'portfolio_team_member_configs' };
    expect(historyValueText('7.5', 'project_availability', fr)).toBe('7,5 j/mois');
    expect(historyValueText(10, 'project_availability', { ...context, table: 'portfolio_team_member_configs' })).toBe('10 d/mo');
  });

  it('reads a hidden or nameless record as its kind, and never shows an identifier', () => {
    expect(historyValueText({ hidden: true, kind: 'contract' }, 'contract_id', context)).toBe('a contract');
    expect(historyLines(item({ kind: 'contract' }, [
      { field: 'contract', event: 'added', after: { hidden: true, kind: 'contract' } },
    ]), context)).toEqual([{ text: 'Contract added: a contract' }]);
    expect(historyValueText({ hidden: true, kind: 'application' }, 'application_id', context)).toBe('an application');
    expect(historyValueText({ kind: 'contact', id: ID, label: null }, 'contact_id', context)).toBe('a contact');
    expect(historyValueText(ID, 'predecessor_id', context)).toBe('a record');
    expect(historyValueText({ some: 'object' }, 'nodes', context)).toBe('—');
    expect(historyValueText([{ some: 'object' }], 'nodes', context)).toBe('—');
  });

  it('formats a scalar through the audit formatters', () => {
    expect(historyValueText('2026-01-01', 'effective_start', context)).toBe('1 Jan 26');
    expect(historyValueText(1234.5, 'amount', context)).toBe('1,234.5');
    expect(historyValueText(null, 'description', context)).toBe('—');
  });
});

describe('history lines', () => {
  it('reads an amount change with its year and budget column', () => {
    const lines = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '10000.00', after: '12000.00', year: 2026, column: 'planned' },
    ]), context);
    expect(lines).toEqual([{ label: 'Amount 2026, Budget', before: '10,000', after: '12,000' }]);
  });

  it('names the months a write touched, or the whole year, and a yearly total without a before', () => {
    const months = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '100.00', after: '150.00', year: 2026, column: 'planned', months: ['2026-01', '2026-03'] },
    ]), context);
    expect(months).toEqual([{
      label: 'Amount 2026, Budget',
      before: '100',
      after: '150',
      suffix: ['changed months: January 2026, March 2026'],
    }]);

    const wholeYear = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '100.00', after: '150.00', year: 2026, column: 'planned', wholeYear: true },
    ]), context);
    expect(wholeYear).toEqual([{
      label: 'Amount 2026, Budget',
      before: '100',
      after: '150',
      suffix: ['whole year'],
    }]);

    const yearlyTotal = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', after: '12000.00', year: 2026, column: 'planned', wholeYear: true },
    ]), context);
    expect(yearlyTotal).toEqual([{
      label: 'Amount 2026, Budget',
      after: '12,000',
      suffix: ['whole year'],
    }]);
  });

  it('names a monthly redistribution and a copied column', () => {
    const monthly = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '200.00', after: '200.00', year: 2026, column: 'planned', monthlyOnly: true },
    ]), context);
    expect(monthly).toEqual([{ text: 'Amount 2026, Budget: monthly distribution changed' }]);
    const moved = historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '200.00', after: '200.00', year: 2026, column: 'planned', months: ['2026-01', '2026-02'], monthlyOnly: true },
    ]), context);
    expect(moved).toEqual([{ text: 'Amount 2026, Budget: monthly distribution changed', suffix: ['changed months: January to February 2026'] }]);

    const copied = historyLines(item({ kind: 'amounts' }, [
      { field: 'forecast', before: '100.00', after: '150.00', year: 2027, column: 'forecast', sourceColumn: 'committed', sourceYear: 2026 },
    ]), context);
    expect(copied).toEqual([{
      label: 'Amount 2027, Forecast',
      before: '100',
      after: '150',
      suffix: ['copied from Revision 2026'],
    }]);
  });

  it('counts allocations and names the copy and the overwrite', () => {
    const lines = historyLines(item({ kind: 'allocations' }, [
      { field: 'allocations', before: 1, after: 2, year: 2026, sourceYear: 2025, overwrite: true },
    ]), context);
    expect(lines).toEqual([{
      label: 'Allocations 2026',
      before: '1',
      after: '2',
      suffix: ['copied from 2025', 'manual rows replaced'],
    }]);
  });

  it('names a country of residency added or removed, as the detail names the other countries', () => {
    const fr: HistoryTextContext = { t: i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate, locale: 'fr' };
    expect(historyLines(item({ kind: 'application' }, [{ field: 'country', event: 'added', after: 'DE' }]), fr))
      .toEqual([{ text: 'Pays ajouté\u00a0: Allemagne (DE)' }]);
    expect(historyLines(item({ kind: 'application' }, [{ field: 'country', event: 'removed', before: 'FR' }]), context))
      .toEqual([{ text: 'Country removed: France (FR)' }]);
  });

  it('writes the child writes as sentences', () => {
    expect(historyLines(item({ kind: 'link', label: 'Spec link' }, [
      { field: 'link', event: 'added', after: { kind: 'link', id: ID, label: 'Spec link' } },
    ]), context)).toEqual([{ text: 'Link added: Spec link' }]);
    // The assistant's whole-set replacement carries the label, not a record reference.
    expect(historyLines(item({ kind: 'link' }, [
      { field: 'link', event: 'added', after: 'New docs' },
    ]), context)).toEqual([{ text: 'Link added: New docs' }]);
    expect(historyLines(item({ kind: 'attachment', label: 'note.txt' }, [
      { field: 'attachment', event: 'removed', before: { kind: 'attachment', id: ID, label: 'note.txt' } },
    ]), context)).toEqual([{ text: 'Attachment removed: note.txt' }]);
    expect(historyLines(item({ kind: 'task', label: 'Follow up' }, [
      { field: 'task', event: 'added', after: { kind: 'task', id: ID, label: 'Follow up', reference: 'T-5' } },
    ]), context)).toEqual([{ text: 'Task added: Follow up (T-5)' }]);
    expect(historyLines(item({ kind: 'contract', label: 'Support Contract' }, [
      { field: 'contract', event: 'added', after: { kind: 'contract', id: ID, label: 'Support Contract' } },
    ]), context)).toEqual([{ text: 'Contract added: Support Contract' }]);
    expect(historyLines(item({ kind: 'contract', label: 'Support Contract' }, [
      { field: 'contract', event: 'removed', before: { kind: 'contract', id: ID, label: 'Support Contract' } },
    ]), context)).toEqual([{ text: 'Contract removed: Support Contract' }]);
    expect(historyLines(item({ kind: 'project' }, [
      { field: 'project', event: 'added', after: { kind: 'project', id: ID, label: 'Portal', reference: 'PRJ-7' } },
    ]), context)).toEqual([{ text: 'Project added: Portal (PRJ-7)' }]);
    expect(historyLines(item({ kind: 'request' }, [
      { field: 'request', event: 'added', after: { kind: 'request', id: ID, label: null } },
    ]), context)).toEqual([{ text: 'Request added: a request' }]);
    expect(historyLines(item({ kind: 'round_input', label: 'planned' }, [
      { field: 'line', event: 'added', after: { kind: 'line', id: ID, label: 'Database' } },
    ]), context)).toEqual([{ text: 'Costed line added: Database' }]);
    // A contact's supplier link: the supplier named, the link's role and primary flag in words.
    expect(historyLines(item({ kind: 'supplier', label: 'Acme Supplies' }, [
      { field: 'supplier', event: 'added', after: { kind: 'supplier', id: ID, label: 'Acme Supplies' } },
      { field: 'role', after: 'commercial' },
      { field: 'is_primary', after: true },
    ]), context)).toEqual([
      { text: 'Supplier added: Acme Supplies' },
      { label: 'Primary', after: 'Yes' },
      { label: 'Role', after: 'Commercial' },
    ]);
    // A contact's budget-line link: the line named with its business reference.
    expect(historyLines(item({ kind: 'budget_line', label: 'Main line' }, [
      { field: 'budget_line', event: 'added', after: { kind: 'budget_line', id: ID, label: 'Main line', reference: 'BL-1' } },
    ]), context)).toEqual([{ text: 'Budget line added: Main line (BL-1)' }]);
  });

  it('falls back to the stored field key when the audit log has no label for it', () => {
    const lines = historyLines(item({ kind: 'record' }, [
      { field: 'unknown_field', before: 'Before', after: 'After' },
    ]), context);
    expect(lines).toEqual([{ label: 'unknown_field', before: 'Before', after: 'After' }]);
  });

  it('reads a dimension by its name and a field by its label', () => {
    const lines = historyLines(item({ kind: 'record' }, [
      { field: 'dimension', dimension: 'Budget reference', before: 'REF-12', after: 'REF-13' },
      { field: 'product_name', before: 'Old', after: 'New' },
      { field: 'contract_id', after: { hidden: true, kind: 'contract' } },
    ]), context);
    expect(lines).toEqual([
      { label: 'Contract', after: 'a contract' },
      { label: 'Dimension Budget reference', before: 'REF-12', after: 'REF-13' },
      { label: 'Product name', before: 'Old', after: 'New' },
    ]);
  });

  it('reads a dimension set on creation as its value only', () => {
    const lines = historyLines(item({ kind: 'record' }, [
      { field: 'dimension', dimension: 'Cost pool', after: 'Cloud' },
    ]), context);
    expect(lines).toEqual([{ label: 'Dimension Cost pool', after: 'Cloud' }]);
  });

  it('reads a dimension or a value deleted since as a deleted reference', () => {
    const lines = historyLines(item({ kind: 'value' }, [
      { field: 'dimension', dimension: 'Activity', before: { hidden: true, kind: 'analytics_category', deleted: true } },
      { field: 'dimension', dimension: { hidden: true, kind: 'analytics_axis', deleted: true }, before: null, after: { hidden: true, kind: 'analytics_category', deleted: true } },
    ]), context);
    expect(lines).toEqual([
      { label: 'A deleted analytics dimension', before: '—', after: 'a deleted analytics value' },
      { label: 'Dimension Activity', before: 'a deleted analytics value' },
    ]);
  });

  it('compresses consecutive months into a range and keeps separate months', () => {
    const amount = (months: string[], wholeYear?: boolean) => historyLines(item({ kind: 'amounts' }, [
      { field: 'planned', before: '100.00', after: '150.00', year: 2027, column: 'planned', months, ...(wholeYear ? { wholeYear } : {}) },
    ]), context);

    const year = Array.from({ length: 12 }, (_, index) => `2027-${String(index + 1).padStart(2, '0')}`);
    expect(amount(year, true)[0].suffix).toEqual(['changed months: January to December 2027']);
    expect(amount(['2027-05', '2027-03', '2027-04'])[0].suffix).toEqual(['changed months: March to May 2027']);
    expect(amount(['2027-03', '2027-01'])[0].suffix).toEqual(['changed months: January 2027, March 2027']);
    expect(amount(['2026-12', '2027-01', '2027-02'])[0].suffix).toEqual(['changed months: December 2026 to February 2027']);
  });

  it('keeps the fields of each element of a set under it, two flows created at once', () => {
    const flow = (label: string) => ({ kind: 'leg', id: ID, label });
    const added = (label: string) => [
      { field: 'interface_leg', event: 'added', after: flow(label) },
      { field: 'trigger_type', after: `trigger ${label}` },
      { field: 'format', after: `format ${label}` },
    ];
    const lines = historyLines(item({ kind: 'set' }, [...added('1'), ...added('2')] as RecordHistoryChange[]), context);
    expect(lines.map((line) => line.text ?? line.after)).toEqual([
      'Flow added: Flow 1', 'trigger 1', 'format 1', 'Flow added: Flow 2', 'trigger 2', 'format 2',
    ]);
  });

  it('names the version in the header and the budget column of a round input', () => {
    expect(historySubjectText({ kind: 'version', label: '2026' }, t)).toBe('Budget 2026');
    expect(historySubjectText({ kind: 'round_input', label: 'planned' }, t)).toBe('Budget entry');
    expect(historySubjectText({ kind: 'round_input', label: 'forecast' }, t)).toBe('Forecast entry');
    expect(historySubjectText({ kind: 'round_input' }, t)).toBe('Entry');
    expect(historySubjectText({ kind: 'allocations', label: 'Y2026' }, t)).toBe('Allocation Y2026');
    expect(historySubjectText({ kind: 'record' }, t)).toBeNull();
  });

  it('names an asset hardware sheet, a support sheet, a technology version and a vulnerability', () => {
    expect(historySubjectText({ kind: 'hardware' }, t)).toBe('Hardware');
    expect(historySubjectText({ kind: 'support' }, t)).toBe('Support');
    expect(historySubjectText({ kind: 'technology_version', label: '2.1' }, t)).toBe('Version 2.1');
    expect(historySubjectText({ kind: 'technology_version' }, t)).toBe('Version');
    expect(historySubjectText({ kind: 'vulnerability', label: 'CVE-2026-1234' }, t)).toBe('Vulnerability CVE-2026-1234');
    expect(historySubjectText({ kind: 'relation' }, t)).toBeNull();
  });

  it('writes the asset and technology child writes as sentences', () => {
    expect(historyLines(item({ kind: 'relation' }, [
      { field: 'relation_depends_on', event: 'added', after: { kind: 'asset', id: ID, label: 'Server Two', reference: 'AST-2' } },
    ]), context)).toEqual([{ text: 'Dependency added: Server Two (AST-2)' }]);
    expect(historyLines(item({ kind: 'member' }, [
      { field: 'member', event: 'removed', before: { kind: 'asset', id: ID, label: 'Server One', reference: 'AST-1' } },
    ]), context)).toEqual([{ text: 'Member removed: Server One (AST-1)' }]);
    expect(historyLines(item({ kind: 'owner' }, [
      { field: 'owner_it', event: 'added', after: { kind: 'user', id: ID, label: 'Ava Reader' } },
    ]), context)).toEqual([{ text: 'IT owner added: Ava Reader' }]);
    expect(historyLines(item({ kind: 'technology' }, [
      { field: 'operating_system', event: 'added', after: { kind: 'technology', id: ID, label: 'Windows Server 2019', reference: 'TEC-4' } },
    ]), context)).toEqual([{ text: 'Operating system added: Windows Server 2019 (TEC-4)' }]);
    expect(historyLines(item({ kind: 'budget_line' }, [
      { field: 'budget_line', event: 'added', after: { kind: 'budget_line', id: ID, label: 'Main line', reference: 'BL-1' } },
    ]), context)).toEqual([{ text: 'Budget line added: Main line (BL-1)' }]);
    expect(historyLines(item({ kind: 'vulnerability', label: 'CVE-2026-1234' }, [
      { field: 'vulnerability_state', before: 'to_review', after: 'handled' },
    ]), context)).toEqual([{ label: 'State', before: 'To review', after: 'Handled' }]);
    // Put back to review by the matching: the versions that did it.
    expect(historyLines(item({ kind: 'vulnerability', label: 'CVE-2026-1234' }, [
      { field: 'vulnerability_state', before: 'handled', after: 'to_review' },
      { field: 'newly_concerned_versions', after: ['13.2.3', '13.2.4'] },
    ]), context)).toEqual([
      { label: 'Newly concerned versions', after: '13.2.3, 13.2.4' },
      { label: 'State', before: 'Handled', after: 'To review' },
    ]);
    expect(historyLines(item({ kind: 'technology_version', label: '2.1' }, [
      { field: 'standard_support_end', before: '2027-06-30', after: '2028-06-30' },
    ]), context)).toEqual([{ label: 'Standard support end', before: '30 Jun 27', after: '30 Jun 28' }]);
  });

  it('names the record a link number belongs to', () => {
    const on = { kind: 'asset', id: ID, label: 'srv-db-01', reference: 'AST-12' };
    expect(historyLines(item({ kind: 'asset' }, [{ field: 'installed_version', before: '13.2.7', after: '13.2.9', on }]), context))
      .toEqual([{ label: 'Exact version, srv-db-01 (AST-12)', before: '13.2.7', after: '13.2.9' }]);
    expect(historyLines(item({ kind: 'asset' }, [{ field: 'installed_version', before: null, after: '13.2.9', on, filled_by: 'glpi' }]), context))
      .toEqual([{ label: 'Exact version, srv-db-01 (AST-12), filled by an import (GLPI)', before: '—', after: '13.2.9' }]);
    expect(historyLines(item({ kind: 'asset' }, [{ field: 'installed_version', before: '10.10', after: null, on: { hidden: true, kind: 'application' } }]), context))
      .toEqual([{ label: 'Exact version, an application', before: '10.10', after: '—' }]);
  });

  it('reads the technology enumerations in the reader language', () => {
    expect(historyValueText('public_cloud', 'hosting_type', context)).toBe('Public cloud');
    expect(historyValueText('database', 'family', context)).toBe('Database');
    expect(historyValueText('physical_server', 'kind', { ...context, table: 'assets' })).toBe('Physical server');
    expect(historyValueText('handled', 'vulnerability_state', context)).toBe('Handled');
    expect(historyValueText('high', 'cyber_criticality', context)).toBe('High');
    expect(historyValueText('vital', 'recovery_wave', context)).toBe('V1 Vital activities');
  });

  it('reads a technical child creation and deletion by its title alone', () => {
    const versionCreate = { ...item({ kind: 'version', label: '2027' }, []), action: 'create' };
    expect(historyChildTitle(versionCreate, t)).toBe('Budget 2027 added');
    expect(historyChildTitle({ ...item({ kind: 'technology_version', label: '2.1' }, []), action: 'create' }, t)).toBe('Version 2.1 added');
    expect(historyChildTitle({ ...item({ kind: 'hardware' }, []), action: 'create' }, t)).toBe('Hardware added');
    expect(historyChildTitle({ ...item({ kind: 'hardware' }, []), action: 'delete' }, t)).toBe('Hardware removed');
    expect(historyChildTitle({ ...item({ kind: 'support' }, []), action: 'create' }, t)).toBe('Support added');
    expect(historyChildTitle({ ...item({ kind: 'support' }, []), action: 'delete' }, t)).toBe('Support removed');
    const inputCreate = { ...item({ kind: 'round_input', label: 'planned' }, []), action: 'create' };
    expect(historyChildTitle(inputCreate, t)).toBe('Budget entry added');
    const allocationCreate = { ...item({ kind: 'allocations', label: 'Y2026' }, []), action: 'create' };
    expect(historyChildTitle(allocationCreate, t)).toBe('Allocation Y2026 added');
    const versionDelete = { ...versionCreate, action: 'delete' };
    expect(historyChildTitle(versionDelete, t)).toBe('Budget 2027 deleted');
    expect(historyChildTitle({
      ...item({ kind: 'version', label: '2027' }, [{ field: 'input_grain', after: 'annual' }]),
      action: 'create',
    }, t)).toBeNull();
    expect(historyChildTitle({ ...item({ kind: 'record' }, []), action: 'create' }, t)).toBeNull();
  });

  it('names the record event in the history wording, not the audit log action', () => {
    expect(historyActionText('create', t)).toBe('Created');
    expect(historyActionText('update', t)).toBe('Updated');
    expect(historyActionText('delete', t)).toBe('Deleted');
    expect(historyActionText('restored', t)).toBe('Restore');
    expect(historyActionText('', t)).toBe('');
  });

  it('names each author in the reader language', () => {
    expect(historyActorText({ kind: 'user', name: 'Ava Reader' }, t)).toBe('Ava Reader');
    expect(historyActorText({ kind: 'user', name: null }, t)).toBe('Unknown person');
    expect(historyActorText({ kind: 'system', name: null }, t)).toBe('System');
    // An import names the person who ran it; an import with no person keeps the source.
    expect(historyActorText({ kind: 'import', name: 'Ava Reader' }, t)).toBe('Ava Reader');
    expect(historyActorText({ kind: 'import', name: null }, t)).toBe('Import');
    expect(historyActorText({ kind: 'assistant', name: 'Ava Reader' }, t)).toBe(`${AGENT_NAME} for Ava Reader`);
    expect(historyActorText({ kind: 'assistant', name: null }, t)).toBe(AGENT_NAME);
  });
});

describe('contact and mapping history lines', () => {
  it('names a hidden contact field without its value, and a mapping group by its title', () => {
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'email', text: 'emailChanged' },
      { field: 'phone', text: 'phoneChanged' },
      { field: 'mobile', text: 'mobileChanged' },
      { field: 'notes', text: 'notesChanged' },
    ]), context)).toEqual([
      { text: 'Email changed' },
      { text: 'Mobile changed' },
      { text: 'Notes changed' },
      { text: 'Phone changed' },
    ]);
    expect(historyLines(item({ kind: 'set' }, [
      { field: 'mapping_group', event: 'added', after: 'Header' },
    ]), context)).toEqual([{ text: 'Mapping group added: Header' }]);
    expect(historyLines(item({ kind: 'set' }, [
      { field: 'mapping_rule', event: 'removed', before: 'Customer id' },
    ]), context)).toEqual([{ text: 'Mapping rule removed: Customer id' }]);
  });
});

describe('contract history lines', () => {
  it('reads the renewal markers as sentences, with the contract screen labels', () => {
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'renewal_decision', after: 'terminate' },
      { field: 'renewal_reason', after: 'Price increase' },
    ]), context)).toEqual([
      { text: 'Renewal decided: Terminate' },
      { text: 'Justification: Price increase' },
    ]);
    expect(historyLines(item({ kind: 'record' }, [{ field: 'renewal_decision', after: 'end' }]), context))
      .toEqual([{ text: 'Renewal decided: Let it end' }]);
    expect(historyLines(item({ kind: 'record' }, [{ field: 'renewal_decision', after: 'undo' }]), context))
      .toEqual([{ text: 'Renewal decision undone' }]);
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'renewal_stop', text: 'renewalStopped' },
      { field: 'renewal_resume', text: 'renewalResumed' },
      { field: 'notes', text: 'notesChanged' },
    ]), context)).toEqual([
      { text: 'Renewal stopped' },
      { text: 'Renewal resumed' },
      { text: 'Notes changed' },
    ]);
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'renewal_task', event: 'added', after: { kind: 'task', id: ID, label: 'Decide', reference: 'T-12' } },
    ]), context)).toEqual([{ text: 'Renewal task created: Decide (T-12)' }]);
  });

  it('counts the budget lines outside the reader access, never names them', () => {
    expect(historyLines(item({ kind: 'budget_line' }, [
      { field: 'budget_line', event: 'added', after: { kind: 'budget_line', id: ID, label: 'Hosting', reference: 'BL-3' } },
      { field: 'budget_lines_outside', event: 'added', after: 2 },
    ]), context)).toEqual([
      { text: 'Budget line added: Hosting (BL-3)' },
      { text: 'and 2 lines outside your access' },
    ]);
    expect(historyLines(item({ kind: 'budget_line' }, [
      { field: 'budget_lines_outside', event: 'removed', before: 1 },
    ]), context)).toEqual([{ text: '1 budget line outside your access removed' }]);
  });

  it('names a compliance item by its requirement and reads its state', () => {
    expect(historySubjectText({ kind: 'compliance_item', label: 'exit_plan' }, t)).toBe('Exit plan');
    expect(historySubjectText({ kind: 'compliance_item', label: 'unknown_code' }, t)).toBeNull();
    expect(historyLines(item({ kind: 'compliance_item', label: 'exit_plan' }, [
      { field: 'compliance_state', before: null, after: 'not_applicable' },
      { field: 'compliance_reference', before: 'Clause 4', after: 'Clause 5' },
    ]), context)).toEqual([
      { label: 'Reference', before: 'Clause 4', after: 'Clause 5' },
      { label: 'State', before: '—', after: 'Not applicable' },
    ]);
    expect(historyLines(item({ kind: 'record' }, [{ field: 'billing_frequency', before: 'annual', after: 'monthly' }]), context))
      .toEqual([{ label: 'Billing', before: 'Annual', after: 'Monthly' }]);
  });
});

describe('incident history lines', () => {
  it('reads the incident fields with the register labels', () => {
    const incident: HistoryTextContext = { ...context, table: 'incidents' };
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'category', before: 'security', after: 'data' },
      { field: 'severity', before: 'low', after: 'critical' },
      { field: 'description', text: 'descriptionChanged' },
      { field: 'notified_parties', before: null, after: 'Regulator' },
    ]), incident)).toEqual([
      { label: 'Category', before: 'Security', after: 'Data' },
      { text: 'Description changed' },
      { label: 'Parties informed', before: '—', after: 'Regulator' },
      { label: 'Severity', before: 'Low', after: 'Critical' },
    ]);
  });
});

describe('application history entries', () => {
  const fr = i18n.getFixedT('fr', ['admin', 'ops', 'common', 'it']) as unknown as Translate;
  const en = i18n.getFixedT('en', ['admin', 'ops', 'common', 'it']) as unknown as Translate;

  it('reads a deployment by its environment, as the Deployments tab names it', () => {
    const added = item({ kind: 'instance' }, [{ field: 'instance', event: 'added', after: 'pre_prod' }]);
    expect(historyLines(added, { t: en, locale: 'en' }).map((line) => line.text)).toEqual(['Deployment added: Pre-prod']);
    expect(historyLines(added, { t: fr, locale: 'fr' }).map((line) => line.text)).toEqual(['Déploiement ajouté : Pré-prod']);
    expect(historySubjectText({ kind: 'instance', label: 'prod' }, en)).toBe('Prod deployment');
    const gone = item({ kind: 'instance' }, [{ field: 'instance', event: 'removed', before: 'prod' }]);
    for (const [language, text] of [['en', 'Deployment removed: Prod'], ['fr', 'Déploiement retiré : Prod'], ['de', 'Bereitstellung entfernt: Prod'], ['es', 'Despliegue eliminado: Prod']]) {
      const translate = i18n.getFixedT(language, ['admin', 'ops', 'common', 'it']) as unknown as Translate;
      expect(historyLines(gone, { t: translate, locale: language })[0].text?.replace(/\s/g, ' ')).toBe(text);
    }
  });

  it('names a deployment whole when its environment holds several', () => {
    const subject = { kind: 'assignment' as const, label: 'prod', deployment: { name: 'Europe', companies: [{ id: 'c-1', name: 'Fromage SA' }], shared: false } };
    expect(historySubjectText(subject, en)).toBe('Prod · Europe · Fromage SA deployment');
    expect(historySubjectText({ ...subject, deployment: { name: null, companies: [], shared: true } }, fr)).toBe('Déploiement Prod · toutes les sociétés');
  });

  it('titles a deployment\'s companies by the deployment, never as a segment', () => {
    const companies = item(
      { kind: 'instance', label: 'prod', deployment: { name: 'Takeover', companies: [{ id: 'c-2', name: 'Kaas BV' }], shared: false } },
      [{ field: 'company', event: 'added', after: { kind: 'company', id: ID, label: 'Fromage SA', reference: null } }],
    );
    expect(historyChildTitle(companies, fr)).toBeNull();
    expect(historySubjectText(companies.subject, fr)).toBe('Déploiement Prod · Takeover · Kaas BV');
    expect(historyLines(companies, { t: fr, locale: 'fr' }).map((line) => line.text?.replace(/\s/g, ' '))).toEqual(['Société ajoutée : Fromage SA']);
  });

  it('names an interface binding by its environment, and its deployments when the environment holds several', () => {
    const removed = { ...item({ kind: 'binding', label: 'prod' }, []), action: 'delete' };
    expect(historyChildTitle(removed, en)).toBe('Flow Prod removed');
    const added = {
      ...item({ kind: 'binding', label: 'qa', bindingDeployments: { source: { environment: 'qa', name: 'Takeover', companies: [{ id: 'c-2', name: 'Kaas BV' }], shared: false }, target: null } }, []),
      action: 'create',
    };
    expect(historyChildTitle(added, en)).toBe('Flow QA · Takeover · Kaas BV → QA added');
    expect(historySubjectText({ kind: 'binding', label: 'pre_prod' }, en)).toBe('Flow Pre-prod');
    const alone = { environment: 'prod', name: null, companies: null, shared: false };
    const ends = { source: { ...alone, application: 'Shop' }, target: { ...alone, application: 'ERP' } };
    expect(historySubjectText({ kind: 'binding', label: 'prod', bindingDeployments: ends }, fr)).toBe('Flux Shop · Prod → ERP · Prod');
    expect(historySubjectText({ kind: 'link', carrier: 'binding', label: 'prod', leg: 'extract', bindingDeployments: ends }, en)).toBe('Flow Extract · Shop · Prod → ERP · Prod');
  });

  it('names the flow of a binding on a route with several flows, in each language', () => {
    const added = { ...item({ kind: 'binding', label: 'prod', leg: 'extract' }, []), action: 'create' };
    const lang = (code: string) => i18n.getFixedT(code, ['admin', 'ops', 'common', 'it']) as unknown as Translate;
    expect(historyChildTitle(added, en)).toBe('Flow Extract · Prod added');
    expect(historyChildTitle(added, fr)).toBe('Flux Extraction · Prod ajouté');
    expect(historyChildTitle(added, lang('de'))).toBe('Fluss Extraktion · Prod hinzugefügt');
    expect(historyChildTitle(added, lang('es'))).toBe('Flujo Extracción · Prod añadido');
    const removed = {
      ...item({ kind: 'binding', label: 'qa', leg: 'load', bindingDeployments: { source: { environment: 'qa', name: 'Takeover', companies: null, shared: false }, target: null } }, []),
      action: 'delete',
    };
    expect(historyChildTitle(removed, en)).toBe('Flow Load · QA · Takeover → QA removed');
  });

  it('names a job, reads its settings as its window does, and the messages linked to it', () => {
    const subject = { kind: 'interface_job' as const, label: 'EXPORT_STOCK' };
    const interfaces = (translate: Translate, locale: string): HistoryTextContext => ({ t: translate, locale, table: 'interfaces' });
    expect(historySubjectText(subject, en)).toBe('Job EXPORT_STOCK');
    expect(historySubjectText(subject, i18n.getFixedT('es', ['admin']) as unknown as Translate)).toBe('Trabajo EXPORT_STOCK');
    expect(historyChildTitle({ ...item(subject, []), action: 'create' }, fr)).toBe('Job EXPORT_STOCK ajouté');
    expect(historyChildTitle({ ...item(subject, []), action: 'delete' }, en)).toBe('Job EXPORT_STOCK deleted');
    const changed = item(subject, [
      { field: 'name', before: 'EXPORT', after: 'EXPORT_STOCK' }, { field: 'roles', before: [], after: ['extract', 'load'] },
      { field: 'runner_instance_id', before: null, after: { application: 'Scheduler', environment: 'prod', name: null, companies: null, shared: false } },
      { field: 'source_addresses', before: '/in/a', after: '/in/a\n/in/b' }]);
    expect(historyLines(changed, interfaces(en, 'en'))).toEqual([
      { label: 'Job name', before: 'EXPORT', after: 'EXPORT_STOCK' }, { label: 'Role', before: '—', after: 'Extract, Load' },
      { label: 'Runs on', before: '—', after: 'Scheduler · Prod' }, { label: 'Source addresses', before: '/in/a', after: '/in/a\n/in/b' }]);
    expect(historyLines(changed, interfaces(fr, 'fr')).map((line) => line.label)).toEqual(['Adresses source', 'Exécuté sur', 'Nom du job', 'Rôle']);
    expect(historyLines(item(subject, [{ field: 'job_message', event: 'added', after: 'Stocks' }]), interfaces(fr, 'fr'))).toEqual([{ text: 'Message lié\u00a0: Stocks' }]);
    expect(historyLines(item(subject, [{ field: 'job_message', event: 'removed', before: 'Stocks' }]), interfaces(en, 'en'))).toEqual([{ text: 'Message unlinked: Stocks' }]);
  });

  it('names an interface instance by its name and attachment, and reads its changes', () => {
    const subject = { kind: 'interface_instance' as const, label: 'North', environment: 'prod' };
    expect(historySubjectText(subject, en)).toBe('Instance North · Prod');
    expect(historySubjectText({ kind: 'interface_instance', environment: 'qa' }, fr)).toBe('Instance QA');
    const company = { kind: 'company', id: ID, label: 'Nord SA', reference: null };
    const created = { ...item(subject, [{ field: 'company', event: 'added', after: company }]), action: 'create' };
    expect(historyChildTitle(created, fr)).toBe('Instance North · Prod ajoutée');
    expect(historyLines(created, { t: en, locale: 'en' })).toEqual([{ text: 'Company added: Nord SA' }]);
    expect(historyLines(item(subject, [{ field: 'attachment_environment', before: 'qa', after: 'test' }, { field: 'name', before: 'Nord', after: 'North' }]), { t: en, locale: 'en' }))
      .toEqual([{ label: 'Environment', before: 'QA', after: 'Test' }, { label: 'Name', before: 'Nord', after: 'North' }]);
  });

  it('reads a deployment replaced, and a network link by the binding that carries it', () => {
    const replaced = item({ kind: 'binding', label: 'prod' }, [{ field: 'source_deployment',
      before: { environment: 'prod', name: null, companies: null, shared: false }, after: { environment: 'prod', name: 'Takeover', companies: null, shared: false } }]);
    expect(historyLines(replaced, { t: en, locale: 'en' })).toEqual([{ label: 'Source deployment', before: 'Prod', after: 'Prod · Takeover' }]);
    const gone = item({ kind: 'binding' }, [{ field: 'target_deployment', before: { hidden: true, kind: 'deployment', deleted: true }, after: { environment: 'qa', name: null, companies: null, shared: false } }]);
    expect(historyLines(gone, { t: fr, locale: 'fr' })).toEqual([{ label: 'Déploiement cible', before: 'un déploiement supprimé', after: 'QA' }]);
    expect(historySubjectText({ kind: 'link', carrier: 'binding', label: 'prod', leg: 'extract', instance: 'North' }, en)).toBe('Flow Extract · North · Prod');
    expect(historySubjectText({ kind: 'link' }, en)).toBeNull();
  });

  it('says where a job runs, on a deployment or on a server', () => {
    const night = { application: 'Scheduler', environment: 'prod', name: 'Night', companies: null, shared: false };
    const moved = item({ kind: 'binding', label: 'prod' }, [
      { field: 'job_runner_instance_id', before: night, after: null },
      { field: 'job_runner_asset_id', before: null, after: { hidden: true, kind: 'asset' } },
    ]);
    expect(historyLines(moved, { t: en, locale: 'en' })).toEqual([
      { label: 'Runs on', before: '—', after: 'an asset' }, { label: 'Runs on', before: 'Scheduler · Prod · Night', after: '—' }]);
    expect(historyLines(moved, { t: fr, locale: 'fr' })[0].label).toBe('Exécuté sur');
  });

  it('names the ends, the trigger, the format and the pattern of a flow in words', () => {
    const changed = item({ kind: 'set' }, [
      { field: 'leg_type', before: 'load', after: 'direct' },
      { field: 'from_role', before: 'middleware', after: 'source' },
      { field: 'to_role', before: 'middleware', after: 'target' },
      { field: 'trigger_type', before: 'scheduled', after: 'event_based' },
      { field: 'data_format', before: 'delimited', after: 'fixed_width' },
      { field: 'integration_pattern', before: 'file_transfer_batch', after: 'rest_api_sync' },
    ]);
    const words = historyLines(changed, { t: fr, locale: 'fr', table: 'interfaces' });
    expect(words).toHaveLength(6);
    expect(words).toContainEqual({ label: 'Rôle source', before: 'Middleware', after: 'Source' });
    expect(words).toContainEqual({ label: 'Rôle cible', before: 'Middleware', after: 'Cible' });
    for (const line of words) for (const side of [line.before, line.after]) expect(side).not.toMatch(/_|^[a-z]/);
    const binding = item({ kind: 'binding', label: 'prod' }, [{ field: 'trigger_type', before: 'scheduled', after: 'event_based' }]);
    const alone = historyLines(binding, { t: fr, locale: 'fr', table: 'interfaces' });
    expect(alone).toHaveLength(1);
    expect(words).toContainEqual(alone[0]);
  });

  it('titles a web link changed', () => {
    expect(historySubjectText({ kind: 'link', label: 'Runbook' }, en, 'interfaces')).toBe('Link Runbook changed');
    expect(historySubjectText({ kind: 'link', label: 'Runbook' }, en, 'applications')).toBeNull();
  });

  it('says how many other interfaces one change reached', () => {
    const changed = { ...item({ kind: 'binding', label: 'prod' }, [{ field: 'status', before: 'active', after: 'proposed' }]), scope: { interfaces: 2 } };
    expect(historyLines(changed, { t: en, locale: 'en', table: 'interfaces' }).map((line) => line.text)).toEqual([undefined, 'Operation on 2 other interfaces']);
    expect(historyLines({ ...changed, scope: undefined }, { t: en, locale: 'en', table: 'interfaces' })).toHaveLength(1);
  });

  it('names a server under its environment, or the noun when the asset is not readable', () => {
    const changes: RecordHistoryChange[] = [{ field: 'assignment', event: 'added', after: { kind: 'asset', id: ID, label: 'srv-db-1', reference: 'AST-4' } }];
    expect(historyLines(item({ kind: 'assignment', label: 'prod' }, changes), { t: en, locale: 'en' })[0].text).toBe('Server added: srv-db-1 (AST-4)');
    expect(historySubjectText({ kind: 'assignment', label: 'prod' }, fr)).toBe('Déploiement Prod');
    const hidden = item({ kind: 'assignment' }, [{ field: 'assignment', event: 'removed', before: { hidden: true, kind: 'asset' } }]);
    expect(historyLines(hidden, { t: fr, locale: 'fr' })[0].text).toBe('Serveur retiré : un actif');
  });
});

describe('contributor daily rate entries', () => {
  it('titles a daily rate entry and names its amount', () => {
    expect(historySubjectText({ kind: 'cost_rate' }, t)).toBe('Daily cost');
    const lines = historyLines(item({ kind: 'cost_rate' }, [{ field: 'daily_rate', before: 0, after: 450 }]), { t, locale: 'en' });
    expect(lines.map((line) => [line.label, line.before, line.after])).toEqual([['Daily cost', '0', '450']]);
  });

  it('reads a rate set, changed and removed as a value set, changed and cleared', () => {
    const fr: HistoryTextContext = { t: i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate, locale: 'fr', table: 'portfolio_team_member_configs' };
    const entry = (action: string, change: RecordHistoryChange) => ({ ...item({ kind: 'cost_rate' }, [change]), action });
    const read = (action: string, change: RecordHistoryChange) => {
      const shown = entry(action, change);
      return [historyChildTitle(shown, fr.t, fr.table), ...historyLines(shown, fr).map((line) => [line.label, line.before, line.after])];
    };
    expect(read('create', { field: 'daily_rate', after: 610 })).toEqual([null, ['Coût journalier', undefined, '610']]);
    expect(read('update', { field: 'daily_rate', before: 500, after: 550 })).toEqual([null, ['Coût journalier', '500', '550']]);
    // Removed: the value before, then the empty value the history writes for any cleared field.
    expect(read('delete', { field: 'daily_rate', before: 610, after: null })).toEqual([null, ['Coût journalier', '610', '—']]);
  });
});

describe('costs entries of a project or a request', () => {
  it('names a line\'s share per year, entered in percent or in amount, and the members it covers', () => {
    expect(historySubjectText({ kind: 'cost_share', label: 'BL-3: Workday' }, t)).toBe('Budget line BL-3: Workday');
    const shares = historyLines(item({ kind: 'cost_share', label: 'BL-3: Workday' }, [
      { field: 'cost_share', year: 2026, before: null, after: { pct: 40 } },
      { field: 'cost_share', year: 2027, before: { pct: 40 }, after: { amount: 12000 } },
    ]), context);
    expect(shares.map((line) => [line.label, line.before, line.after])).toEqual([
      ['Share 2026', 'No share entered', '40%'],
      ['Share 2027', '40%', '12,000'],
    ]);
    const covered = historyLines(item({ kind: 'cost_share', label: 'BL-3: Workday' }, [
      { field: 'covered_member', event: 'added', after: { kind: 'user', id: ID, label: 'Alice Doe' } },
      { field: 'covered_member', event: 'removed', before: { hidden: true, kind: 'user', deleted: true } },
    ]), context);
    expect(covered.map((line) => line.text)).toEqual(['Covers Alice Doe', 'No longer covers a deleted user']);
    const rates = historyLines(item({ kind: 'cost_share', label: 'BL-3: Workday' }, [
      { field: 'covered_rate', member: { kind: 'user', id: ID, label: 'Alice Doe' }, before: null, after: { label: 'Senior consultant' } },
      { field: 'covered_rate', member: { kind: 'user', id: ID, label: 'Alice Doe' }, before: { label: 'Senior consultant' }, after: { label: '' } },
    ]), context);
    expect(rates.map((line) => [line.label, line.before, line.after])).toEqual([
      ['Rate of Alice Doe', 'Contributor profile cost', 'Senior consultant'],
      ['Rate of Alice Doe', 'Senior consultant', 'Costed line without description'],
    ]);
  });

  it('names an entered cost, its nature and its amount per year', () => {
    expect(historySubjectText({ kind: 'cost_item', label: 'Training' }, t)).toBe('Entered cost Training');
    const lines = historyLines(item({ kind: 'cost_item', label: 'Training' }, [
      { field: 'label', before: 'Trainig', after: 'Training' },
      { field: 'cost_nature', before: null, after: 'Software' },
      { field: 'amount', year: 2026, before: 10000, after: 12000 },
    ]), context);
    expect(lines.map((line) => [line.label, line.before, line.after])).toEqual([
      ['Label', 'Trainig', 'Training'],
      ['Cost pool', '—', 'Software'],
      ['Amount 2026', '10,000', '12,000'],
    ]);
  });

  it('tells the creation of an entered cost from its deletion', () => {
    const entry = (action: string, change: RecordHistoryChange) => ({ ...item({ kind: 'cost_item', label: 'Passage' }, [change]), action });
    expect(historyChildTitle(entry('create', { field: 'amount', year: 2026, after: 500 }), t)).toBe('Entered cost Passage added');
    expect(historyChildTitle(entry('delete', { field: 'amount', year: 2026, before: 500 }), t)).toBe('Entered cost Passage deleted');
    expect(historyChildTitle(entry('update', { field: 'amount', year: 2026, before: 400, after: 500 }), t)).toBeNull();
  });

  it('titles a photo of the budget by its kind in plain words, and gives its total', () => {
    const photo = (kind: string) => ({
      ...item({ kind: 'cost_baseline' }, [{ field: 'cost_baseline_kind', after: kind }, { field: 'cost_baseline_total', after: 18200 }]),
      action: 'create',
    });
    expect(['first', 'manual', 'redone'].map((kind) => historyChildTitle(photo(kind), t))).toEqual([
      'Budget frozen at the first move to In progress',
      'Budget frozen by hand',
      'Budget frozen again',
    ]);
    expect(historyLines(photo('manual'), context).map((line) => [line.label, line.before, line.after])).toEqual([['Total', undefined, '18,200']]);
    expect(historySubjectText({ kind: 'cost_baseline' }, t)).toBe('Budget');
  });
});

describe('project history entries', () => {
  const fr = i18n.getFixedT('fr', ['admin', 'ops', 'common', 'portfolio']) as unknown as Translate;
  const en = i18n.getFixedT('en', ['admin', 'ops', 'common', 'portfolio']) as unknown as Translate;
  const jane = { kind: 'user', id: ID, label: 'Jane Doe' };

  it('names a phase, a milestone, a time entry and a team member as they are added or removed', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'phase', event: 'added', after: 'Design' },
      { field: 'milestone', event: 'removed', before: 'Go-live' },
      { field: 'time_entry', event: 'added', after: jane },
      { field: 'it_team', event: 'added', after: jane },
      { field: 'business_team', event: 'removed', before: { hidden: true, kind: 'user' } },
    ];
    expect(historyLines(item({ kind: 'team' }, changes), { t: en, locale: 'en' }).map((line) => line.text)).toEqual([
      'Phase added: Design',
      'Milestone removed: Go-live',
      'Time entry added: Jane Doe',
      'IT team member added: Jane Doe',
      'Business team member removed: a user',
    ]);
    const frLines = historyLines(item({ kind: 'phase' }, changes.slice(0, 1)), { t: fr, locale: 'fr' });
    expect(frLines[0].text).toMatch(/^Phase ajoutée\u00a0: Design$/);
  });

  it('titles an updated phase or milestone by its name', () => {
    expect(historySubjectText({ kind: 'phase', label: 'Design' }, en)).toBe('Design');
    expect(historySubjectText({ kind: 'milestone', label: 'Go-live' }, en)).toBe('Go-live');
    expect(historySubjectText({ kind: 'phase' }, en)).toBeNull();
  });

  it('reads a scoring criterion by its name and options, never an identifier', () => {
    const lines = historyLines(item({ kind: 'record' }, [
      { field: 'criterion', dimension: 'Strategic fit', before: 'Low', after: 'High' },
      { field: 'criterion', dimension: null, before: 'High', after: { hidden: true, kind: 'criterion_value', deleted: true } },
    ]), { t: en, locale: 'en' });
    expect(lines).toEqual([
      { label: 'A criterion', before: 'High', after: 'a deleted option' },
      { label: 'Criterion Strategic fit', before: 'Low', after: 'High' },
    ]);
    expect(JSON.stringify(lines)).not.toContain(ID);
  });

  it('reads a link whose address changed under its label, from the old address to the new', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'link', dimension: 'Specification', before: 'https://a.example/spec', after: 'https://b.example/spec' },
      { field: 'link', event: 'added', after: 'Doc (https://example.invalid/two)' },
    ];
    expect(historyLines(item({ kind: 'link' }, changes), { t: en, locale: 'en' })).toEqual([
      { label: 'Link Specification changed', before: 'https://a.example/spec', after: 'https://b.example/spec' },
      { text: 'Link added: Doc (https://example.invalid/two)' },
    ]);
    const frLines = historyLines(item({ kind: 'link' }, changes.slice(0, 1)), { t: fr, locale: 'fr' });
    expect(frLines[0].label).toBe('Lien Specification modifié');
  });

  it('reads an effort share as a percentage, under the person', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'effort_allocation_it', dimension: 'Jane Doe', before: 40, after: 60 },
      { field: 'effort_allocation_business', dimension: null, before: null, after: 25 },
    ];
    expect(historyLines(item({ kind: 'team' }, changes), { t: en, locale: 'en' })).toEqual([
      { label: 'Business effort share, a user', before: '—', after: '25%' },
      { label: 'IT effort share, Jane Doe', before: '40%', after: '60%' },
    ]);
    const frLine = historyLines(item({ kind: 'team' }, changes.slice(0, 1)), { t: fr, locale: 'fr' })[0];
    expect(frLine.after).toBe('60\u00a0%');
  });

  it('names the edited document by the label of its screen', () => {
    const lines = (slot: string, t: Translate, locale: string) =>
      historyLines(item({ kind: 'document' }, [{ field: 'document_updated', after: slot }]), { t, locale }).map((line) => line.text);
    expect(lines('purpose', en, 'en')).toEqual(['Document modified: Purpose']);
    expect(lines('risks_mitigations', en, 'en')).toEqual(['Document modified: Risks']);
    expect(lines('purpose', fr, 'fr')[0]).toMatch(/Objectif$/);
    expect(lines('specification', en, 'en')).toEqual(['Document modified']);
  });
});

describe('request history entries', () => {
  const fr = i18n.getFixedT('fr', ['admin', 'ops', 'common', 'portfolio']) as unknown as Translate;
  const en = i18n.getFixedT('en', ['admin', 'ops', 'common', 'portfolio']) as unknown as Translate;
  const task = { kind: 'task', id: ID, label: 'Follow up', reference: 'T-4' };

  it('reads the request fields with its screen labels, the rich texts as changed only', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'origin_task_id', after: task },
      { field: 'origin_task_id', before: { hidden: true, kind: 'task', deleted: true }, after: null },
      { field: 'status', before: 'pending_review', after: 'candidate' },
      { field: 'current_situation', text: 'currentSituationChanged' },
      { field: 'feasibility_review', text: 'feasibilityReviewChanged' },
    ];
    const read = (t: Translate, locale: string) => historyLines(item({ kind: 'record' }, changes), { t, locale, table: 'portfolio_requests' });
    expect(read(en, 'en')).toEqual([
      { label: 'Created from task', after: 'Follow up (T-4)' },
      { label: 'Created from task', before: 'a deleted task', after: '—' },
      { text: 'Current situation changed' },
      { text: 'Feasibility review changed' },
      { label: 'Status', before: 'Pending review', after: 'Candidate' },
    ]);
    const frLines = read(fr, 'fr');
    expect(frLines[0]).toEqual({ label: 'Créée depuis la tâche', after: 'Follow up (T-4)' });
    expect(frLines[4]).toEqual({ label: 'Statut', before: 'En attente de revue', after: 'Candidat' });
    expect(frLines[3]).toEqual({ text: 'Situation actuelle modifiée' });
  });

  it('names a business process and a request dependency as the request adds them', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'business_process', event: 'added', after: { kind: 'business_process', id: ID, label: 'Order to cash' } },
      { field: 'dependency', event: 'added', after: { kind: 'request', id: ID, label: 'Request Beta', reference: 'REQ-12' } },
    ];
    expect(historyLines(item({ kind: 'business_process' }, changes), { t: en, locale: 'en' }).map((line) => line.text)).toEqual([
      'Business process added: Order to cash',
      'Dependency added: Request Beta (REQ-12)',
    ]);
    expect(historyLines(item({ kind: 'business_process' }, changes.slice(0, 1)), { t: fr, locale: 'fr' })[0].text)
      .toMatch(/ : Order to cash$/);
  });
});

describe('costed line causes of a budget input (H1)', () => {
  const fr = i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate;
  const frContext: HistoryTextContext = { t: fr, locale: 'fr' };
  const input = (changes: RecordHistoryChange[]) => item({ kind: 'round_input', label: 'planned' }, changes);

  it('names each property of a costed line that moved, with the line', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'line_calendar', line: 'Consultant', lineNumber: 1, before: 'France', after: 'Germany' },
      { field: 'line_calendar', line: 'Consultant', lineNumber: 1, before: null, after: { hidden: true, kind: 'calendar' } },
      { field: 'line_quantity', line: 'Consultant', lineNumber: 1, before: '1', after: '2.5' },
      { field: 'line_unit', line: 'Consultant', lineNumber: 1, before: 'days', after: 'people' },
      { field: 'line_unit_price', line: 'Consultant', lineNumber: 1, before: '12000', after: '12450.5' },
      { field: 'line_price_basis', line: 'Consultant', lineNumber: 1, before: 'per_day', after: 'per_month' },
      { field: 'line_frequency', lineNumber: 2, before: 'per_month', after: 'once' },
      { field: 'line_days_per_month', line: 'Consultant', lineNumber: 1, before: null, after: '5' },
      {
        field: 'line_period', line: 'Consultant', lineNumber: 1,
        before: { start: '2026-02-01', end: '2026-10-30' }, after: { start: '2026-03-20', end: '2026-03-20' },
      },
    ];
    expect(historyLines(input(changes), context)).toEqual([
      { label: 'Costed line Consultant, calendar', before: 'France', after: 'Germany' },
      { label: 'Costed line Consultant, calendar', before: 'No calendar', after: 'a working-day calendar' },
      { label: 'Costed line Consultant, quantity', before: '1', after: '2.5' },
      { label: 'Costed line Consultant, unit', before: 'days', after: 'people' },
      { label: 'Costed line Consultant, unit price', before: '12,000', after: '12,450.5' },
      { label: 'Costed line Consultant, price per', before: 'per day', after: 'per month' },
      { label: 'Costed line no. 2, how often', before: 'per month', after: 'once' },
      { label: 'Costed line Consultant, days per month', before: 'Full time', after: '5' },
      { label: 'Costed line Consultant, period', before: '1 Feb 26 to 30 Oct 26', after: '20 Mar 26' },
    ]);
    expect(historyLines(input(changes.slice(0, 1).concat(changes.slice(4, 5), changes.slice(7, 9))), frContext)).toEqual([
      { label: 'Ligne chiffrée Consultant, calendrier', before: 'France', after: 'Germany' },
      { label: 'Ligne chiffrée Consultant, prix unitaire', before: '12\u202f000', after: '12\u202f450,5' },
      { label: 'Ligne chiffrée Consultant, jours par mois', before: 'Temps plein', after: '5' },
      { label: 'Ligne chiffrée Consultant, période', before: 'du 1er févr. 26 au 30 oct. 26', after: '20 mars 26' },
    ]);
  });

  it('gives the working days of a calendar per year when the lines are used again', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'calendar_days', calendar: 'France', year: 2027, before: '218', after: '217' },
      { field: 'calendar_days', calendar: null, year: 2027, before: '218', after: '217.5' },
    ];
    expect(historyLines(input(changes), context)).toEqual([
      { label: 'Working days of France 2027', before: '218', after: '217' },
      { label: 'Working days 2027', before: '218', after: '217.5' },
    ]);
    expect(historyLines(input(changes.slice(0, 1)), frContext)).toEqual([
      { label: 'Jours ouvrés de France 2027', before: '218', after: '217' },
    ]);
  });

  it('writes the full-time equivalent of the input with the decimal mark of the language', () => {
    const changes: RecordHistoryChange[] = [{ field: 'fte', before: '0.86', after: '2.36' }];
    expect(historyLines(input(changes), frContext)).toEqual([{ label: 'ETP', before: '0,86', after: '2,36' }]);
    expect(historyLines(input(changes), context)).toEqual([{ label: 'FTE', before: '0.86', after: '2.36' }]);
    expect(historyLines(input([{ field: 'fte', before: null, after: '2.00' }]), frContext)).toEqual([
      { label: 'ETP', before: '—', after: '2,00' },
    ]);
  });

  it('says which calendar a column copy replaced, with the words of the copy preview', () => {
    const changes: RecordHistoryChange[] = [
      { field: 'planned', before: 1000, after: 1200, year: 2027, sourceYear: 2026, sourceColumn: 'planned', percentageIncrease: '0' },
      { field: 'line_calendar_replaced', line: 'Consultant', lineNumber: 1, year: 2027, before: 'France', after: 'France standard' },
      { field: 'line_calendar_missing', lineNumber: 2, year: 2027, before: 'Old' },
      { field: 'line_calendar_disabled', line: 'Licences', lineNumber: 3, after: 'Retired' },
    ];
    const lines = historyLines(item({ kind: 'record' }, changes), context);
    expect(lines.slice(1)).toEqual([
      { text: 'Consultant: France has no working days for 2027, uses France standard instead.' },
      { text: 'Line 2: Old has no working days for 2027 and no replacement calendar. The amounts are copied without recalculation.' },
      { text: 'Licences: Retired is disabled and is still used.' },
    ]);
  });

  it('keeps the added and removed lines and the new order as they read before', () => {
    expect(historyLines(input([
      { field: 'line', event: 'added', after: 'Database' },
      { field: 'line', event: 'removed', before: 'Licences' },
      { field: 'lines', before: 2, after: 2, changed: true },
    ]), context)).toEqual([
      { text: 'Costed line added: Database' },
      { text: 'Costed line removed: Licences' },
      { text: 'Costed lines: distribution changed' },
    ]);
  });
});

describe('history of a person and of a role', () => {
  const people: HistoryTextContext = { t, locale: 'en', table: 'users' };
  const roles: HistoryTextContext = { t, locale: 'en', table: 'roles' };
  const frenchPeople: HistoryTextContext = {
    t: i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate,
    locale: 'fr',
    table: 'users',
  };

  it('names the roles under their shown name, and the main role when it changed', () => {
    const entry = item({ kind: 'set' }, [
      { field: 'role', event: 'added', after: 'Budget Administrator' },
      { field: 'role', event: 'removed', before: 'Buyers' },
      { field: 'role', event: 'added', after: null },
      { field: 'primary_role', before: 'Buyers', after: 'Budget Administrator' },
    ]);
    expect(historyLines(entry, people)).toEqual([
      { text: 'Role added: Budget Administrator' },
      { text: 'Role removed: Buyers' },
      { text: 'Role added: a role' },
      { label: 'Main role', before: 'Buyers', after: 'Budget Administrator' },
    ]);
    expect(historyLines(entry, frenchPeople)[0]).toEqual({ text: 'Rôle ajouté : Administrateur budget' });
  });

  it('names the main role by the role the person\'s record names, a deleted one said so', () => {
    const budgetAdministrator = { kind: 'role', id: '11111111-1111-4111-8111-111111111111', label: 'Budget Administrator' };
    const lines = (before: unknown, after: unknown, context = people) =>
      historyLines(item({ kind: 'record' }, [{ field: 'primary_role', before, after }]), context);
    expect(lines(budgetAdministrator, { hidden: true, kind: 'role', deleted: true })).toEqual([
      { label: 'Main role', before: 'Budget Administrator', after: 'a deleted role' },
    ]);
    expect(lines({ hidden: true, kind: 'role' }, budgetAdministrator, frenchPeople)).toEqual([
      { label: 'Rôle principal', before: 'un rôle', after: 'Administrateur budget' },
    ]);
    const created = { ...item({ kind: 'record' }, [{ field: 'primary_role', after: budgetAdministrator }]), action: 'create' };
    expect(historyLines(created, people)).toEqual([{ label: 'Main role', after: 'Budget Administrator' }]);
  });

  it('names the data access mode and each node with its level', () => {
    expect(historyLines(item({ kind: 'set' }, [
      { field: 'data_access_mode', before: 'all', after: 'limited' },
      { field: 'data_access_node', event: 'added', node: { type: 'company', name: 'Alpha Spain' }, access: 'edit' },
      { field: 'data_access_node', event: 'removed', node: { type: 'all', name: null }, access: 'read' },
      { field: 'data_access_node', node: { type: 'cost_center', name: 'Infrastructure', code: 'INF' }, before: 'read', after: 'edit' },
    ]), people)).toEqual([
      { label: 'Data access', before: 'All data', after: 'Limited' },
      { text: 'Data access added: Alpha Spain (Edit)' },
      { text: 'Data access removed: Everything (Read)' },
      { label: 'Access to Infrastructure (INF)', before: 'Read', after: 'Edit' },
    ]);
  });

  it('names the status and the account type as the users screen does', () => {
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'status', before: 'invited', after: 'enabled' },
      { field: 'external_auth_provider', before: null, after: 'entra' },
      { field: 'job_title', before: 'CFO', after: 'CEO' },
    ]), people)).toEqual([
      { label: 'Account type', before: 'Local', after: 'Microsoft Entra' },
      { label: 'Job title', before: 'CFO', after: 'CEO' },
      { label: 'Status', before: 'Invited', after: 'Enabled' },
    ]);
  });

  it('names a role\'s rights right by right, with the levels of the roles screen, and its copy source', () => {
    const entry = { ...item({ kind: 'record' }, [
      { field: 'role_name', after: 'Buyers (copy)' },
      { field: 'duplicated_from', after: 'Buyers' },
      { field: 'permission', event: 'added', resource: 'budget', after: 'member' },
      { field: 'permission', event: 'removed', resource: 'tasks', before: 'reader' },
      { field: 'permission', resource: 'contracts', before: 'reader', after: 'admin' },
      { field: 'permission', resource: 'reporting', before: null, after: 'reader' },
    ]), action: 'create' };
    expect(historyLines(entry, roles)).toEqual([
      { label: 'Role name', after: 'Buyers (copy)' },
      { text: 'Copied from Buyers' },
      { text: 'Permission added: Budget (Member)' },
      { text: 'Permission removed: Tasks (Reader)' },
      { label: 'Contracts', before: 'Reader', after: 'Admin' },
      // A side with no right reads as the roles page shows it.
      { label: 'Reporting', before: 'None', after: 'Reader' },
    ]);
  });
  it('names a person\'s job title with the word of the user form, a contact\'s with its own', () => {
    const jobTitle = (language: string, table: string) => historyLines(item({ kind: 'record' }, [
      { field: 'job_title', before: 'CFO', after: 'CEO' },
    ]), { t: i18n.getFixedT(language, ['admin', 'ops', 'common']) as unknown as Translate, locale: language, table })[0].label;
    expect(['en', 'fr', 'de', 'es'].map((language) => jobTitle(language, 'users'))).toEqual(['Job title', 'Poste', 'Position', 'Cargo']);
    expect(['en', 'fr', 'de', 'es'].map((language) => jobTitle(language, 'contacts'))).toEqual(['Job title', 'Fonction', 'Funktion', 'Cargo']);
  });

  it('names a person\'s role_id in the audit log as the main role, as the history does', () => {
    const label = (language: string) => auditFieldLabel('role_id', i18n.getFixedT(language, ['admin']) as unknown as Translate);
    expect(['en', 'fr', 'de', 'es'].map(label)).toEqual(['Main role', 'Rôle principal', 'Hauptrolle', 'Rol principal']);
  });

  it('names a right the roles screen does not show in words, never by its code', () => {
    expect(historyLines(item({ kind: 'record' }, [
      { field: 'permission', event: 'added', resource: 'projects', after: 'reader' },
      { field: 'permission', resource: 'projects', before: 'reader', after: 'admin' },
    ]), roles)).toEqual([
      { text: 'Permission added: Former permission (Reader)' },
      { label: 'Former permission', before: 'Reader', after: 'Admin' },
    ]);
  });
});

describe('a writer\'s flag in the History tab', () => {
  it('reads as a sentence, as in the audit log detail, never as "— → Yes"', () => {
    const tFr = i18n.getFixedT('fr', ['admin', 'ops', 'common']) as unknown as Translate;
    const entry = item({ kind: 'record' }, [
      { field: 'protocols_changed', before: null, after: true },
      { field: 'servers_changed', after: true },
    ]);
    expect(historyLines(entry, { t: tFr, locale: 'fr', table: 'connections' })).toEqual([
      { text: 'Protocoles modifiés' },
      { text: auditFieldLabel('servers_changed', tFr, 'connections') },
    ]);
    expect(historyLines(entry, { t, locale: 'en', table: 'connections' })[0]).toEqual({ text: 'Protocols changed' });
  });
});

describe('history of an asset', () => {
  it('names the asset\'s fields and those of its hardware and support sheets as the asset page does', () => {
    const asset = { t, locale: 'en', table: 'assets' };
    const label = (subject: RecordHistoryItem['subject'], field: string) =>
      historyLines(item(subject, [{ field, before: 'a', after: 'b' }]), asset)[0]?.label;
    expect(label({ kind: 'record' }, 'provider')).toBe('Hosting type');
    expect(label({ kind: 'record' }, 'notes')).toBe('Description');
    expect(label({ kind: 'hardware' }, 'notes')).toBe('Notes');
    expect(label({ kind: 'support' }, 'notes')).toBe('Notes');
    const tDe = i18n.getFixedT('de', ['admin', 'ops', 'common']) as unknown as Translate;
    const lineDe = (subject: RecordHistoryItem['subject'], field: string) =>
      historyLines(item(subject, [{ field, before: 'a', after: 'b' }]), { t: tDe, locale: 'de', table: 'assets' })[0]?.label;
    expect(lineDe({ kind: 'hardware' }, 'rack_unit')).toBe('Höheneinheit');
    expect(lineDe({ kind: 'support' }, 'support_expiry')).toBe('Ablauf des Supports');
  });
});

describe('a link moved to another version', () => {
  it('reads under the name at the other end of the link', () => {
    expect(historyLines(item({ kind: 'asset' }, [
      { field: 'link_version', dimension: 'ubuntu-01', before: '22.04', after: '22.04 LTS' },
    ]), context)).toEqual([{ label: 'ubuntu-01', before: '22.04', after: '22.04 LTS' }]);
    expect(historyLines(item({ kind: 'application' }, [
      { field: 'link_version', dimension: { hidden: true, kind: 'application' }, before: '8', after: '8.0' },
    ]), context)).toEqual([{ label: 'an application', before: '8', after: '8.0' }]);
  });
});

describe('a task moved from one record to another', () => {
  const task = { kind: 'task', id: ID, label: 'Audit', reference: 'T-12' };
  const portal = { kind: 'project', id: ID, label: 'Portal', reference: 'PRJ-3' };
  const lines = (language: string, change: RecordHistoryChange) => historyLines(item({ kind: 'task' }, [change]), {
    t: i18n.getFixedT(language, ['admin', 'ops', 'common']) as unknown as Translate, locale: language, table: 'portfolio_projects',
  });

  it('names the other record on both sides, in the four languages', () => {
    const sides = (language: string) => [
      lines(language, { field: 'task', event: 'removed', before: task, movedTo: portal }),
      lines(language, { field: 'task', event: 'added', after: task, movedFrom: portal }),
    ].map((side) => side[0]?.text);
    expect(sides('en')).toEqual(['Task removed: Audit (T-12), moved to Portal (PRJ-3)', 'Task added: Audit (T-12), moved from Portal (PRJ-3)']);
    expect(sides('fr')).toEqual(['Tâche retirée\u00a0: Audit (T-12), déplacée vers Portal (PRJ-3)', 'Tâche ajoutée\u00a0: Audit (T-12), déplacée depuis Portal (PRJ-3)']);
    expect(sides('de')).toEqual(['Aufgabe entfernt: Audit (T-12), neue Zuordnung: Portal (PRJ-3)', 'Aufgabe hinzugefügt: Audit (T-12), bisherige Zuordnung: Portal (PRJ-3)']);
    expect(sides('es')).toEqual(['Tarea retirada: Audit (T-12), movida a Portal (PRJ-3)', 'Tarea añadida: Audit (T-12), movida desde Portal (PRJ-3)']);
  });

  it('says the kind of a record the reader may not open, or one deleted since', () => {
    expect(lines('en', { field: 'task', event: 'removed', before: task, movedTo: { hidden: true, kind: 'contract' } }))
      .toEqual([{ text: 'Task removed: Audit (T-12), moved to a contract' }]);
    expect(lines('fr', { field: 'task', event: 'added', after: task, movedFrom: { hidden: true, kind: 'project', deleted: true } }))
      .toEqual([{ text: 'Tâche ajoutée\u00a0: Audit (T-12), déplacée depuis un projet supprimé' }]);
  });

  it('keeps the short sentence for a task attached or detached', () => {
    expect(lines('en', { field: 'task', event: 'removed', before: task })).toEqual([{ text: 'Task removed: Audit (T-12)' }]);
    expect(lines('en', { field: 'task', event: 'added', after: task })).toEqual([{ text: 'Task added: Audit (T-12)' }]);
  });
});

describe('the order of the fields of an entry', () => {
  // A supplier with five fields changed, in the order the server sends them.
  const fields = ['name', 'erp_supplier_id', 'commercial_contact_id', 'notes', 'active'];
  const before = Object.fromEntries(fields.map((field) => [field, 'a']));
  const after = Object.fromEntries(fields.map((field) => [field, 'b']));

  it('is the one of the audit log, in every language', () => {
    for (const locale of ['en', 'fr', 'de', 'es']) {
      const translate = i18n.getFixedT(locale, ['admin', 'ops', 'common']) as unknown as Translate;
      const log = sortAuditFields(auditFields({ action: 'update', table_name: 'suppliers', before_json: before, after_json: after }), translate, locale, 'suppliers')
        .rows.map((row) => auditRowLabel(row, translate, undefined, 'suppliers'));
      const history = historyLines(item({ kind: 'record' }, fields.map((field) => ({ field, before: 'a', after: 'b' }))), { t: translate, locale, table: 'suppliers' })
        .map((line) => line.label);
      expect(log, locale).toHaveLength(5);
      expect(history, locale).toEqual(log);
    }
  });

  it('sorts a value that only says it changed by its field, and leaves the events in their place', () => {
    const lines = historyLines(item({ kind: 'record' }, [
      { field: 'status', before: 'enabled', after: 'disabled' },
      { field: 'contact', event: 'added', after: { kind: 'contact', id: ID, label: 'Cora' } },
      { field: 'description', text: 'descriptionChanged' },
    ]), context);
    expect(lines.map((line) => line.text ?? line.label)).toEqual(['Description changed', 'Contact added: Cora', 'Status']);
  });
});

describe('the codes of an asset', () => {
  it('reads each coded field with the word its page shows', () => {
    const words: Record<string, string> = {
      'domains.corp': 'Head office network', 'serverKinds.vm': 'Virtual machine', 'serverProviders.aws': 'Amazon Web Services',
      'adminZones.t0': 'Tier 0',
    };
    const catalogLabel = ((list: string, code: string) => words[`${list}.${code}`] ?? null) as HistoryTextContext['catalogLabel'];
    const value = (field: string, after: string) => historyLines(item({ kind: 'record' }, [{ field, before: null, after }]), { ...context, table: 'assets', catalogLabel })[0]?.after;
    expect(value('domain', 'corp')).toBe('Head office network');
    expect(value('kind', 'vm')).toBe('Virtual machine');
    expect(value('provider', 'aws')).toBe('Amazon Web Services');
    expect(value('admin_zone', 't0')).toBe('Tier 0');
    expect(value('environment', 'prod')).toBe('Prod');
    // Free texts of the page.
    expect(value('zone', 'eu-west-3a')).toBe('eu-west-3a');
    expect(value('region', 'eu-west-3')).toBe('eu-west-3');
  });
});
