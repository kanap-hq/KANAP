import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * The text of a published document that is written and not published yet (one per document). The
 * `documents` row keeps the published text; only those who can write the document, and the
 * participants of its review in progress, read this one.
 */
@Entity('document_drafts')
@Index(['tenant_id', 'document_id'], { unique: true })
export class DocumentDraft {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('uuid')
  document_id!: string;

  @Column('text')
  title!: string;

  @Column('text', { nullable: true })
  summary!: string | null;

  @Column('text', { default: '' })
  content_markdown!: string;

  @Column('int', { default: 1 })
  revision!: number;

  @Column('uuid', { nullable: true })
  updated_by!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
