import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import type { Translate } from './auditLogLabels';
import { auditFieldLabel, auditFields, auditRowLabel, sortAuditFields } from './auditLogValues';

const tEn = i18n.getFixedT('en', 'admin') as unknown as Translate;
const tFr = i18n.getFixedT('fr', 'admin') as unknown as Translate;

describe('audit log detail: a field label follows its table', () => {
  it('names a person\'s job title as the user form does, a contact\'s as the contact form does', () => {
    expect(auditFieldLabel('job_title', tFr, 'users')).toBe('Poste');
    expect(auditFieldLabel('job_title', tEn, 'users')).toBe('Job title');
    expect(auditFieldLabel('job_title', tFr, 'contacts')).toBe('Fonction');
    expect(auditFieldLabel('job_title', tFr)).toBe('Fonction');
  });

  it('reads the six other table rules of the history', () => {
    expect(auditFieldLabel('nature', tEn, 'accounts')).toBe('Used for');
    expect(auditFieldLabel('owner_user_id', tEn, 'cost_centers')).toBe('Budget holder');
    expect(auditFieldLabel('parent_id', tEn, 'business_processes')).toBe('Parent process');
    expect(auditFieldLabel('creator_id', tEn, 'tasks')).toBe('Requestor');
    expect(auditFieldLabel('data_class', tEn, 'interfaces')).toBe('Data class');
    expect(auditFieldLabel('data_category', tEn, 'interfaces')).toBe('Data category');
  });

  it('labels and sorts the rows of the detail by their table', () => {
    const fields = sortAuditFields(auditFields({
      action: 'update',
      table_name: 'users',
      before_json: { job_title: 'Analyst', last_name: 'Doe' },
      after_json: { job_title: 'Lead', last_name: 'Dupont' },
    }), tFr, 'fr', 'users');
    expect(fields.rows.map((row) => auditRowLabel(row, tFr, undefined, 'users'))).toEqual(['Nom', 'Poste']);
  });
});
