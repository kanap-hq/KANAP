import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, EntityManager } from 'typeorm';
import { PortfolioCriterion } from './portfolio-criterion.entity';
import { PortfolioCriterionValue } from './portfolio-criterion-value.entity';
import { PortfolioRequest } from './portfolio-request.entity';
import { PortfolioProject } from './portfolio-project.entity';
import { PortfolioSettings } from './portfolio-settings.entity';
import { ensurePortfolioSettings } from './portfolio-settings.defaults';
import { PortfolioActivity } from './portfolio-activity.entity';
import { AuditService, writeAuditLogs, type AuditEntry } from '../audit/audit.service';
import {
  CriteriaLabelMaps,
  CriteriaValuesMap,
  formatCriteriaDiff,
  listChangedCriteria,
} from './utils/activity-labels';
import { detectChanges, FieldConfig } from '../common/change-detection';
import { duplicateNameException } from '../common/duplicate-name';
import { tenantSeedLanguage } from '../analytics/recommended-dimensions.seed';
import { defaultCriteriaIn } from './default-criteria.seed';

// `numeric` columns come back from Postgres as strings, so the score and the
// override value are compared (and recorded) as numbers: a plain `!==` would
// log "75.00 → 75" on every save.
const SCORE_FIELDS: FieldConfig[] = [
  { field: 'priority_score', compare: 'number' },
];

const OVERRIDE_FIELDS: FieldConfig[] = [
  { field: 'priority_override' },
  { field: 'override_value', compare: 'number' },
  { field: 'override_justification' },
  { field: 'priority_score', compare: 'number' },
];

const DUPLICATE_CRITERION = 'Another criterion already has this name.';

/** An enabled criterion as the score reads it: its weight, its direction and its scale in order. */
export type ScoringCriterion = {
  id: string;
  weight: number | string;
  inverted: boolean;
  values: Array<{ id: string; position: number; triggers_mandatory_bypass: boolean }> | null;
};

/** The enabled criteria of the tenant with their scales, read once for any number of evaluations. */
export async function loadScoringCriteria(mg: EntityManager, tenantId: string): Promise<ScoringCriterion[]> {
  return mg.query(
    `SELECT c.id, c.weight, c.inverted,
       (SELECT json_agg(json_build_object('id', v.id, 'position', v.position, 'triggers_mandatory_bypass', v.triggers_mandatory_bypass) ORDER BY v.position)
          FROM portfolio_criterion_values v
         WHERE v.tenant_id = $1 AND v.criterion_id = c.id) AS values
       FROM portfolio_criteria c
      WHERE c.tenant_id = $1 AND c.enabled = true
      ORDER BY c.display_order`,
    [tenantId],
  );
}

/**
 * The priority score of one evaluation (`{ criterionId: valueId }`): none when it chooses no value
 * on the scale of an enabled criterion (a record not evaluated has no score); 100 when the
 * mandatory setting is on and a mandatory value is chosen; otherwise the weighted average of each
 * criterion's place on its scale. A criterion left empty counts at the bottom of its scale (the top
 * when reversed); a value no longer on the scale does not count.
 */
export function scoreFromCriteria(
  criteria: ScoringCriterion[],
  mandatoryBypassEnabled: boolean,
  criteriaValues: Record<string, string>,
): number | null {
  if (!choosesAnyValue(criteria, criteriaValues)) return null;

  if (mandatoryBypassEnabled && choosesMandatoryValue(criteria, criteriaValues)) return 100;

  let totalWeightedScore = 0;
  let totalWeight = 0;

  for (const criterion of criteria) {
    const weight = Number(criterion.weight) || 1;
    const values = criterion.values || [];

    if (values.length < 2) continue; // Skip invalid criteria

    const selectedValueId = criteriaValues[criterion.id];
    if (!selectedValueId) {
      const percentage = criterion.inverted ? 100 : 0;
      totalWeightedScore += percentage * weight;
      totalWeight += weight;
      continue;
    }

    const selectedValue = values.find((v) => v.id === selectedValueId);
    if (!selectedValue) continue;

    const maxPosition = values.length - 1;
    const percentage = criterion.inverted
      ? ((maxPosition - selectedValue.position) / maxPosition) * 100
      : (selectedValue.position / maxPosition) * 100;

    totalWeightedScore += percentage * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) return null;

  return Math.round((totalWeightedScore / totalWeight) * 100) / 100;
}

/** Whether an evaluation chooses a value still on the scale of an enabled criterion. */
function choosesAnyValue(criteria: ScoringCriterion[], criteriaValues: Record<string, string>): boolean {
  return criteria.some((criterion) => {
    const selectedValueId = criteriaValues[criterion.id];
    return !!selectedValueId && (criterion.values || []).some((v) => v.id === selectedValueId);
  });
}

/**
 * Where an evaluation on a deleted scale value goes (spec 4.5.2): among the values kept, the
 * nearest by former place on the side of the lower score (a lower place on a normal scale, a
 * higher one on a reversed scale), else the nearest on the other side; null when none is kept.
 */
