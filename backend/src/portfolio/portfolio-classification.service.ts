import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { PortfolioSource } from './portfolio-source.entity';
import { PortfolioCategory } from './portfolio-category.entity';
import { PortfolioStream } from './portfolio-stream.entity';
import { ensureStartingPortfolioClassification } from './starting-classification.seed';
import { tenantSeedLanguage } from '../analytics/recommended-dimensions.seed';
import { PortfolioTaskType, DEFAULT_TASK_TYPES } from './portfolio-task-type.entity';
import { checkIds, RecordInUseException, refusalsFrom, type DeleteRefusal, type UsageCount } from '../common/record-in-use';
import { duplicateNameException } from '../common/duplicate-name';
import { assertMemberMoveAllowed } from '../common/record-membership-moves';
import { writeAuditLog, writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import { assignFields } from './settings-fields';
import { isShippedLabelOf, shippedValueTaken, SHIPPED_TASK_TYPE_LABELS } from '../it-ops-settings/catalog-shipped-labels.data';

/** The classification lists whose items a check before the delete answers (`POST .../<kind>/delete-check`). */
export type ClassificationKind = 'sources' | 'categories' | 'streams' | 'task-types';

const CLASSIFICATION_TABLES: Record<ClassificationKind, string> = {
  sources: 'portfolio_sources',
  categories: 'portfolio_categories',
  streams: 'portfolio_streams',
  'task-types': 'portfolio_task_types',
};

type ClassificationRow = { id: string; name: string };

/** A classification item that records still name (`RECORD_USED_BY`, counted): disable it instead. */
function usedByRefusal(entity: string, name: string, usages: UsageCount[]): RecordInUseException | null {
  if (usages.length === 0) return null;
  return new RecordInUseException('RECORD_USED_BY', entity, name, usages);
}

interface CreateSourceDto {
  name: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface UpdateSourceDto {
  name?: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface CreateCategoryDto {
  name: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface UpdateCategoryDto {
  name?: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface CreateStreamDto {
  category_id: string;
  name: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface UpdateStreamDto {
  name?: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
  category_id?: string;
}

interface CreateTaskTypeDto {
  name: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

interface UpdateTaskTypeDto {
  name?: string;
  description?: string;
  is_active?: boolean;
  display_order?: number;
}

export interface CategoryWithStreams extends PortfolioCategory {
  streams: PortfolioStream[];
}

/** `userId`: the person who writes, named on the audit row of the write. */
type ServiceOpts = { manager?: EntityManager; userId?: string | null };

@Injectable()
export class PortfolioClassificationService {
  constructor(
    @InjectRepository(PortfolioSource)
    private sourceRepo: Repository<PortfolioSource>,
    @InjectRepository(PortfolioCategory)
    private categoryRepo: Repository<PortfolioCategory>,
    @InjectRepository(PortfolioStream)
    private streamRepo: Repository<PortfolioStream>,
    @InjectRepository(PortfolioTaskType)
    private taskTypeRepo: Repository<PortfolioTaskType>,
  ) {}

  // ============================================
  // Sources
  // ============================================

  async listSources(tenantId: string, opts?: ServiceOpts): Promise<PortfolioSource[]> {
    const repo = opts?.manager?.getRepository(PortfolioSource) ?? this.sourceRepo;
    return repo.find({
      where: { tenant_id: tenantId },
      order: { name: 'ASC' },
    });
  }

  async getSource(id: string, tenantId: string, opts?: ServiceOpts): Promise<PortfolioSource | null> {
    const repo = opts?.manager?.getRepository(PortfolioSource) ?? this.sourceRepo;
    return repo.findOne({
      where: { id, tenant_id: tenantId },
    });
  }

  async createSource(tenantId: string, data: CreateSourceDto, opts?: ServiceOpts): Promise<PortfolioSource> {
    const mg = opts?.manager ?? this.sourceRepo.manager;
    const repo = mg.getRepository(PortfolioSource);

    // Check for duplicate name
    const existing = await repo.findOne({
      where: { tenant_id: tenantId, name: data.name },
    });
    if (existing) {
      throw duplicateNameException(`Source with name "${data.name}" already exists`);
    }

    // Get max display_order if not provided
    let displayOrder = data.display_order;
    if (displayOrder === undefined) {
      const maxResult = await repo
        .createQueryBuilder('s')
        .select('MAX(s.display_order)', 'max')
        .where('s.tenant_id = :tenantId', { tenantId })
        .getRawOne();
      displayOrder = (maxResult?.max ?? -1) + 1;
    }

    const source = repo.create({
      tenant_id: tenantId,
      name: data.name,
      description: data.description ?? null,
      is_active: data.is_active ?? true,
      display_order: displayOrder,
      is_system: false,
    });

    const saved = await repo.save(source);
    await writeAuditLog(mg, { table: 'portfolio_sources', recordId: saved.id, action: 'create', before: null, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async updateSource(id: string, tenantId: string, data: UpdateSourceDto, opts?: ServiceOpts): Promise<PortfolioSource> {
    const mg = opts?.manager ?? this.sourceRepo.manager;
    const repo = mg.getRepository(PortfolioSource);

    const source = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!source) {
      throw new NotFoundException('Source not found');
    }

    // Check for duplicate name if changing
    if (data.name && data.name !== source.name) {
      const existing = await repo.findOne({
        where: { tenant_id: tenantId, name: data.name },
      });
      if (existing) {
        throw duplicateNameException(`Source with name "${data.name}" already exists`);
      }
    }

    const before = { ...source };
    assignFields(source, data, ['name', 'description', 'is_active', 'display_order']);
    source.updated_at = new Date();

    const saved = await repo.save(source);
    await writeAuditLog(mg, { table: 'portfolio_sources', recordId: id, action: 'update', before, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async deleteSource(id: string, tenantId: string, opts?: ServiceOpts): Promise<void> {
    const mg = opts?.manager ?? this.sourceRepo.manager;
    const repo = mg.getRepository(PortfolioSource);

    await this.lockForDelete('sources', id, tenantId, mg);
    const source = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!source) {
      throw new NotFoundException('Source not found');
    }

    const refusal = await this.refusalOf('sources', source, tenantId, mg);
    if (refusal) throw refusal;

    await repo.delete(id);
    await writeAuditLog(mg, { table: 'portfolio_sources', recordId: id, action: 'delete', before: source, after: null, userId: opts?.userId ?? null });
  }

  /**
   * The refusal the delete of a classification item would throw, or null: one that records still
   * name (`RECORD_USED_BY`, counted). A value an older version shipped is deleted like any other.
   * The delete and its check both ask it, so they agree.
   */
  private async refusalOf(kind: ClassificationKind, row: ClassificationRow, tenantId: string, mg: EntityManager): Promise<RecordInUseException | null> {
    switch (kind) {
      case 'sources':
        return usedByRefusal('source', row.name, await this.portfolioUsages('source', row.id, tenantId, mg));
      case 'categories':
        return usedByRefusal('category', row.name, await this.portfolioUsages('category', row.id, tenantId, mg));
      case 'streams':
        return usedByRefusal('stream', row.name, await this.portfolioUsages('stream', row.id, tenantId, mg));
      case 'task-types': {
        const [used] = await mg.query(
          `SELECT count(*)::int AS n FROM tasks WHERE tenant_id = $1 AND task_type_id = $2`,
          [tenantId, row.id],
        );
        return usedByRefusal('task type', row.name, used?.n > 0 ? [{ type: 'tasks', total: used.n }] : []);
      }
    }
  }

  /**
   * Locks the value before its delete counts what names it, and a category's streams with it, in
   * the delete's transaction: a record that takes it meanwhile (its foreign key takes `FOR KEY
   * SHARE`) is either counted, or waits and then fails on its key (409), as `record-membership-moves.ts`.
   */
  private async lockForDelete(kind: ClassificationKind, id: string, tenantId: string, mg: EntityManager): Promise<void> {
    if (!mg.queryRunner?.isTransactionActive) return;
    await mg.query(`SELECT id FROM ${CLASSIFICATION_TABLES[kind]} WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [tenantId, id]);
    if (kind === 'categories') {
      await mg.query(`SELECT id FROM portfolio_streams WHERE tenant_id = $1 AND category_id = $2 FOR UPDATE`, [tenantId, id]);
    }
  }

  /** The check before a delete (`POST .../<kind>/delete-check`): the items of `ids` the delete would refuse, and why. Nothing is written. */
  async deleteCheck(kind: ClassificationKind, ids: unknown[], tenantId: string, opts?: ServiceOpts): Promise<{ refused: DeleteRefusal[] }> {
    const mg = opts?.manager ?? this.sourceRepo.manager;
    const wanted = checkIds(ids);
    if (wanted.length === 0) return { refused: [] };
    const table = CLASSIFICATION_TABLES[kind];
    const rows: ClassificationRow[] = await mg.query(
      `SELECT id::text AS id, name FROM ${table} WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, wanted],
    );
    return refusalsFrom(wanted, rows, (row) => row.name, (row) => this.refusalOf(kind, row, tenantId, mg));
  }

  /**
   * What names the source, category or stream `id`, each kind only when not zero, in one statement:
   * the requests, projects and tasks, the contributors through their default value, and the
   * documents classified under it (a source classifies no document). A category also counts what
   * names one of its streams, since its delete takes them along; a record is counted once.
   */
  private async portfolioUsages(
    kind: 'source' | 'category' | 'stream',
    id: string,
    tenantId: string,
    mg: EntityManager,
  ): Promise<UsageCount[]> {
    const streamsOfCategory = `(SELECT s.id FROM portfolio_streams s WHERE s.tenant_id = $1 AND s.category_id = $2)`;
    const names = (prefix: '' | 'default_') => (kind === 'category'
      ? `(${prefix}category_id = $2 OR ${prefix}stream_id IN ${streamsOfCategory})`
      : `${prefix}${kind}_id = $2`);
    const documents = kind === 'source'
      ? '0'
      : `(SELECT count(DISTINCT document_id)::int FROM document_classifications WHERE tenant_id = $1 AND ${names('')})`;
    const [row] = await mg.query(
      `SELECT (SELECT count(*)::int FROM portfolio_requests WHERE tenant_id = $1 AND ${names('')}) AS requests,
              (SELECT count(*)::int FROM portfolio_projects WHERE tenant_id = $1 AND ${names('')}) AS projects,
              (SELECT count(*)::int FROM tasks WHERE tenant_id = $1 AND ${names('')}) AS tasks,
              (SELECT count(*)::int FROM portfolio_team_member_configs WHERE tenant_id = $1 AND ${names('default_')}) AS contributors,
              ${documents} AS documents`,
      [tenantId, id],
    );
    const usages: UsageCount[] = [];
    for (const type of ['requests', 'projects', 'tasks', 'contributors', 'documents'] as const) {
      if (row?.[type] > 0) usages.push({ type, total: row[type] });
    }
    return usages;
  }

  // ============================================
  // Categories
  // ============================================

  async listCategories(tenantId: string, opts?: ServiceOpts): Promise<PortfolioCategory[]> {
    const repo = opts?.manager?.getRepository(PortfolioCategory) ?? this.categoryRepo;
    return repo.find({
      where: { tenant_id: tenantId },
      order: { name: 'ASC' },
    });
  }

  async getCategory(id: string, tenantId: string, opts?: ServiceOpts): Promise<PortfolioCategory | null> {
    const repo = opts?.manager?.getRepository(PortfolioCategory) ?? this.categoryRepo;
    return repo.findOne({
      where: { id, tenant_id: tenantId },
    });
  }

  async createCategory(tenantId: string, data: CreateCategoryDto, opts?: ServiceOpts): Promise<PortfolioCategory> {
    const mg = opts?.manager ?? this.categoryRepo.manager;
    const repo = mg.getRepository(PortfolioCategory);

    // Check for duplicate name
    const existing = await repo.findOne({
      where: { tenant_id: tenantId, name: data.name },
    });
    if (existing) {
      throw duplicateNameException(`Category with name "${data.name}" already exists`);
    }

    // Get max display_order if not provided
    let displayOrder = data.display_order;
    if (displayOrder === undefined) {
      const maxResult = await repo
        .createQueryBuilder('c')
        .select('MAX(c.display_order)', 'max')
        .where('c.tenant_id = :tenantId', { tenantId })
        .getRawOne();
      displayOrder = (maxResult?.max ?? -1) + 1;
    }

    const category = repo.create({
      tenant_id: tenantId,
      name: data.name,
      description: data.description ?? null,
      is_active: data.is_active ?? true,
      display_order: displayOrder,
      is_system: false,
    });

    const saved = await repo.save(category);
    await writeAuditLog(mg, { table: 'portfolio_categories', recordId: saved.id, action: 'create', before: null, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async updateCategory(id: string, tenantId: string, data: UpdateCategoryDto, opts?: ServiceOpts): Promise<PortfolioCategory> {
    const mg = opts?.manager ?? this.categoryRepo.manager;
    const repo = mg.getRepository(PortfolioCategory);

    const category = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }

    // Check for duplicate name if changing
    if (data.name && data.name !== category.name) {
      const existing = await repo.findOne({
        where: { tenant_id: tenantId, name: data.name },
      });
      if (existing) {
        throw duplicateNameException(`Category with name "${data.name}" already exists`);
      }
    }

    const before = { ...category };
    assignFields(category, data, ['name', 'description', 'is_active', 'display_order']);
    category.updated_at = new Date();

    const saved = await repo.save(category);
    await writeAuditLog(mg, { table: 'portfolio_categories', recordId: id, action: 'update', before, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async deleteCategory(id: string, tenantId: string, opts?: ServiceOpts): Promise<void> {
    const mg = opts?.manager ?? this.categoryRepo.manager;
    const repo = mg.getRepository(PortfolioCategory);

    await this.lockForDelete('categories', id, tenantId, mg);
    const category = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }

    const refusal = await this.refusalOf('categories', category, tenantId, mg);
    if (refusal) throw refusal;

    // Its streams go with it (cascade): each gets its own row, read before the delete.
    const streams = await mg.getRepository(PortfolioStream).find({
      where: { tenant_id: tenantId, category_id: id },
      order: { display_order: 'ASC', name: 'ASC' },
    });
    await repo.delete(id);
    const userId = opts?.userId ?? null;
    await writeAuditLogs(mg, [
      { table: 'portfolio_categories', recordId: id, action: 'delete', before: category, after: null, userId },
      // Each stream keeps its category's name (`__category_name`): the audit detail names the category once it is gone.
      ...streams.map((stream) => ({
        table: 'portfolio_streams', recordId: stream.id, action: 'delete', before: { ...stream, __category_name: category.name }, after: null, userId,
      })),
    ]);
  }

  // ============================================
  // Streams
  // ============================================

  async listStreams(tenantId: string, categoryId?: string, opts?: ServiceOpts): Promise<PortfolioStream[]> {
    const repo = opts?.manager?.getRepository(PortfolioStream) ?? this.streamRepo;
    const where: Record<string, unknown> = { tenant_id: tenantId };
    if (categoryId) {
      where.category_id = categoryId;
    }

    return repo.find({
      where,
      order: { name: 'ASC' },
    });
  }

  async getStream(id: string, tenantId: string, opts?: ServiceOpts): Promise<PortfolioStream | null> {
    const repo = opts?.manager?.getRepository(PortfolioStream) ?? this.streamRepo;
    return repo.findOne({
      where: { id, tenant_id: tenantId },
    });
  }

  async createStream(tenantId: string, data: CreateStreamDto, opts?: ServiceOpts): Promise<PortfolioStream> {
    const mg = opts?.manager ?? this.streamRepo.manager;
    const streamRepoLocal = mg.getRepository(PortfolioStream);
    const categoryRepoLocal = mg.getRepository(PortfolioCategory);

    // Verify category exists and belongs to tenant
    const category = await categoryRepoLocal.findOne({
      where: { id: data.category_id, tenant_id: tenantId },
    });
    if (!category) {
      throw new BadRequestException('Category not found');
    }

    // Check for duplicate name within category
    const existing = await streamRepoLocal.findOne({
      where: { tenant_id: tenantId, category_id: data.category_id, name: data.name },
    });
    if (existing) {
      throw duplicateNameException(`Stream with name "${data.name}" already exists in this category`);
    }

    // Get max display_order if not provided
    let displayOrder = data.display_order;
    if (displayOrder === undefined) {
      const maxResult = await streamRepoLocal
        .createQueryBuilder('s')
        .select('MAX(s.display_order)', 'max')
        .where('s.tenant_id = :tenantId AND s.category_id = :categoryId', {
          tenantId,
          categoryId: data.category_id,
        })
        .getRawOne();
      displayOrder = (maxResult?.max ?? -1) + 1;
    }

    const stream = streamRepoLocal.create({
      tenant_id: tenantId,
      category_id: data.category_id,
      name: data.name,
      description: data.description ?? null,
      is_active: data.is_active ?? true,
      display_order: displayOrder,
    });

    const saved = await streamRepoLocal.save(stream);
    await writeAuditLog(mg, { table: 'portfolio_streams', recordId: saved.id, action: 'create', before: null, after: { ...saved, __category_name: category.name }, userId: opts?.userId ?? null });
    return saved;
  }

  async updateStream(id: string, tenantId: string, data: UpdateStreamDto, opts?: ServiceOpts): Promise<PortfolioStream> {
    const mg = opts?.manager ?? this.streamRepo.manager;
    const streamRepoLocal = mg.getRepository(PortfolioStream);
    const categoryRepoLocal = mg.getRepository(PortfolioCategory);

    const stream = await streamRepoLocal.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!stream) {
      throw new NotFoundException('Stream not found');
    }

    // If changing category, verify new category (an id compares whatever its case, as a department's company does)
    const categoryId = data.category_id ?? stream.category_id;
    const categoryChanged = !!data.category_id && String(data.category_id).toLowerCase() !== stream.category_id.toLowerCase();
    if (categoryChanged) {
      const category = await categoryRepoLocal.findOne({
        where: { id: data.category_id, tenant_id: tenantId },
      });
      if (!category) {
        throw new BadRequestException('Category not found');
      }
      // A stream that records carry stays in its category (`record-membership-moves.ts`).
      await assertMemberMoveAllowed(mg, 'stream', id, category.id, { tenantId, lock: true });
    }

    // Check for duplicate name if changing name or category
    if ((data.name && data.name !== stream.name) || categoryChanged) {
      const existing = await streamRepoLocal.findOne({
        where: {
          tenant_id: tenantId,
          category_id: categoryId,
          name: data.name ?? stream.name,
        },
      });
      if (existing && existing.id !== id) {
        throw duplicateNameException(`Stream with name "${data.name ?? stream.name}" already exists in this category`);
      }
    }

    const before = { ...stream };
    assignFields(stream, data, ['name', 'description', 'is_active', 'display_order', 'category_id']);
    stream.updated_at = new Date();

    const saved = await streamRepoLocal.save(stream);
    await writeAuditLog(mg, { table: 'portfolio_streams', recordId: id, action: 'update', before, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async deleteStream(id: string, tenantId: string, opts?: ServiceOpts): Promise<void> {
    const mg = opts?.manager ?? this.streamRepo.manager;
    const repo = mg.getRepository(PortfolioStream);

    await this.lockForDelete('streams', id, tenantId, mg);
    const stream = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!stream) {
      throw new NotFoundException('Stream not found');
    }

    const refusal = await this.refusalOf('streams', stream, tenantId, mg);
    if (refusal) throw refusal;

    const [category] = await mg.query(
      `SELECT name FROM portfolio_categories WHERE tenant_id = $1 AND id = $2`, [tenantId, stream.category_id],
    );
    await repo.delete(id);
    await writeAuditLog(mg, {
      table: 'portfolio_streams', recordId: id, action: 'delete',
      before: { ...stream, __category_name: category?.name ?? null }, after: null, userId: opts?.userId ?? null,
    });
  }

  // ============================================
  // Task Types
  // ============================================

  async listTaskTypes(tenantId: string, opts?: ServiceOpts): Promise<PortfolioTaskType[]> {
    const repo = opts?.manager?.getRepository(PortfolioTaskType) ?? this.taskTypeRepo;
    return repo.find({
      where: { tenant_id: tenantId },
      order: { display_order: 'ASC', name: 'ASC' },
    });
  }

  async getTaskType(id: string, tenantId: string, opts?: ServiceOpts): Promise<PortfolioTaskType | null> {
    const repo = opts?.manager?.getRepository(PortfolioTaskType) ?? this.taskTypeRepo;
    return repo.findOne({
      where: { id, tenant_id: tenantId },
    });
  }

  async createTaskType(tenantId: string, data: CreateTaskTypeDto, opts?: ServiceOpts): Promise<PortfolioTaskType> {
    const mg = opts?.manager ?? this.taskTypeRepo.manager;
    const repo = mg.getRepository(PortfolioTaskType);

    // Check for duplicate name
    const existing = await repo.findOne({
      where: { tenant_id: tenantId, name: data.name },
    });
    if (existing) {
      throw duplicateNameException(`Task type with name "${data.name}" already exists`);
    }
    await this.assertShippedTaskTypeNameFree(mg, tenantId, data.name);

    // Get max display_order if not provided
    let displayOrder = data.display_order;
    if (displayOrder === undefined) {
      const maxResult = await repo
        .createQueryBuilder('t')
        .select('MAX(t.display_order)', 'max')
        .where('t.tenant_id = :tenantId', { tenantId })
        .getRawOne();
      displayOrder = (maxResult?.max ?? -1) + 1;
    }

    const taskType = repo.create({
      tenant_id: tenantId,
      name: data.name,
      description: data.description ?? null,
      is_active: data.is_active ?? true,
      display_order: displayOrder,
      is_system: false,
    });

    const saved = await repo.save(taskType);
    await writeAuditLog(mg, { table: 'portfolio_task_types', recordId: saved.id, action: 'create', before: null, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  async updateTaskType(id: string, tenantId: string, data: UpdateTaskTypeDto, opts?: ServiceOpts): Promise<PortfolioTaskType> {
    const mg = opts?.manager ?? this.taskTypeRepo.manager;
    const repo = mg.getRepository(PortfolioTaskType);

    const taskType = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!taskType) {
      throw new NotFoundException('Task type not found');
    }

    // Check for duplicate name if changing
    if (data.name && data.name !== taskType.name) {
      const existing = await repo.findOne({
        where: { tenant_id: tenantId, name: data.name },
      });
      if (existing) {
        throw duplicateNameException(`Task type with name "${data.name}" already exists`);
      }
      await this.assertShippedTaskTypeNameFree(mg, tenantId, data.name, id);
    }

    const before = { ...taskType };
    // Only the editable fields: the code stays with the type through a rename.
    if (data.name !== undefined) taskType.name = data.name;
    if (data.description !== undefined) taskType.description = data.description;
    if (data.is_active !== undefined) taskType.is_active = data.is_active;
    if (data.display_order !== undefined) taskType.display_order = data.display_order;
    taskType.updated_at = new Date();

    const saved = await repo.save(taskType);
    await writeAuditLog(mg, { table: 'portfolio_task_types', recordId: id, action: 'update', before, after: saved, userId: opts?.userId ?? null });
    return saved;
  }

  /**
   * A task type that keeps its code and shipped name is shown in each person's language: it holds
   * that name in the four languages, so another type may not take one of them (trimmed, whatever
   * the case). `selfId`, the type renamed, may take its own.
   */
  private async assertShippedTaskTypeNameFree(mg: EntityManager, tenantId: string, name: string, selfId?: string): Promise<void> {
    const coded: Array<{ id: string; code: string; name: string }> = await mg.query(
      `SELECT id::text AS id, code, name FROM portfolio_task_types WHERE tenant_id = $1 AND code IS NOT NULL`,
      [tenantId],
    );
    for (const row of coded) {
      if (selfId && row.id === selfId.toLowerCase()) continue;
      const shipped = SHIPPED_TASK_TYPE_LABELS[row.code];
      if (shipped && shipped.source === row.name && isShippedLabelOf(shipped, name)) {
        throw duplicateNameException(`Task type with name "${name}" already exists`);
      }
    }
  }

  async deleteTaskType(id: string, tenantId: string, opts?: ServiceOpts): Promise<void> {
    const mg = opts?.manager ?? this.taskTypeRepo.manager;
    const repo = mg.getRepository(PortfolioTaskType);

    await this.lockForDelete('task-types', id, tenantId, mg);
    const taskType = await repo.findOne({
      where: { id, tenant_id: tenantId },
    });
    if (!taskType) {
      throw new NotFoundException('Task type not found');
    }

    const refusal = await this.refusalOf('task-types', taskType, tenantId, mg);
    if (refusal) throw refusal;

    await repo.delete(id);
    await writeAuditLog(mg, { table: 'portfolio_task_types', recordId: id, action: 'delete', before: taskType, after: null, userId: opts?.userId ?? null });
  }

  /** Creates the default task types a workspace lacks, and returns those it created. */
  async seedDefaultTaskTypes(tenantId: string, manager?: EntityManager): Promise<PortfolioTaskType[]> {
    const repo = manager ? manager.getRepository(PortfolioTaskType) : this.taskTypeRepo;
    const created: PortfolioTaskType[] = [];

    const present = await repo.find({ where: { tenant_id: tenantId }, select: { code: true, name: true } });
    for (const def of DEFAULT_TASK_TYPES) {
      // A renamed default keeps its code: it is still there. A type holding one of its shipped
      // names, in any language, takes its place: created, the two would show the same name.
      const taken = present.some((type) => type.code === def.code)
        || shippedValueTaken(SHIPPED_TASK_TYPE_LABELS[def.code], present.map((type) => type.name));
      if (!taken) {
        const taskType = repo.create({
          tenant_id: tenantId,
          ...def,
        });
        created.push(await repo.save(taskType));
      }
    }
    return created;
  }

  // ============================================
  // Combined Operations
  // ============================================

  /**
   * The starting sources and categories of a new workspace (`starting-classification.seed.ts`), in
   * the workspace seed language, as ordinary values, then the task types. No stream: the user
   * creates their own. Each value created gets its audit row, in the name of `userId`.
   */
  async seedAllDefaults(tenantId: string, manager?: EntityManager, userId: string | null = null): Promise<void> {
    const mg = manager ?? this.sourceRepo.manager;
    const sourcesBefore = await this.idsOf(mg, 'portfolio_sources', tenantId);
    const categoriesBefore = await this.idsOf(mg, 'portfolio_categories', tenantId);
    const [tenant] = await mg.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]);
    await ensureStartingPortfolioClassification(mg, tenantId, tenantSeedLanguage(tenant?.metadata));
    const taskTypes = await this.seedDefaultTaskTypes(tenantId, mg);

    const order = { display_order: 'ASC', name: 'ASC' } as const;
    const sources = (await mg.getRepository(PortfolioSource).find({ where: { tenant_id: tenantId }, order }))
      .filter((source) => !sourcesBefore.has(source.id));
    const categories = (await mg.getRepository(PortfolioCategory).find({ where: { tenant_id: tenantId }, order }))
      .filter((category) => !categoriesBefore.has(category.id));
    const entries: AuditEntry[] = [
      ...sources.map((source) => ({ table: 'portfolio_sources', recordId: source.id, action: 'create', before: null, after: source, userId })),
      ...categories.map((category) => ({ table: 'portfolio_categories', recordId: category.id, action: 'create', before: null, after: category, userId })),
      ...taskTypes.map((taskType) => ({ table: 'portfolio_task_types', recordId: taskType.id, action: 'create', before: null, after: taskType, userId })),
    ];
    if (entries.length > 0) await writeAuditLogs(mg, entries);
  }

  /** The ids of the values a classification list holds now. */
  private async idsOf(mg: EntityManager, table: 'portfolio_sources' | 'portfolio_categories', tenantId: string): Promise<Set<string>> {
    const rows: Array<{ id: string }> = await mg.query(`SELECT id::text AS id FROM ${table} WHERE tenant_id = $1`, [tenantId]);
    return new Set(rows.map((row) => row.id));
  }

  async getCategoriesWithStreams(tenantId: string, opts?: ServiceOpts): Promise<CategoryWithStreams[]> {
    const categories = await this.listCategories(tenantId, opts);
    const streams = await this.listStreams(tenantId, undefined, opts);

    // Group streams by category
    const streamsByCategory: Record<string, PortfolioStream[]> = {};
    for (const stream of streams) {
      if (!streamsByCategory[stream.category_id]) {
        streamsByCategory[stream.category_id] = [];
      }
      streamsByCategory[stream.category_id].push(stream);
    }

    return categories.map((cat) => ({
      ...cat,
      streams: streamsByCategory[cat.id] || [],
    }));
  }

  async getAll(tenantId: string, opts?: ServiceOpts): Promise<{
    sources: PortfolioSource[];
    categories: CategoryWithStreams[];
    streams: PortfolioStream[];
    taskTypes: PortfolioTaskType[];
  }> {
    const sources = await this.listSources(tenantId, opts);
    const categories = await this.getCategoriesWithStreams(tenantId, opts);
    const streams = await this.listStreams(tenantId, undefined, opts);
    const taskTypes = await this.listTaskTypes(tenantId, opts);

    return { sources, categories, streams, taskTypes };
  }

  // ============================================
  // Validation helpers for Request/Project services
  // ============================================

  async validateTaskType(tenantId: string, taskTypeId?: string | null, opts?: ServiceOpts): Promise<void> {
    if (taskTypeId) {
      const taskType = await this.getTaskType(taskTypeId, tenantId, opts);
      if (!taskType) {
        throw new BadRequestException('Invalid task type');
      }
      if (!taskType.is_active) {
        throw new BadRequestException('Task type is not active');
      }
    }
  }

  async validateClassification(
    tenantId: string,
    sourceId?: string | null,
    categoryId?: string | null,
    streamId?: string | null,
    opts?: ServiceOpts,
  ): Promise<void> {
    // Validate source if provided
    if (sourceId) {
      const source = await this.getSource(sourceId, tenantId, opts);
      if (!source) {
        throw new BadRequestException('Invalid source');
      }
      if (!source.is_active) {
        throw new BadRequestException('Source is not active');
      }
    }

    // Validate category if provided
    if (categoryId) {
      const category = await this.getCategory(categoryId, tenantId, opts);
      if (!category) {
        throw new BadRequestException('Invalid category');
      }
      if (!category.is_active) {
        throw new BadRequestException('Category is not active');
      }
    }

    // Validate stream if provided
    if (streamId) {
      const stream = await this.getStream(streamId, tenantId, opts);
      if (!stream) {
        throw new BadRequestException('Invalid stream');
      }
      if (!stream.is_active) {
        throw new BadRequestException('Stream is not active');
      }

      // Stream must belong to the selected category
      if (categoryId && stream.category_id !== categoryId) {
        throw new BadRequestException('Stream does not belong to selected category');
      }

      // If no category provided but stream is, use stream's category
      // This is allowed - stream implies category
    }
  }
}
