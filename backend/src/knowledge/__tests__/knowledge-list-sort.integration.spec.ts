// @database-spec
import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { KnowledgeService } from '../knowledge.service';
import { Document } from '../document.entity';
import { DocumentFolder } from '../document-folder.entity';
import { IntegratedDocumentBinding } from '../integrated-document-binding.entity';
import { DocumentLibrary } from '../document-library.entity';
import { DocumentType } from '../document-type.entity';
import { DocumentVersion } from '../document-version.entity';
import { DocumentEditLock } from '../document-edit-lock.entity';
import { DocumentAttachment } from '../document-attachment.entity';
import { DocumentActivity } from '../document-activity.entity';
import { DocumentContributor } from '../document-contributor.entity';
import { DocumentClassification } from '../document-classification.entity';
import { DocumentReference } from '../document-reference.entity';
import { DocumentApplication } from '../document-application.entity';
import { DocumentAsset } from '../document-asset.entity';
import { DocumentProject } from '../document-project.entity';
import { DocumentRequest } from '../document-request.entity';
import { DocumentTask } from '../document-task.entity';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

/**
 * The knowledge list sorts on `item_ref` by its number (DOC-1 before DOC-10 before DOC-2).
 * The rows and the ids the navigation reads follow the same order, in both directions,
 * whatever the last-change dates say.
 */

function createKnowledgeService(manager: any) {
  return new KnowledgeService(
    manager.getRepository(Document),
    manager.getRepository(DocumentFolder),
    manager.getRepository(IntegratedDocumentBinding),
    manager.getRepository(DocumentLibrary),
    manager.getRepository(DocumentType),
    manager.getRepository(DocumentVersion),
    manager.getRepository(DocumentEditLock),
    manager.getRepository(DocumentAttachment),
    manager.getRepository(DocumentActivity),
    manager.getRepository(DocumentContributor),
    manager.getRepository(DocumentClassification),
    manager.getRepository(DocumentReference),
    manager.getRepository(DocumentApplication),
    manager.getRepository(DocumentAsset),
    manager.getRepository(DocumentProject),
    manager.getRepository(DocumentRequest),
    manager.getRepository(DocumentTask),
    {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
    dataSource,
    {} as any, {} as any, {} as any, {} as any,
  );
}

async function testSortByItemRef() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'know-sort');
    const [lib] = await runner.query(
      `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Docs', 'docs') RETURNING id`,
      [tenantId],
    );
    const libraryId = lib.id as string;
    const seedDocument = async (itemNumber: number, updatedAt: string) => {
      const [row] = await runner.query(
        `INSERT INTO documents (tenant_id, item_number, title, library_id, updated_at, created_at)
         VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz) RETURNING id`,
        [tenantId, itemNumber, `Document ${itemNumber}`, libraryId, updatedAt],
      );
      return row.id as string;
    };
    // The last-change dates run against the numbers.
    const d10 = await seedDocument(10, '2026-01-01T00:00:00Z');
    const d1 = await seedDocument(1, '2026-02-01T00:00:00Z');
    const d2 = await seedDocument(2, '2026-03-01T00:00:00Z');

    const svc = createKnowledgeService(runner.manager);
    const opts = { manager: runner.manager, tenantId };
    const rows = (sort: string) => svc.list({ page: 1, limit: 50, sort }, opts).then((page) => page.items.map((row: any) => row.id));
    const ids = (sort: string) => svc.listIds({ sort }, opts).then((page) => page.ids);

    assert.deepEqual(await rows('item_ref:ASC'), [d1, d2, d10], 'the rows follow the reference number upwards');
    assert.deepEqual(await rows('item_ref:DESC'), [d10, d2, d1], 'the rows follow the reference number downwards');
    assert.deepEqual(await ids('item_ref:ASC'), [d1, d2, d10], 'the ids follow the reference number upwards');
    assert.deepEqual(await ids('item_ref:DESC'), [d10, d2, d1], 'the ids follow the reference number downwards');
  });
}

void runSpecs('knowledge-list-sort', [
  ['testSortByItemRef', testSortByItemRef],
]);

void dataSource;