export function neighbourOfDeletedValue(
  deletedPosition: number,
  kept: Array<{ id: string; position: number }>,
  inverted: boolean,
): string | null {
  const below = kept.filter((v) => v.position < deletedPosition).sort((a, b) => b.position - a.position)[0];
  const above = kept.filter((v) => v.position > deletedPosition).sort((a, b) => a.position - b.position)[0];
  return (inverted ? above ?? below : below ?? above)?.id ?? null;
}

/** What of a criterion counts in a score: activation, direction, weight, and its scale in order with the mandatory mark. */
function scoringShape(criterion: {
  enabled: boolean;
  inverted: boolean;
  weight: number | string;
  values: Array<{ id: string; triggers_mandatory_bypass: boolean }>;
}): string {
  return JSON.stringify([
    criterion.enabled,
    criterion.inverted,
    Number(criterion.weight),
    criterion.values.map((v) => [v.id, v.triggers_mandatory_bypass]),
  ]);
}

/** Whether an evaluation chooses the mandatory value of an enabled criterion. */
export function choosesMandatoryValue(criteria: ScoringCriterion[], criteriaValues: Record<string, string>): boolean {
  return criteria.some((criterion) => {
    const selectedValueId = criteriaValues[criterion.id];
    return !!selectedValueId && (criterion.values || []).some((v) => v.id === selectedValueId && v.triggers_mandatory_bypass);
  });
}

/**
 * Compute again the score of every request not converted and every project neither done nor
 * cancelled of the tenant, a forced score kept: the criteria, their weights and the mandatory
 * setting count for every evaluation, and a record with no value chosen loses its score. Only a
 * score that changes is written; a score
 * is technical, so the record keeps its modification date, and no activity or audit row is written
 * for it (the change of the setting carries its own).
 */
export async function recalculatePortfolioScores(mg: EntityManager, tenantId: string): Promise<void> {
  const criteria = await loadScoringCriteria(mg, tenantId);
  const [settings] = await mg.query(
    `SELECT mandatory_bypass_enabled FROM portfolio_settings WHERE tenant_id = $1`,
    [tenantId],
  );
  const mandatory = settings?.mandatory_bypass_enabled === true;

  const targets: Array<{ table: 'portfolio_requests' | 'portfolio_projects'; open: string }> = [
    { table: 'portfolio_requests', open: `status <> 'converted'` },
    { table: 'portfolio_projects', open: `status NOT IN ('done', 'cancelled')` },
  ];
  for (const { table, open } of targets) {
    const rows: Array<{ id: string; criteria_values: Record<string, string> | null }> = await mg.query(
      `SELECT id, criteria_values FROM ${table}
        WHERE tenant_id = $1 AND ${open} AND priority_override IS NOT TRUE`,
      [tenantId],
    );
    if (rows.length === 0) continue;
    // A score is written only on the evaluation it was computed from: one changed meanwhile keeps
    // the score its own save gave it.
    await mg.query(
      `UPDATE ${table} AS t SET priority_score = s.score
         FROM unnest($2::uuid[], $3::numeric[], $4::jsonb[]) AS s(id, score, evaluation)
        WHERE t.tenant_id = $1 AND t.id = s.id
          AND t.criteria_values IS NOT DISTINCT FROM s.evaluation
          AND t.priority_score IS DISTINCT FROM s.score`,
      [
        tenantId,
        rows.map((row) => row.id),
        rows.map((row) => scoreFromCriteria(criteria, mandatory, row.criteria_values || {})),
        rows.map((row) => (row.criteria_values == null ? null : JSON.stringify(row.criteria_values))),
      ],
    );
  }
}

@Injectable()
export class PortfolioCriteriaService {
  constructor(
    @InjectRepository(PortfolioCriterion)
    private readonly repo: Repository<PortfolioCriterion>,
    @InjectRepository(PortfolioCriterionValue)
    private readonly valueRepo: Repository<PortfolioCriterionValue>,
    @InjectRepository(PortfolioRequest)
    private readonly requestRepo: Repository<PortfolioRequest>,
    @InjectRepository(PortfolioSettings)
    private readonly settingsRepo: Repository<PortfolioSettings>,
    private readonly audit: AuditService,
  ) {}

  // ==================== LIST ====================
  async list(tenantId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    let criteria = await criteriaRepo.find({
      where: { tenant_id: tenantId },
      order: { display_order: 'ASC', name: 'ASC' },
    });

    // Seed default criteria if none exist for this tenant
    if (criteria.length === 0) {
      const inserted = await this.seedDefaultCriteria(tenantId, mg);
      criteria = await criteriaRepo.find({
        where: { tenant_id: tenantId },
        order: { display_order: 'ASC', name: 'ASC' },
      });
      // The criteria given back count in every open score, as a new active criterion does. A read
      // that found them written by another one meanwhile leaves the scores to that one.
      if (inserted > 0) await recalculatePortfolioScores(mg, tenantId);
    }

    if (criteria.length === 0) return [];

    // Load values for all criteria
    const criteriaIds = criteria.map((c) => c.id);
    const values = await valuesRepo.find({
      where: { criterion_id: In(criteriaIds) },
      order: { position: 'ASC' },
    });

    // Group values by criterion
    const valuesByCriterion: Record<string, PortfolioCriterionValue[]> = {};
    values.forEach((v) => {
      if (!valuesByCriterion[v.criterion_id]) {
        valuesByCriterion[v.criterion_id] = [];
      }
      valuesByCriterion[v.criterion_id].push(v);
    });

    // Attach values to criteria
    return criteria.map((c) => ({
      ...c,
      values: valuesByCriterion[c.id] || [],
    }));
  }

