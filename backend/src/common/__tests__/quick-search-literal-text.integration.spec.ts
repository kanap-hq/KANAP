// @database-spec
import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { AccountsService } from '../../accounts/accounts.service';
import { AiEntityService } from '../../ai/ai-entity.service';
import { AuditService } from '../../audit/audit.service';
import { Application } from '../../applications/application.entity';
import { ApplicationsListService } from '../../applications/services/applications-list.service';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { Supplier } from '../../suppliers/supplier.entity';
import { SuppliersService } from '../../suppliers/suppliers.service';
import { TasksService } from '../../spend/tasks.service';
import { inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// The quick search (`q`) of four lists, read against a real database, each test in a transaction
// that is rolled back: tasks, applications, accounts and the knowledge documents; then the search
// of the assistant (`search_all`, the tool of `ai-tool.registry.ts`) on the same names. A search
// reads the typed value as it is: `\`, `%` and `_` are characters of it (`escapeLikePattern`), so
// they never act as wildcards of the LIKE pattern the search builds. A column filter of a column
// the search reads stays applied to it: the two lists that compose such a search answer the
// intersection of the search and of the filter. The column filters of the grids are covered by
// `pagination-text-filters.integration.spec.ts`.

/** Two records whose names differ by one wildcard character. */
const WITH_WILDCARD = '50% off';
const WITHOUT_WILDCARD = '50x off';

/** The two names, the wildcard one first: what a search of `50%` answers. */
const LITERAL_ONLY = [WITH_WILDCARD];
const BOTH = [WITH_WILDCARD, WITHOUT_WILDCARD].sort();

/** The mention picker of a document reads through the manager it is given. */
function knowledgeService(): KnowledgeService {
  // Every dependency the picker does not reach; it reads with the manager of the options.
  return new (KnowledgeService as any)(...Array.from({ length: 28 }, () => undefined));
}

/** The assistant's search: every family readable, the documents and the reference data left out. */
function assistantService(): AiEntityService {
  const knowledge = {
    searchMentionOptions: async () => ({ items: [], total: 0 }),
    listReadableLibraryIdsForUser: async () => null,
    getKnowledgeContextForEntity: async () => ({ access: 'granted', total: 0, groups: [] }),
  };
  const policy = {
    listReadableEntityTypes: async (_context: unknown, requested: string[]) => requested,
    adminFamiliesGap: async () => 'right',
    canReadEntityType: async () => true,
    canReadKnowledge: async () => true,
    assertEntityTypeReadAccess: async () => undefined,
  };
  return new AiEntityService(knowledge as any, policy as any);
}

async function run() {
  await runSpecs('quick-search-literal-text.integration.spec', [
    ['tasks', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-tasks');
        for (const [index, title] of [WITH_WILDCARD, WITHOUT_WILDCARD].entries()) {
          await runner.query(
            `INSERT INTO tasks (tenant_id, item_number, title, created_at) VALUES ($1, $2, $3, now())`,
            [tenantId, 8100 + index, title],
          );
        }
        const tasks = new TasksService(undefined as any);
        const opts = { manager: runner.manager, tenantId };
        const titles = async (q: string) => {
          const list = await tasks.list({ q, limit: '100' }, opts);
          assert.equal(list.total, list.items.length, `one page holds the whole list (q "${q}")`);
          return list.items.map((item: any) => item.title).sort();
        };
        assert.deepEqual(await titles('50%'), LITERAL_ONLY, 'the search of "50%" finds the name that holds it');
        assert.deepEqual(await titles('50'), BOTH, 'the search of "50" is unchanged');
      });
    }],
    ['applications', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-apps');
        for (const name of [WITH_WILDCARD, WITHOUT_WILDCARD]) {
          await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]);
        }
        const applications = new ApplicationsListService(runner.manager.getRepository(Application));
        const names = async (q: string) => {
          const list = await applications.list({ q, limit: '100' }, { manager: runner.manager, tenantId });
          assert.equal(list.total, list.items.length, `one page holds the whole list (q "${q}")`);
          return list.items.map((item: any) => item.name).sort();
        };
        assert.deepEqual(await names('50%'), LITERAL_ONLY, 'the search of "50%" finds the name that holds it');
        assert.deepEqual(await names('50'), BOTH, 'the search of "50" is unchanged');
      });
    }],
    ['accounts', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-accounts');
        const [chart] = await runner.query(
          `INSERT INTO chart_of_accounts (tenant_id, code, name, scope, country_iso) VALUES ($1, $2, $2, 'COUNTRY', 'FR') RETURNING id`,
          [tenantId, `QSA-${tenantId.slice(0, 8)}`],
        );
        for (const [index, name] of [WITH_WILDCARD, WITHOUT_WILDCARD].entries()) {
          await runner.query(
            `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, $3, $4)`,
            [tenantId, chart.id, 6100 + index, name],
          );
        }
        const audit = new AuditService(undefined as any);
        const accounts = new AccountsService(undefined as any, audit);
        const names = async (q: string) => {
          const list = await accounts.list({ q, limit: '100' }, { manager: runner.manager });
          assert.equal(list.total, list.items.length, `one page holds the whole list (q "${q}")`);
          return list.items.map((item: any) => item.account_name).sort();
        };
        assert.deepEqual(await names('50%'), LITERAL_ONLY, 'the search of "50%" finds the name that holds it');
        assert.deepEqual(await names('50'), BOTH, 'the search of "50" is unchanged');
      });
    }],
    ['the accounts search keeps the column filter of a column it reads', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-accounts-filter');
        const [chart] = await runner.query(
          `INSERT INTO chart_of_accounts (tenant_id, code, name, scope, country_iso) VALUES ($1, $2, $2, 'COUNTRY', 'FR') RETURNING id`,
          [tenantId, `QSF-${tenantId.slice(0, 8)}`],
        );
        const byName = new Map<string, string>();
        const seeded: Array<[number, string]> = [[6100, 'Plan comptable'], [6110, 'Plan de frais'], [6200, 'Achats frais']];
        for (const [number, name] of seeded) {
          const [row] = await runner.query(
            `INSERT INTO accounts (tenant_id, coa_id, account_number, account_name) VALUES ($1, $2, $3, $4) RETURNING id`,
            [tenantId, chart.id, number, name],
          );
          byName.set(name, row.id);
        }
        const accounts = new AccountsService(undefined as any, new AuditService(undefined as any));
        // A search of "plan" with a filter on the name holding "frais": one account holds both.
        const query = { q: 'plan', limit: '100', filters: JSON.stringify({ account_name: { filterType: 'text', type: 'contains', filter: 'frais' } }) };
        const opts = { manager: runner.manager };
        const list = await accounts.list(query, opts);
        assert.deepEqual(list.items.map((item: any) => item.account_name), ['Plan de frais'], 'the list answers the intersection of the search and of the filter');
        const ids = await accounts.listIds(query, opts);
        assert.deepEqual(ids.ids, [byName.get('Plan de frais')], 'the ids answer the same accounts as the list');
      });
    }],
    ['the suppliers search keeps the column filter of a column it reads', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-suppliers');
        const byName = new Map<string, string>();
        for (const name of ['Fromage Comptable', 'Fromage du Sud', 'Laiterie Comptable']) {
          const [row] = await runner.query(
            `INSERT INTO suppliers (tenant_id, name) VALUES ($1, $2) RETURNING id`,
            [tenantId, name],
          );
          byName.set(name, row.id);
        }
        const suppliers = new SuppliersService(runner.manager.getRepository(Supplier), undefined as any);
        // A search of "fromage" with a filter on the name holding "Comptable": one supplier holds both.
        const query = { q: 'fromage', limit: '100', filters: JSON.stringify({ name: { filterType: 'text', type: 'contains', filter: 'Comptable' } }) };
        const opts = { manager: runner.manager };
        const list = await suppliers.list(query, opts);
        assert.deepEqual(list.items.map((item: any) => item.name), ['Fromage Comptable'], 'the list answers the intersection of the search and of the filter');
        const ids = await suppliers.listIds(query, opts);
        assert.deepEqual(ids.ids, [byName.get('Fromage Comptable')], 'the ids answer the same suppliers as the list');
      });
    }],
    ['knowledge', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-knowledge');
        const [library] = await runner.query(
          `INSERT INTO document_libraries (tenant_id, name, slug, created_at, updated_at)
           VALUES ($1, $2, $3, now(), now()) RETURNING id`,
          [tenantId, 'Mention picker spec', `qs-knowledge-${tenantId.slice(0, 8)}`],
        );
        for (const [index, title] of [WITH_WILDCARD, WITHOUT_WILDCARD].entries()) {
          await runner.query(
            `INSERT INTO documents (tenant_id, item_number, title, library_id, status, created_at, updated_at)
             VALUES ($1, $2, $3, $4, 'draft', now(), now())`,
            [tenantId, 8200 + index, title, library.id],
          );
        }
        const knowledge = knowledgeService();
        const titles = async (q: string) => {
          const result = await knowledge.searchMentionOptions(
            { q, limit: '100' },
            { manager: runner.manager, tenantId, userId: null },
          );
          assert.equal(result.total, result.items.length, `one page holds the whole list (q "${q}")`);
          return result.items.map((item: any) => item.title).sort();
        };
        assert.deepEqual(await titles('50%'), LITERAL_ONLY, 'the search of "50%" finds the title that holds it');
        assert.deepEqual(await titles('50'), BOTH, 'the search of "50" is unchanged');
      });
    }],
    ['assistant', async () => {
      await inRolledBackTransaction(async (runner) => {
        const tenantId = await seedTenant(runner, 'qs-assistant');
        for (const name of [WITH_WILDCARD, WITHOUT_WILDCARD]) {
          await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]);
        }
        const service = assistantService();
        const context: any = {
          tenantId,
          // No user: no participation scope, every application of the tenant is readable.
          userId: null,
          isPlatformHost: false,
          surface: 'chat',
          authMethod: 'jwt',
          manager: runner.manager,
        };
        const labels = async (q: string) => {
          const result = await service.searchAll(context, { query: q, entity_types: ['applications'], limit: 100 });
          assert.equal(result.total, result.items.length, `one page holds the whole search (q "${q}")`);
          return result.items.map((item: any) => item.label).sort();
        };
        // Both paths of `search_all`: the unified index (the default) and the per-family SQL.
        assert.deepEqual(await labels('50%'), LITERAL_ONLY, 'the indexed search of "50%" finds the name that holds it');
        assert.deepEqual(await labels('50'), BOTH, 'the indexed search of "50" is unchanged');

        const previous = process.env.AI_SEARCH_INDEX_ENABLED;
        process.env.AI_SEARCH_INDEX_ENABLED = 'false';
        try {
          assert.deepEqual(await labels('50%'), LITERAL_ONLY, 'the family search of "50%" finds the name that holds it');
          assert.deepEqual(await labels('50'), BOTH, 'the family search of "50" is unchanged');
        } finally {
          if (previous === undefined) delete process.env.AI_SEARCH_INDEX_ENABLED;
          else process.env.AI_SEARCH_INDEX_ENABLED = previous;
        }
      });
    }],
  ]);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});