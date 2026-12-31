import type { PortfolioLinkedReads } from '../portfolio-linked-reads';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import {
  DEFAULT_PROJECT_SCHEDULING_MODE,
  PortfolioProject,
  PROJECT_SCHEDULING_MODES,
  ProjectOrigin,
  ProjectSchedulingMode,
  ProjectStatus,
} from '../portfolio-project.entity';
import { PortfolioActivity } from '../portfolio-activity.entity';
import { normalizeMarkdownRichText } from '../../common/markdown-worker';
import { ParticipationAccessScope } from '../../auth/business-contributor-scope';
import type { AuditSourceOptions } from '../../audit/audit.service';
import { timeZoneOf } from '../../common/csv-sheet/request-options';
import { todayIn } from './portfolio-flow-report.service';

/**
 * Common options for service methods.
 */
export interface ServiceOpts {
  manager?: EntityManager;
  userId?: string | null;
  tenantId?: string;
  accessScope?: ParticipationAccessScope;
  /**
   * The reader holds the budget right. Without it, a project's budget lines are counted, never
   * named (data-scoped access, spec §5.4). Absent means no.
   */
  readsBudget?: boolean;
  /**
   * What the project may name of other records (`get`): source requests on the requests right and
   * inside a Business Contributor's participation. Absent names none of them.
   */
  linked?: PortfolioLinkedReads;
  /**
   * The source of the write's audit rows when it is not the person on the screen (Kad's card:
   * `ai_chat` and its preview); the person's own when absent.
   */
  audit?: AuditSourceOptions;
  /**
   * The zone of the person who writes (the browser's, or the chat's): it dates the actual start and
   * end a status sets. Absent or unknown: the person's own zone, then UTC (`timeZoneOf`).
   */
  timeZone?: string | null;
}

/**
 * A baseline is stored when its start or end date is present, the signal the
 * Timeline uses to show it. The first move to In progress copies the current
 * plan into the four baseline fields. A later move leaves a stored baseline.
 *
 * The photo of the costs is apart: the caller takes it at every move to In
 * progress of a project without one (`PortfolioCostBaselinesService.captureFirst`,
 * P42), after the project is saved, in the same transaction.
 */
export function captureBaselineOnce(project: PortfolioProject): void {
  if (project.baseline_start_date != null || project.baseline_end_date != null) return;
  project.baseline_start_date = project.planned_start;
  project.baseline_end_date = project.planned_end;
  project.baseline_effort_it = project.estimated_effort_it;
  project.baseline_effort_business = project.estimated_effort_business;
}

/**
 * Valid project statuses.
 */
export const PROJECT_STATUSES: ProjectStatus[] = [
  'waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold', 'done', 'cancelled',
];

/**
 * Status transition rules.
 */
export const STATUS_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  waiting_list: ['planned', 'in_progress', 'on_hold', 'cancelled'],
  planned: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['in_testing', 'done', 'on_hold', 'cancelled'],
  in_testing: ['in_progress', 'done', 'on_hold', 'cancelled'],
  on_hold: ['waiting_list', 'planned', 'in_progress', 'cancelled'],
  done: [], // Terminal
  cancelled: [], // Terminal
};

/**
 * Base class with shared utilities for portfolio project services.
 */
export abstract class PortfolioProjectsBaseService {
  constructor(protected readonly projectRepo: Repository<PortfolioProject>) {}

  protected getRepo(manager?: EntityManager): Repository<PortfolioProject> {
    return manager ? manager.getRepository(PortfolioProject) : this.projectRepo;
  }

  protected getManager(opts?: ServiceOpts): EntityManager {
    return opts?.manager ?? this.projectRepo.manager;
  }

  /** @param storedValue the text the field holds now, on an update: a write that repeats it is kept as it is */
  protected async normalizeNullable(value: unknown, storedValue?: string | null): Promise<string | null> {
    return await normalizeMarkdownRichText(value, { storedValue });
  }

  protected normalizeOrigin(value: unknown): ProjectOrigin {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'fast_track' || v === 'fast-track') return 'fast_track';
    if (v === 'legacy') return 'legacy';
    return 'standard';
  }

  protected normalizeStatus(value: unknown): ProjectStatus {
    const v = String(value || '').trim().toLowerCase();
    if (!PROJECT_STATUSES.includes(v as ProjectStatus)) {
      throw new BadRequestException(`Invalid status: ${value}`);
    }
    return v as ProjectStatus;
  }

  /**
   * The scheduling mode a write sets: one of the two modes, else refused (a list or an object
   * included). A blank or null value keeps `current` (the stored mode on an update, the default on
   * a creation).
   */
  protected normalizeSchedulingMode(value: unknown, current: ProjectSchedulingMode = DEFAULT_PROJECT_SCHEDULING_MODE): ProjectSchedulingMode {
    if (value == null) return current;
    if (typeof value !== 'string') {
      throw new BadRequestException(`Invalid scheduling mode. Use ${PROJECT_SCHEDULING_MODES.join(' or ')}.`);
    }
    const v = value.trim().toLowerCase();
    if (!v) return current;
    if (!(PROJECT_SCHEDULING_MODES as readonly string[]).includes(v)) {
      throw new BadRequestException(`Invalid scheduling mode: ${value}. Use ${PROJECT_SCHEDULING_MODES.join(' or ')}.`);
    }
    return v as ProjectSchedulingMode;
  }

  protected validateStatusTransition(current: ProjectStatus, next: ProjectStatus): void {
    if (!STATUS_TRANSITIONS[current].includes(next)) {
      throw new BadRequestException(
        `Cannot transition from '${current}' to '${next}'`
      );
    }
  }

  /**
   * Validate requirements before transitioning to 'in_progress'
   */
  protected validateInProgressRequirements(
    existing: PortfolioProject,
    body: Partial<PortfolioProject>,
  ): void {
    const plannedStart = body.planned_start ?? existing.planned_start;
    const plannedEnd = body.planned_end ?? existing.planned_end;
    const effortIt = body.estimated_effort_it ?? existing.estimated_effort_it;

    const missing: string[] = [];
    if (!plannedStart) missing.push('planned_start');
    if (!plannedEnd) missing.push('planned_end');
    if (effortIt == null) missing.push('estimated_effort_it');
    // Business effort is optional - treat null as 0

    if (missing.length > 0) {
      throw new BadRequestException(
        `Cannot move to 'in_progress'. Missing required fields: ${missing.join(', ')}`
      );
    }
  }

  /**
   * The actual start or end a status sets: today for the person who changes it. Without a person or
   * a known zone, the UTC day.
   */
  protected async actualDay(mg: EntityManager, tenantId: string, userId: string | null, timeZone?: string | null): Promise<Date> {
    // The column takes the day as text; the entity's `Date` type is what the driver reads back.
    return todayIn(await timeZoneOf(mg, tenantId, userId, timeZone)) as unknown as Date;
  }

  async ensureProject(id: string, manager?: EntityManager): Promise<PortfolioProject> {
    const repo = this.getRepo(manager);
    const project = await repo.findOne({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  protected async logActivity(
    mg: EntityManager,
    data: Partial<PortfolioActivity>,
  ): Promise<PortfolioActivity> {
    const repo = mg.getRepository(PortfolioActivity);
    const activity = repo.create(data);
    return repo.save(activity);
  }
}