  // ==================== GET ====================
  async get(id: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    const criterion = await criteriaRepo.findOne({ where: { id } });
    if (!criterion) throw new NotFoundException('Criterion not found');

    const values = await valuesRepo.find({
      where: { criterion_id: id },
      order: { position: 'ASC' },
    });

    return { ...criterion, values };
  }

  // ==================== CREATE ====================
  async create(
    body: {
      name: string;
      inverted?: boolean;
      weight?: number;
      enabled?: boolean;
      values: Array<{ label: string; triggers_mandatory_bypass?: boolean }>;
    },
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    // Validate name
    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('name is required');

    // Check uniqueness
    const existing = await criteriaRepo.findOne({
      where: { tenant_id: tenantId, name },
    });
    if (existing) throw duplicateNameException(DUPLICATE_CRITERION);

    // Validate values (minimum 2)
    const values = body.values || [];
    if (values.length < 2) {
      throw new BadRequestException('Criterion must have at least 2 scale values');
    }

    // Validate weight
    const weight = body.weight ?? 1;
    if (weight <= 0) throw new BadRequestException('Weight must be positive');

    // Get max display_order
    const maxOrder = await criteriaRepo
      .createQueryBuilder('c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .select('MAX(c.display_order)', 'max')
      .getRawOne();
    const displayOrder = (maxOrder?.max ?? -1) + 1;

    // Check for mandatory bypass flag conflicts
    if (values.some((v) => v.triggers_mandatory_bypass)) {
      await this.clearMandatoryBypassFlag(tenantId, mg);
    }

    // Create criterion
    const criterion = criteriaRepo.create({
      tenant_id: tenantId,
      name,
      enabled: body.enabled !== false,
      inverted: body.inverted === true,
      weight,
      display_order: displayOrder,
    });

    const savedCriterion = await criteriaRepo.save(criterion);

    // Create values
    const savedValues: PortfolioCriterionValue[] = [];
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      const value = valuesRepo.create({
        tenant_id: savedCriterion.tenant_id,
        criterion_id: savedCriterion.id,
        label: String(v.label || '').trim(),
        position: i,
        triggers_mandatory_bypass: v.triggers_mandatory_bypass === true,
      });
      savedValues.push(await valuesRepo.save(value));
    }

    // An active criterion counts in every score, given or not; a mandatory value took the mark
    // from another criterion.
    if (savedCriterion.enabled || savedValues.some((v) => v.triggers_mandatory_bypass)) {
      await recalculatePortfolioScores(mg, tenantId);
    }

    await this.audit.log({
      table: 'portfolio_criteria',
      recordId: savedCriterion.id,
      action: 'create',
      before: null,
      after: { ...savedCriterion, values: savedValues },
      userId,
    }, { manager: mg });

    return { ...savedCriterion, values: savedValues };
  }

  /**
   * Clear mandatory bypass flag from all other values (only one can have it)
   */
  private async clearMandatoryBypassFlag(
    tenantId: string,
    mg: EntityManager,
    excludeCriterionId?: string,
  ): Promise<number> {
    let query = `
      UPDATE portfolio_criterion_values v
      SET triggers_mandatory_bypass = false
      FROM portfolio_criteria c
      WHERE v.criterion_id = c.id
      AND c.tenant_id = $1
      AND v.triggers_mandatory_bypass = true
    `;
    const params: any[] = [tenantId];

    if (excludeCriterionId) {
      query += ` AND c.id != $2`;
      params.push(excludeCriterionId);
    }

    const [row] = await mg.query(`WITH cleared AS (${query} RETURNING 1) SELECT count(*)::int AS n FROM cleared`, params);
    return row?.n ?? 0;
  }

