import type { MigrationInterface, QueryRunner } from 'typeorm';

const WORKFLOW_STATUSES = ['pending_review', 'pending_approval', 'changes_requested', 'approved', 'cancelled'];

async function workflowStatusCheck(runner: QueryRunner, statuses: string[]): Promise<void> {
  await runner.query('ALTER TABLE document_workflows DROP CONSTRAINT IF EXISTS chk_document_workflows_status');
  await runner.query(
    `ALTER TABLE document_workflows ADD CONSTRAINT chk_document_workflows_status
       CHECK (status IN (${statuses.map((status) => `'${status}'`).join(', ')}))`,
  );
}

/**
 * The unpublished text of a published document, in a table of its own: the `documents` row is what
 * the search, the assistant, the agents and the exports read, and it keeps the published text until
 * the draft is published.
 *
 * - `document_drafts`: at most one per document, with its own revision.
 * - `document_versions.version_number` may be null: a version without a number is automatic (the
 *   text as it was before a writing session), shown to those who can write the document.
 * - `document_edit_locks.text_written_at`: the first write of the text under this lock, null until
 *   then. It is what tells the start of a writing session.
 * - `document_workflows.status` accepts `reviewed`: a review with no approver, which publishes nothing.
 *
 * No row is rewritten, and it can run again.
 */
export class DocumentDrafts1856780000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE IF NOT EXISTS document_drafts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant(),
        document_id uuid NOT NULL,
        title text NOT NULL,
        summary text NULL,
        content_markdown text NOT NULL DEFAULT '',
        revision int NOT NULL DEFAULT 1,
        updated_by uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_document_drafts_tenant_document UNIQUE (tenant_id, document_id),
        CONSTRAINT fk_document_drafts_document
          FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
        CONSTRAINT fk_document_drafts_updated_by
          FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS ix_fk_document_drafts_document_id ON document_drafts (document_id);
      CREATE INDEX IF NOT EXISTS ix_fk_document_drafts_updated_by ON document_drafts (updated_by);
      DROP POLICY IF EXISTS document_drafts_tenant_isolation ON document_drafts;
      CREATE POLICY document_drafts_tenant_isolation ON document_drafts
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
      ALTER TABLE document_drafts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE document_drafts FORCE ROW LEVEL SECURITY;
    `);
    await runner.query('ALTER TABLE document_versions ALTER COLUMN version_number DROP NOT NULL');
    await runner.query('ALTER TABLE document_edit_locks ADD COLUMN IF NOT EXISTS text_written_at timestamptz NULL');
    await workflowStatusCheck(runner, [...WORKFLOW_STATUSES, 'reviewed']);
  }

  /** The drafts and the automatic versions go; a finished review without approval reads as cancelled. */
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE IF EXISTS document_drafts');
    await runner.query('ALTER TABLE document_edit_locks DROP COLUMN IF EXISTS text_written_at');
    // Migrations run without a tenant: the owner reads every row only while the policies are not forced on it.
    await runner.query('ALTER TABLE document_versions NO FORCE ROW LEVEL SECURITY');
    await runner.query('ALTER TABLE document_workflows NO FORCE ROW LEVEL SECURITY');
    const [versions]: Array<{ n: number }> = await runner.query(
      'WITH gone AS (DELETE FROM document_versions WHERE version_number IS NULL RETURNING 1) SELECT count(*)::int AS n FROM gone',
    );
    const [reviews]: Array<{ n: number }> = await runner.query(
      `WITH changed AS (UPDATE document_workflows SET status = 'cancelled' WHERE status = 'reviewed' RETURNING 1)
       SELECT count(*)::int AS n FROM changed`,
    );
    await runner.query('ALTER TABLE document_versions FORCE ROW LEVEL SECURITY');
    await runner.query('ALTER TABLE document_workflows FORCE ROW LEVEL SECURITY');
    await runner.query('ALTER TABLE document_versions ALTER COLUMN version_number SET NOT NULL');
    await workflowStatusCheck(runner, WORKFLOW_STATUSES);
    console.log(`[Migration] Document drafts removed: ${versions.n} automatic versions deleted, ${reviews.n} reviews cancelled`);
  }
}
