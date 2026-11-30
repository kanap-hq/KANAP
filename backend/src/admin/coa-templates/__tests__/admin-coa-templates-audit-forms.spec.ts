import { AdminCoaTemplatesService } from '../admin-coa-templates.service';
import { assertWriterCases } from '../../../audit/__tests__/audit-fixture-forms';

// The audit entries of a template's accounts (create, edit, delete, delete several) have the forms
// of the web app's audit detail fixture: its cases of these writers are what the routes' service
// writes. The repository is an in-memory stand-in: no database.

const HEADER = 'account_number;account_name;native_name;description;consolidation_account_number;consolidation_account_name;consolidation_account_description;status;nature';
const ROWS = [
  '606100;Fournitures;Fournitures non stockables;Small supplies;6000;Purchases;;enabled;opex',
  '606400;Fournitures administratives;;Small supplies;6000;Purchases;;enabled;opex',
  '615600;Maintenance;;;6150;Repairs;;enabled;opex',
];

async function main() {
  const template: any = { id: 't1', template_code: 'FR-PCG', version: '1.0', csv_payload: `﻿${HEADER}\n${ROWS.join('\n')}\n` };
  const repo: any = {
    manager: {},
    findOne: async () => template,
    save: async (entity: any) => Object.assign(template, entity),
  };
  const entries: Array<{ table: string; action: string; before?: unknown; after?: unknown }> = [];
  const svc = new AdminCoaTemplatesService(repo, { log: async (entry: any) => void entries.push(entry) } as any);

  await svc.createAccount('t1', { account_number: '606300', account_name: 'Fournitures d\'entretien', consolidation_account_number: '6000', consolidation_account_name: 'Purchases', nature: 'opex' }, 'u1');
  await svc.updateAccount('t1', '606100', { account_name: 'Petites fournitures' }, 'u1');
  await svc.deleteAccount('t1', '606300', 'u1');
  await svc.bulkDeleteAccounts('t1', ['606100', '606400'], 'u1');

  const by = (action: string, list: boolean) => entries.filter((entry) => entry.table === 'coa_template_accounts' && entry.action === action && Array.isArray(entry.before) === list);
  const writer = (method: string) => `admin/coa-templates/admin-coa-templates.service.ts#AdminCoaTemplatesService.${method}`;
  assertWriterCases('coa_template_accounts', writer('createAccount'), by('create', false));
  assertWriterCases('coa_template_accounts', writer('updateAccount'), by('update', false));
  assertWriterCases('coa_template_accounts', writer('deleteAccount'), by('delete', false));
  assertWriterCases('coa_template_accounts', writer('bulkDeleteAccounts'), by('delete', true));
  console.log('admin-coa-templates-audit-forms.spec.ts OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
