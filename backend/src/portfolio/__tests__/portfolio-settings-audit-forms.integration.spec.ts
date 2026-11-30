// @database-spec
import 'dotenv/config';
import { assertWriterCases } from '../../audit/__tests__/audit-fixture-forms';
import { captureAudit, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { PortfolioCriteriaService } from '../portfolio-criteria.service';
import { PortfolioPhaseTemplatesService } from '../portfolio-phase-templates.service';

/**
 * The scoring criteria and the phase templates write their entries in the forms the web app's audit
 * detail fixture holds for them (`audit-object-payloads.json`): no more, no less.
 */

const none = undefined as any;

async function testCriteriaForms() {
  const audit = captureAudit();
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'criteria-forms');
    const opts = { manager: runner.manager };
    const service = new PortfolioCriteriaService(none, none, none, none, audit as any);
    const created: any = await service.create({ name: 'Strategic fit', values: [{ label: 'Low' }, { label: 'High' }] }, tenantId, null, opts);
    // A flag changed, then the scale changed: a value renamed, one added.
    await service.update(created.id, { inverted: true }, tenantId, null, opts);
    const values = (created.values as Array<{ id: string; label: string }>).map((value) => ({ id: value.id, label: value.label === 'Low' ? 'Weak' : value.label }));
    await service.update(created.id, { values: [...values, { label: 'Critical' }] }, tenantId, null, opts);
  });
  const of = (action: string) => audit.entries.filter((entry) => entry.table === 'portfolio_criteria' && entry.action === action);
  assertWriterCases('portfolio_criteria', 'portfolio/portfolio-criteria.service.ts#PortfolioCriteriaService.create', of('create'));
  assertWriterCases('portfolio_criteria', 'portfolio/portfolio-criteria.service.ts#PortfolioCriteriaService.update', of('update'));
}

async function testPhaseTemplateForms() {
  const audit = captureAudit();
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'phase-forms');
    const opts = { manager: runner.manager };
    const service = new PortfolioPhaseTemplatesService(none, none, audit as any);
    const created: any = await service.create({ name: 'Delivery', items: [{ name: 'Build', has_milestone: true, milestone_name: 'Go live' }] }, tenantId, null, opts);
    const [item] = created.items as Array<{ id: string; name: string }>;
    await service.update(created.id, { items: [{ id: item.id, name: item.name, has_milestone: false }] }, tenantId, null, opts);
  });
  const of = (action: string) => audit.entries.filter((entry) => entry.table === 'portfolio_phase_templates' && entry.action === action);
  assertWriterCases('portfolio_phase_templates', 'portfolio/portfolio-phase-templates.service.ts#PortfolioPhaseTemplatesService.create', of('create'));
  assertWriterCases('portfolio_phase_templates', 'portfolio/portfolio-phase-templates.service.ts#PortfolioPhaseTemplatesService.update', of('update'));
}

void runSpecs('portfolio settings audit forms', [
  ['scoring criteria', testCriteriaForms],
  ['phase templates', testPhaseTemplateForms],
]);
