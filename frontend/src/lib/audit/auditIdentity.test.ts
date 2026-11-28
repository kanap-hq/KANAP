import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Translate } from './auditLogLabels';
import { auditFields, sortAuditFields } from './auditLogValues';

const t = i18n.getFixedT('en', 'admin') as unknown as Translate;

/** An unfreeze of OPEX Budget 2029: only `is_frozen` changes. */
const unfreeze = {
  action: 'update',
  table_name: 'freeze_states',
  record_id: '11111111-1111-4111-8111-111111111111',
  before_json: { budget_year: 2029, scope: 'opex', column: 'budget', is_frozen: true },
  after_json: { budget_year: 2029, scope: 'opex', column: 'budget', is_frozen: false },
};

describe('audit identity fields', () => {
  it('says which freeze an update changed: its year, scope and column, once, ahead of the changed field', () => {
    const fields = sortAuditFields(auditFields(unfreeze), t, 'en');
    expect(fields.mode).toBe('change');
    expect(fields.rows).toEqual([{ key: 'is_frozen', before: true, after: false }]);
    expect(fields.identity).toEqual([
      { key: 'budget_year', value: 2029 },
      { key: 'scope', value: 'opex' },
      { key: 'column', value: 'budget' },
    ]);
  });

  it('keeps a master data freeze\'s empty column, and leaves the creation and the other tables as they are', () => {
    const departments = {
      ...unfreeze,
      before_json: { budget_year: 2029, scope: 'departments', column: null, is_frozen: false },
      after_json: { budget_year: 2029, scope: 'departments', column: null, is_frozen: true },
    };
    expect(auditFields(departments).identity).toEqual([
      { key: 'budget_year', value: 2029 },
      { key: 'scope', value: 'departments' },
      { key: 'column', value: null },
    ]);
    // A creation already shows every field.
    expect(auditFields({ ...unfreeze, action: 'create', before_json: null }).identity).toBeUndefined();
    expect(auditFields({ ...unfreeze, table_name: 'roles' }).identity).toBeUndefined();
  });
});
