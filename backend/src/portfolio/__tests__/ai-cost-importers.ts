/**
 * The only files of `src/ai` that import the services of a project's and a request's costs (lot
 * E3c-2): the builder of the `cost` block and Kad's two cost writes, from `src/`. The guards of
 * `portfolio-time-costs.spec.ts` and `portfolio-cost-rates-confidentiality.integration.spec.ts`
 * read this one list; a new importer comes with its test and its line here.
 */
export const AI_COST_IMPORTERS: readonly string[] = [
  'ai/ai-record-costs.service.ts',
  'ai/mutation/operations/add-cost-item.ai-mutation-operation.ts',
  'ai/mutation/operations/set-cost-share.ai-mutation-operation.ts',
];