  // ==================== UPDATE ====================
  async update(
    id: string,
    body: {
      name?: string;
      inverted?: boolean;
      weight?: number;
      enabled?: boolean;
      values?: Array<{
        id?: string;
        label: string;
        triggers_mandatory_bypass?: boolean;
      }>;
    },
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    const criterion = await criteriaRepo.findOne({ where: { id } });
    if (!criterion) throw new NotFoundException('Criterion not found');

    const before = await this.get(id, { manager: mg });
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

    // Update criterion fields
    if (has('name')) {
      const name = String(body.name || '').trim();
      if (!name) throw new BadRequestException('name cannot be empty');

      // Check uniqueness (excluding self)
      const existing = await criteriaRepo.findOne({
        where: { tenant_id: tenantId, name },
      });
      if (existing && existing.id !== id) throw duplicateNameException(DUPLICATE_CRITERION);
      criterion.name = name;
    }

    if (has('inverted')) criterion.inverted = body.inverted === true;
    if (has('enabled')) criterion.enabled = body.enabled !== false;
    if (has('weight')) {
      const weight = Number(body.weight);
      if (isNaN(weight) || weight <= 0) {
        throw new BadRequestException('Weight must be positive');
      }
      criterion.weight = weight;
    }

    criterion.updated_at = new Date();
    await criteriaRepo.save(criterion);

    // Update values if provided
    let otherFlagsCleared = 0;
    if (has('values')) {
      const newValues = body.values || [];
      if (newValues.length < 2) {
        throw new BadRequestException('Criterion must have at least 2 scale values');
      }

      // Check for mandatory bypass flag
      const hasBypassFlag = newValues.some((v) => v.triggers_mandatory_bypass);
      if (hasBypassFlag) {
        // Clear from other criteria
        otherFlagsCleared = await this.clearMandatoryBypassFlag(tenantId, mg, id);
        // Clear from this criterion's values (will be re-set below)
        await valuesRepo.update(
          { criterion_id: id },
          { triggers_mandatory_bypass: false },
        );
      }

      // Get existing values
      const existingValues = await valuesRepo.find({ where: { criterion_id: id } });
      const existingMap = new Map(existingValues.map((v) => [v.id, v]));
      // The places before this save: a deleted value finds its neighbour among them.
      const formerPosition = new Map(existingValues.map((v) => [v.id, v.position]));

      // Track which values to keep
      const toKeep = new Set<string>();

      for (let i = 0; i < newValues.length; i++) {
        const v = newValues[i];
        if (v.id && existingMap.has(v.id)) {
          // Update existing
          const existing = existingMap.get(v.id)!;
          existing.label = String(v.label || '').trim();
          existing.position = i;
          existing.triggers_mandatory_bypass = v.triggers_mandatory_bypass === true;
          await valuesRepo.save(existing);
          toKeep.add(v.id);
        } else {
          // Create new
          const newValue = valuesRepo.create({
            tenant_id: criterion.tenant_id,
            criterion_id: id,
            label: String(v.label || '').trim(),
            position: i,
            triggers_mandatory_bypass: v.triggers_mandatory_bypass === true,
          });
          await valuesRepo.save(newValue);
        }
      }

      // Deleted values: the requests and projects on them move to a neighbour (spec 4.5.2).
      const kept = [...toKeep].map((keptId) => ({ id: keptId, position: formerPosition.get(keptId)! }));
      for (const deletedValue of existingValues.filter((v) => !toKeep.has(v.id))) {
        const target = neighbourOfDeletedValue(formerPosition.get(deletedValue.id)!, kept, criterion.inverted);
        await this.reassignEvaluationsOnValueDelete(id, deletedValue.id, target, tenantId, mg);
        await valuesRepo.delete({ id: deletedValue.id });
      }
    }

    const after = await this.get(id, { manager: mg });

    // A name alone changes no score; weight, direction, activation and the scale count for every one.
    if (otherFlagsCleared > 0 || scoringShape(before) !== scoringShape(after)) {
      await recalculatePortfolioScores(mg, tenantId);
    }

    await this.audit.log({
      table: 'portfolio_criteria',
      recordId: id,
      action: 'update',
      before,
      after,
      userId,
    }, { manager: mg });

    return after;
  }

  // ==================== REORDER ====================
  /**
   * Reorder criteria for a tenant by reassigning `display_order` from the
   * given id list. Criteria not present in the payload keep their relative
   * order, appended after the listed ones, so the tenant order stays dense. Each criterion whose
   * place changes gets its audit row, in the name of `userId`.
   */
  async reorder(
    ids: string[],
    tenantId: string,
    opts?: { manager?: EntityManager; userId?: string | null },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);

    const existing = await criteriaRepo.find({
      where: { tenant_id: tenantId },
      order: { display_order: 'ASC', name: 'ASC' },
    });
    const existingById = new Map(existing.map((c) => [c.id, c]));

    const ordered: PortfolioCriterion[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const c = existingById.get(id);
      if (c && !seen.has(id)) {
        ordered.push(c);
        seen.add(id);
      }
    }
    for (const c of existing) {
      if (!seen.has(c.id)) {
        ordered.push(c);
        seen.add(c.id);
      }
    }

    const moved: AuditEntry[] = [];
    for (let i = 0; i < ordered.length; i++) {
      const c = ordered[i];
      if (c.display_order === i) continue;
      const updatedAt = new Date();
      await criteriaRepo.update(
        { id: c.id, tenant_id: tenantId },
        { display_order: i, updated_at: updatedAt },
      );
      moved.push({ table: 'portfolio_criteria', recordId: c.id, action: 'update', before: c, after: { ...c, display_order: i, updated_at: updatedAt }, userId: opts?.userId ?? null });
    }
    if (moved.length > 0) await writeAuditLogs(mg, moved);

    return { ok: true };
  }

  /**
   * Move every request and every project on a deleted scale value (converted, done or cancelled
   * included) to `targetValueId`, by identifier; with no value left to move to, the criterion
   * leaves their evaluation, so none keeps the identifier of a value that is gone.
   */
  private async reassignEvaluationsOnValueDelete(
    criterionId: string,
    deletedValueId: string,
    targetValueId: string | null,
    tenantId: string,
    mg: EntityManager,
  ) {
    for (const table of ['portfolio_requests', 'portfolio_projects']) {
      if (targetValueId) {
        await mg.query(
          `UPDATE ${table}
              SET criteria_values = jsonb_set(criteria_values, ARRAY[$2::text], to_jsonb($4::text))
            WHERE tenant_id = $1 AND criteria_values ->> $2::text = $3::text`,
          [tenantId, criterionId, deletedValueId, targetValueId]
        );
      } else {
        await mg.query(
          `UPDATE ${table}
              SET criteria_values = criteria_values - $2::text
            WHERE tenant_id = $1 AND criteria_values ->> $2::text = $3::text`,
          [tenantId, criterionId, deletedValueId]
        );
      }
    }
  }

  // ==================== DELETE ====================
  async delete(
    id: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    const criterion = await criteriaRepo.findOne({ where: { id } });
    if (!criterion) throw new NotFoundException('Criterion not found');

    const before = await this.get(id, { manager: mg });
    const tenantId = criterion.tenant_id;

    // Take the criterion out of every evaluation: requests and projects, whatever their status.
    for (const table of ['portfolio_requests', 'portfolio_projects']) {
      await mg.query(
        `UPDATE ${table}
            SET criteria_values = criteria_values - $2::text
          WHERE tenant_id = $1 AND criteria_values ? $2::text`,
        [tenantId, id]
      );
    }

    // Delete values (cascade handles this, but be explicit)
    await valuesRepo.delete({ criterion_id: id });

    // Delete criterion
    await criteriaRepo.delete({ id });

    // Recalculate every open score (the average lost a criterion)
    await recalculatePortfolioScores(mg, tenantId);

    await this.audit.log({
      table: 'portfolio_criteria',
      recordId: id,
      action: 'delete',
      before,
      after: null,
      userId,
    }, { manager: mg });

    return { ok: true };
  }

  // ==================== SCORING ENGINE ====================

  /**
   * Calculate priority score for a request per spec section 4.5.1
   */
  async calculateScore(
    requestId: string,
    tenantId: string,
    opts?: { manager?: EntityManager; criteriaValues?: Record<string, string> },
  ): Promise<number | null> {
    const mg = opts?.manager ?? this.repo.manager;

    // Get criteria values - use provided values or load from request
    let criteriaValues: Record<string, string>;
    if (opts?.criteriaValues) {
      criteriaValues = opts.criteriaValues;
    } else {
      const request = await mg.getRepository(PortfolioRequest).findOne({
        where: { id: requestId },
      });
      if (!request) throw new NotFoundException('Request not found');
      criteriaValues = request.criteria_values || {};
    }

    return this.scoreOf(criteriaValues, tenantId, mg);
  }

  /** The score of one evaluation, on the tenant's criteria and mandatory setting; none when nothing is chosen. */
  private async scoreOf(criteriaValues: Record<string, string>, tenantId: string, mg: EntityManager): Promise<number | null> {
    const criteria = await loadScoringCriteria(mg, tenantId);
    if (criteria.length === 0) return null;
    const settings = await this.getSettings(tenantId, mg);
    return scoreFromCriteria(criteria, settings.mandatory_bypass_enabled, criteriaValues);
  }

  /**
   * Update a request's criteria values and recalculate score
   */
  async updateRequestCriteria(
    requestId: string,
    criteriaValues: Record<string, string>, // { criterionId: valueId }
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const requestRepo = mg.getRepository(PortfolioRequest);

    const request = await requestRepo.findOne({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Request not found');

    if (request.status === 'converted') {
      throw new BadRequestException('Cannot update scoring on converted requests');
    }

    const before = { ...request };

    // Validate all criterion/value pairs
    await this.validateCriteriaValues(criteriaValues, tenantId, mg);

    // Update criteria values
    request.criteria_values = criteriaValues;

    // Calculate new score using the NEW criteria values (not stale DB values)
    const newScore = await this.calculateScore(requestId, tenantId, {
      manager: mg,
      criteriaValues,
    });

    // Check if mandatory bypass blocks override
    const settings = await this.getSettings(tenantId, mg);
    const bypassActive = await this.isMandatoryBypassActive(
      criteriaValues,
      tenantId,
      settings,
      mg
    );

    if (bypassActive) {
      // Mandatory bypass - set score to 100 and disable override
      request.priority_score = 100;
      request.priority_override = false;
      request.override_value = null;
      request.override_justification = null;
    } else if (request.priority_override && request.override_value != null) {
      // Manual override active
      request.priority_score = request.override_value;
    } else {
      // Use calculated score
      request.priority_score = newScore;
    }

    const saved = await requestRepo.save(request);

    // Log scoring change as activity
    await this.logScoringChange(mg, {
      target: { request_id: requestId },
      tenantId,
      userId,
      before,
      after: saved,
    });

    await this.audit.log({
      table: 'portfolio_requests',
      recordId: requestId,
      action: 'update',
      before,
      after: saved,
      userId,
    }, { manager: mg });

    return saved;
  }

  /**
   * Log a scoring change on a request or a project.
   *
   * The score is only recorded when it really moved, and the criteria are
   * stored as readable before/after labels of the criteria that changed —
   * never as the raw criterion/value identifier maps, which no one can read.
   */
  private async logScoringChange(
    mg: EntityManager,
    params: {
      target: { request_id: string } | { project_id: string };
      tenantId: string;
      userId: string | null;
      before: { priority_score?: unknown; criteria_values?: unknown };
      after: { priority_score?: unknown; criteria_values?: unknown };
    },
  ): Promise<void> {
    const changedFields: Record<string, [unknown, unknown]> = {};
    for (const change of detectChanges(
      params.before as unknown as Record<string, unknown>,
      params.after as unknown as Record<string, unknown>,
      SCORE_FIELDS,
    )) {
      changedFields[change.field] = [change.before, change.after];
    }

    const beforeValues = (params.before.criteria_values ?? {}) as CriteriaValuesMap;
    const afterValues = (params.after.criteria_values ?? {}) as CriteriaValuesMap;
    if (listChangedCriteria(beforeValues, afterValues).length > 0) {
      const labels = await this.loadCriteriaLabels(params.tenantId, mg);
      const diff = formatCriteriaDiff(beforeValues, afterValues, labels);
      if (diff) changedFields.criteria_values = diff;
    }

    if (Object.keys(changedFields).length === 0) return;

    await mg.getRepository(PortfolioActivity).save({
      ...params.target,
      tenant_id: params.tenantId,
      author_id: params.userId,
      type: 'change',
      changed_fields: changedFields,
    });
  }

  /** Criterion names and option labels of the tenant, for scoring diffs. */
  private async loadCriteriaLabels(tenantId: string, mg: EntityManager): Promise<CriteriaLabelMaps> {
    const rows = await mg.query<Array<{
      criterion_id: string;
      criterion_name: string;
      value_id: string | null;
      value_label: string | null;
    }>>(
      `SELECT c.id AS criterion_id, c.name AS criterion_name, v.id AS value_id, v.label AS value_label
       FROM portfolio_criteria c
       LEFT JOIN portfolio_criterion_values v ON v.criterion_id = c.id
       WHERE c.tenant_id = $1`,
      [tenantId],
    );

    const criterionName = new Map<string, string>();
    const optionLabel = new Map<string, string>();
    for (const row of rows) {
      criterionName.set(row.criterion_id, row.criterion_name);
      if (row.value_id) optionLabel.set(row.value_id, row.value_label ?? '');
    }
    return { criterionName, optionLabel };
  }

  /**
   * Validate that all criterion/value pairs are valid
   */
  private async validateCriteriaValues(
    criteriaValues: Record<string, string>,
    tenantId: string,
    mg: EntityManager,
  ) {
    for (const [criterionId, valueId] of Object.entries(criteriaValues)) {
      if (!valueId) continue;

      // Verify criterion exists and belongs to tenant
      const criterion = await mg.query(
        `SELECT id FROM portfolio_criteria WHERE id = $1 AND tenant_id = $2`,
        [criterionId, tenantId]
      );
      if (criterion.length === 0) {
        throw new BadRequestException(`Invalid criterion: ${criterionId}`);
      }

      // Verify value exists and belongs to criterion
      const value = await mg.query(
        `SELECT id FROM portfolio_criterion_values WHERE id = $1 AND criterion_id = $2`,
        [valueId, criterionId]
      );
      if (value.length === 0) {
        throw new BadRequestException(`Invalid value ${valueId} for criterion ${criterionId}`);
      }
    }
  }

  /**
   * Set or clear manual priority override
   */
  async setOverride(
    requestId: string,
    enabled: boolean,
    value: number | null,
    justification: string | null,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const requestRepo = mg.getRepository(PortfolioRequest);
    if (!userId) throw new BadRequestException('userId is required for change activity logging');

    const request = await requestRepo.findOne({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Request not found');

    if (request.status === 'converted') {
      throw new BadRequestException('Cannot update scoring on converted requests');
    }

    // Check if mandatory bypass is active
    const settings = await this.getSettings(tenantId, mg);
    const bypassActive = await this.isMandatoryBypassActive(
      request.criteria_values || {},
      tenantId,
      settings,
      mg
    );

    if (bypassActive && enabled) {
      throw new BadRequestException(
        'Cannot enable manual override when mandatory bypass is active'
      );
    }

    const before = { ...request };

    if (enabled) {
      if (value == null || value < 0 || value > 100) {
        throw new BadRequestException('Override value must be between 0 and 100');
      }
      if (!justification || !String(justification).trim()) {
        throw new BadRequestException('Override justification is required');
      }

      request.priority_override = true;
      request.override_value = value;
      request.override_justification = String(justification).trim();
      request.priority_score = value;
    } else {
      request.priority_override = false;
      request.override_value = null;
      request.override_justification = null;
      // Recalculate score
      request.priority_score = await this.calculateScore(requestId, tenantId, { manager: mg });
    }

    const saved = await requestRepo.save(request);

    const changedFields: Record<string, [unknown, unknown]> = {};
    for (const change of detectChanges(
      before as unknown as Record<string, unknown>,
      saved as unknown as Record<string, unknown>,
      OVERRIDE_FIELDS,
    )) {
      changedFields[change.field] = [change.before, change.after];
    }
    if (Object.keys(changedFields).length > 0) {
      await mg.getRepository(PortfolioActivity).save({
        request_id: requestId,
        tenant_id: tenantId,
        author_id: userId,
        type: 'change',
        changed_fields: changedFields,
      });
    }

    await this.audit.log({
      table: 'portfolio_requests',
      recordId: requestId,
      action: 'update',
      before,
      after: saved,
      userId,
    }, { manager: mg });

    return saved;
  }

  // ==================== PROJECT SCORING ====================

  /**
   * Calculate score from criteria values (generic - works for any entity)
   */
  async calculateScoreFromCriteria(
    criteriaValues: Record<string, string>,
    tenantId: string,
    opts?: { manager?: EntityManager },
  ): Promise<number | null> {
    const mg = opts?.manager ?? this.repo.manager;
    return this.scoreOf(criteriaValues, tenantId, mg);
  }

  /**
   * Update a project's criteria values and recalculate score
   */
  async updateProjectCriteria(
    projectId: string,
    criteriaValues: Record<string, string>,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const projectRepo = mg.getRepository(PortfolioProject);

    const project = await projectRepo.findOne({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');

    // Cannot update scoring on terminal projects
    if (project.status === 'done' || project.status === 'cancelled') {
      throw new BadRequestException('Cannot update scoring on completed or cancelled projects');
    }

    const before = { ...project };

    // Validate all criterion/value pairs
    await this.validateCriteriaValues(criteriaValues, tenantId, mg);

    // Update criteria values
    project.criteria_values = criteriaValues;

    // Calculate new score
    const newScore = await this.calculateScoreFromCriteria(criteriaValues, tenantId, { manager: mg });

    // Check if mandatory bypass blocks override
    const settings = await this.getSettings(tenantId, mg);
    const bypassActive = await this.isMandatoryBypassActive(
      criteriaValues,
      tenantId,
      settings,
      mg
    );

    if (bypassActive) {
      project.priority_score = 100;
      project.priority_override = false;
      project.override_value = null;
      project.override_justification = null;
    } else if (project.priority_override && project.override_value != null) {
      project.priority_score = project.override_value;
    } else {
      project.priority_score = newScore;
    }

    const saved = await projectRepo.save(project);

    // Log scoring change as activity
    await this.logScoringChange(mg, {
      target: { project_id: projectId },
      tenantId,
      userId,
      before,
      after: saved,
    });

    await this.audit.log({
      table: 'portfolio_projects',
      recordId: projectId,
      action: 'update',
      before,
      after: saved,
      userId,
    }, { manager: mg });

    return saved;
  }

  /**
   * Set or clear manual priority override for a project
   */
  async setProjectOverride(
    projectId: string,
    enabled: boolean,
    value: number | null,
    justification: string | null,
    tenantId: string,
    userId: string | null,
    opts?: { manager?: EntityManager },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const projectRepo = mg.getRepository(PortfolioProject);
    if (!userId) throw new BadRequestException('userId is required for change activity logging');

    const project = await projectRepo.findOne({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');

    // Cannot update scoring on terminal projects
    if (project.status === 'done' || project.status === 'cancelled') {
      throw new BadRequestException('Cannot update scoring on completed or cancelled projects');
    }

    // Check if mandatory bypass is active
    const settings = await this.getSettings(tenantId, mg);
    const bypassActive = await this.isMandatoryBypassActive(
      project.criteria_values || {},
      tenantId,
      settings,
      mg
    );

    if (bypassActive && enabled) {
      throw new BadRequestException(
        'Cannot enable manual override when mandatory bypass is active'
      );
    }

    const before = { ...project };

    if (enabled) {
      if (value == null || value < 0 || value > 100) {
        throw new BadRequestException('Override value must be between 0 and 100');
      }
      if (!justification || !String(justification).trim()) {
        throw new BadRequestException('Override justification is required');
      }

      project.priority_override = true;
      project.override_value = value;
      project.override_justification = String(justification).trim();
      project.priority_score = value;
    } else {
      project.priority_override = false;
      project.override_value = null;
      project.override_justification = null;
      // Recalculate score
      project.priority_score = await this.calculateScoreFromCriteria(
        project.criteria_values || {},
        tenantId,
        { manager: mg }
      );
    }

    const saved = await projectRepo.save(project);

    const changedFields: Record<string, [unknown, unknown]> = {};
    for (const change of detectChanges(
      before as unknown as Record<string, unknown>,
      saved as unknown as Record<string, unknown>,
      OVERRIDE_FIELDS,
    )) {
      changedFields[change.field] = [change.before, change.after];
    }
    if (Object.keys(changedFields).length > 0) {
      await mg.getRepository(PortfolioActivity).save({
        project_id: projectId,
        tenant_id: tenantId,
        author_id: userId,
        type: 'change',
        changed_fields: changedFields,
      });
    }

    await this.audit.log({
      table: 'portfolio_projects',
      recordId: projectId,
      action: 'update',
      before,
      after: saved,
      userId,
    }, { manager: mg });

    return saved;
  }

  private async getSettings(
    tenantId: string,
    mg: EntityManager,
  ): Promise<PortfolioSettings> {
    return ensurePortfolioSettings(mg, tenantId);
  }

  private async isMandatoryBypassActive(
    criteriaValues: Record<string, string>,
    tenantId: string,
    settings: PortfolioSettings,
    mg: EntityManager,
  ): Promise<boolean> {
    if (!settings.mandatory_bypass_enabled) return false;
    // The rule of the score: the mandatory value of an enabled criterion.
    return choosesMandatoryValue(await loadScoringCriteria(mg, tenantId), criteriaValues);
  }

  // ==================== EFFORT CALCULATION FROM CRITERIA ====================

  /**
   * Calculate effort estimates from Time estimation criteria values.
   * This is used when converting a request to a project.
   *
   * @returns Object with estimated_effort_it and estimated_effort_business (both in man-days)
   */
  async calculateEffortFromCriteria(
    criteriaValues: Record<string, string>,
    tenantId: string,
    opts?: { manager?: EntityManager },
  ): Promise<{ estimated_effort_it: number | null; estimated_effort_business: number | null }> {
    const mg = opts?.manager ?? this.repo.manager;
    const criteriaRepo = mg.getRepository(PortfolioCriterion);
    const valuesRepo = mg.getRepository(PortfolioCriterionValue);

    // Find Time estimation criteria by system_key
    const timeEstimationCriteria = await criteriaRepo.find({
      where: [
        { tenant_id: tenantId, system_key: 'time_estimation_it' },
        { tenant_id: tenantId, system_key: 'time_estimation_business' },
      ],
    });

    let estimatedEffortIt: number | null = null;
    let estimatedEffortBusiness: number | null = null;

    for (const criterion of timeEstimationCriteria) {
      const selectedValueId = criteriaValues[criterion.id];
      if (!selectedValueId) continue;

      // Get the selected value
      const selectedValue = await valuesRepo.findOne({ where: { id: selectedValueId } });
      if (!selectedValue) continue;

      // Parse the label to get effort
      const effort = this.parseEffortFromLabel(selectedValue.label);

      if (criterion.system_key === 'time_estimation_it') {
        estimatedEffortIt = effort;
      } else if (criterion.system_key === 'time_estimation_business') {
        estimatedEffortBusiness = effort;
      }
    }

    return {
      estimated_effort_it: estimatedEffortIt,
      estimated_effort_business: estimatedEffortBusiness,
    };
  }

  /**
   * Parse an effort range label (e.g., "10-20 MD", ">50 MD") to a single effort value.
   * Uses middle of range for normal ranges, and low + 50% for open-ended ranges.
   */
  private parseEffortFromLabel(label: string): number | null {
    if (!label) return null;

    // Handle open-ended range like ">50 MD"
    const openMatch = label.match(/^>(\d+)/);
    if (openMatch) {
      const low = parseInt(openMatch[1], 10);
      return low + (low * 0.5); // e.g., >50 -> 75
    }

    // Handle normal range like "10-20 MD" or "0-10 MD"
    const rangeMatch = label.match(/^(\d+)-(\d+)/);
    if (rangeMatch) {
      const low = parseInt(rangeMatch[1], 10);
      const high = parseInt(rangeMatch[2], 10);
      return (low + high) / 2; // e.g., 10-20 -> 15
    }

    return null;
  }

  // ==================== DEFAULT CRITERIA SEEDING ====================

  /**
   * Seed default evaluation criteria for a new tenant, in its seed language.
   * Based on specification section 4.5 "Default Criteria".
   * Reads sent together may all find no criteria: the insert of a criterion another one has just
   * written waits for that transaction, then does nothing, and the criterion keeps its values.
   * Returns how many criteria this call inserted.
   */
  private async seedDefaultCriteria(tenantId: string, mg: EntityManager): Promise<number> {
    // Named in the workspace seed language (`metadata.language`), English when absent.
    const [tenant] = await mg.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]);
    const defaultCriteria = defaultCriteriaIn(tenantSeedLanguage(tenant?.metadata));
    let inserted = 0;

    for (let i = 0; i < defaultCriteria.length; i++) {
      const def = defaultCriteria[i];

      // No conflict target: the name and the system key are both unique in the tenant.
      const [criterion] = await mg.query(
        `INSERT INTO portfolio_criteria (tenant_id, name, system_key, enabled, inverted, weight, display_order)
         VALUES ($1, $2, $3, true, $4, $5, $6)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [tenantId, def.name, def.system_key || null, def.inverted, def.weight, i],
      );
      if (!criterion) continue;
      inserted++;

      for (let j = 0; j < def.values.length; j++) {
        const v = def.values[j];
        await mg.query(
          `INSERT INTO portfolio_criterion_values (tenant_id, criterion_id, label, position, triggers_mandatory_bypass)
           VALUES ($1, $2, $3, $4, $5)`,
          [tenantId, criterion.id, v.label, j, v.triggers_mandatory_bypass === true],
        );
      }
    }
    return inserted;
  }
}
