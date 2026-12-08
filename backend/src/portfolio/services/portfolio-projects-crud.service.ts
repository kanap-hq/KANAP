import { idsInScope } from '../portfolio-linked-reads';
import { BadRequestException, Inject, Injectable, NotFoundException, forwardRef } from '@nestjs/common';
import { linkedLineOf } from '../../spend/budget-nature';
import { dateRecordMarkedMeanwhile, markLinkedEnds } from '../../common/relations/linked-ends';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { PortfolioProject, ProjectStatus, ProjectOrigin } from '../portfolio-project.entity';
import { PortfolioRequest } from '../portfolio-request.entity';
import { PortfolioRequestProject } from '../portfolio-request-project.entity';
import { PortfolioProjectTeam } from '../portfolio-project-team.entity';
import { PortfolioProjectContact } from '../portfolio-project-contact.entity';
import { PortfolioProjectOpex } from '../portfolio-project-opex.entity';
import { PortfolioProjectDependency } from '../portfolio-project-dependency.entity';
import { TeamRole } from '../portfolio-request-team.entity';
import { AuditService, type AuditSourceOptions } from '../../audit/audit.service';
import { resolveRecordCreators } from '../../audit/record-creator.util';
import { ItemNumberService } from '../../common/item-number.service';
import { PortfolioCriteriaService } from '../portfolio-criteria.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { ShareItemDto } from '../../notifications/dto/share-item.dto';
import { shareRecipientsOf } from '../../notifications/share-recipients';
import { displayName } from '../../common/display-name';
import { captureBaselineOnce, PortfolioProjectsBaseService, ServiceOpts } from './portfolio-projects-base.service';
import { computeAutoAllocations } from '../utils/allocation-utils';
import { formatItemLabel } from '../utils/activity-labels';
import { detectChanges, PROJECT_TRACKED_FIELDS, resolveDisplayNames } from '../../common/change-detection';
import { normalizeMarkdownRichText } from '../../common/markdown-worker';
import { loadSlotBodies } from '../../knowledge/integrated-document-bodies';
import { IntegratedDocumentsService } from '../../knowledge/integrated-documents.service';
import { ParticipationAccessScope, projectParticipantCondition } from '../../auth/business-contributor-scope';
import { activityBudgetLines, budgetLineActivitiesForReader } from '../budget-line-activity';
import { readsPartOf, withCountedLinkChanges } from '../../common/relations/linked-activity';
import { auditedLinkSet, hiddenLineCount } from '../../data-access/hidden-links';
import { singleChangedId } from '../../audit/audit-parent-rules';
import { budgetLineIdsOfKind, CAPEX_ITEMS_NOT_FOUND, insertProjectBudgetLinks, lockProject, OPEX_ITEMS_NOT_FOUND } from '../project-budget-links.util';
import { givenMembership, membershipReadLock, PORTFOLIO_PAIRS, settleRecordMembership } from '../../common/record-membership';
import { appliedLinks, wroteLinks } from '../portfolio-link-writes.util';
import { PortfolioCostBaselinesService } from '../portfolio-cost-baselines.service';

const ACTUAL_DATE_FIELDS = ['actual_start', 'actual_end'] as const;

/**
 * Actual dates come from the status, and from the projects import, which does not call this
 * service. Creation, update and request conversion refuse them.
 */
function refuseActualDates(body: object | null | undefined): void {
  if (body == null || typeof body !== 'object') return;
  const present = ACTUAL_DATE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(body, field));
  if (present.length === 0) return;
  const listed = present.join(' and ');
  const dates = present.length === 1 ? 'The date comes' : 'The dates come';
  throw new BadRequestException(`${listed} cannot be set here. ${dates} from the project status.`);
}

/**
 * Service for core CRUD operations on portfolio projects.
 */
@Injectable()
export class PortfolioProjectsCrudService extends PortfolioProjectsBaseService {
  constructor(
    @InjectRepository(PortfolioProject) projectRepo: Repository<PortfolioProject>,
    @InjectRepository(PortfolioRequest)
    private readonly requestRepo: Repository<PortfolioRequest>,
    private readonly audit: AuditService,
    @Inject(forwardRef(() => PortfolioCriteriaService))
    private readonly criteriaService: PortfolioCriteriaService,
    private readonly notifications: NotificationsService,
    private readonly itemNumberService: ItemNumberService,
    private readonly integratedDocuments: IntegratedDocumentsService,
    @Inject(forwardRef(() => PortfolioCostBaselinesService))
    private readonly baselines: PortfolioCostBaselinesService,
  ) {
    super(projectRepo);
  }

  private requireActivityAuthor(userId?: string | null): string {
    if (!userId) throw new BadRequestException('userId is required for change activity logging');
    return userId;
  }

  private async resolveUserNamesByIds(mg: EntityManager, userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return [];
    const rows = await mg.query<Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>>(
      `SELECT id, first_name, last_name, email
       FROM users
       WHERE id = ANY($1::uuid[])`,
      [userIds],
    );
    const byId = new Map<string, string>();
    for (const row of rows) {
      const fullName = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
      byId.set(row.id, fullName || row.email || row.id);
    }
    return userIds.map((id) => byId.get(id) ?? id).sort((a, b) => a.localeCompare(b));
  }



  /**
   * Get a single project by ID with optional related data.
   */
  async assertVisible(
    id: string,
    accessScope: ParticipationAccessScope | undefined,
    opts?: ServiceOpts,
  ): Promise<void> {
    if (!accessScope) return;
    const mg = this.getManager(opts);
    const rows = await mg.query(
      `SELECT 1
       FROM portfolio_projects p
       WHERE p.id = $1
         AND ${projectParticipantCondition('p', '$2')}
       LIMIT 1`,
      [id, accessScope.userId],
    );
    if (rows.length === 0) throw new NotFoundException('Project not found');
  }

  async get(id: string, query: any, opts?: ServiceOpts) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProject);

    const includeRaw = typeof query === 'string' ? query : (query?.include || '');
    const include = new Set(
      includeRaw.split(',').map((s: string) => s.trim()).filter(Boolean)
    );

    await this.assertVisible(id, opts?.accessScope, { manager: mg });

    const project = await repo.findOne({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');

    const result: any = { ...project };

    // Load team members
    if (include.has('team')) {
      const team = await mg.query(
        `SELECT pt.*, u.email, u.first_name, u.last_name
         FROM portfolio_project_team pt
         JOIN users u ON u.id = pt.user_id
         WHERE pt.project_id = $1`,
        [id]
      );
      result.business_team = team.filter((t: any) => t.role === 'business_team');
      result.it_team = team.filter((t: any) => t.role === 'it_team');
    }

    // Load sponsors/leads
    if (include.has('sponsors') || include.has('team')) {
      const userIds = [
        project.business_sponsor_id,
        project.business_lead_id,
        project.it_sponsor_id,
        project.it_lead_id,
      ].filter(Boolean) as string[];

      if (userIds.length > 0) {
        const users = await mg.query(
          `SELECT id, email, first_name, last_name FROM users WHERE id = ANY($1)`,
          [userIds]
        );
        const userMap = Object.fromEntries(users.map((u: any) => [u.id, u]));
        result.business_sponsor = project.business_sponsor_id ? userMap[project.business_sponsor_id] : null;
        result.business_lead = project.business_lead_id ? userMap[project.business_lead_id] : null;
        result.it_sponsor = project.it_sponsor_id ? userMap[project.it_sponsor_id] : null;
        result.it_lead = project.it_lead_id ? userMap[project.it_lead_id] : null;
      }
    }

    // Load external contacts
    if (include.has('contacts')) {
      result.external_contacts = await mg.query(
        `SELECT c.* FROM portfolio_project_contacts pc
         JOIN contacts c ON c.id = pc.contact_id
         WHERE pc.project_id = $1`,
        [id]
      );
    }

    // Load company/department
    if (include.has('company') && project.company_id) {
      const companies = await mg.query(`SELECT id, name FROM companies WHERE id = $1`, [project.company_id]);
      result.company = companies[0] || null;
    }
    if (include.has('department') && project.department_id) {
      const departments = await mg.query(`SELECT id, name FROM departments WHERE id = $1`, [project.department_id]);
      result.department = departments[0] || null;
    }

    // Load source requests: a reader of requests sees those they may open; for anyone else the list is null.
    if (include.has('source_requests')) {
      if (opts?.linked?.reads.requests !== true) {
        result.source_requests = null;
      } else {
        const sourceRequests: Array<{ id: string }> = await mg.query(
          `SELECT r.id, r.item_number, r.name, r.status, r.priority_score
           FROM portfolio_request_projects rp
           JOIN portfolio_requests r ON r.id = rp.request_id
           WHERE rp.project_id = $1`,
          [id]
        );
        const visible = await idsInScope(mg, 'requests', sourceRequests.map((row) => row.id), opts.linked.requestScope);
        result.source_requests = sourceRequests.filter((row) => visible.has(String(row.id)));
      }
    }

    // Load URLs
    if (include.has('urls')) {
      result.urls = await mg.query(
        `SELECT * FROM portfolio_project_urls WHERE project_id = $1 ORDER BY created_at`,
        [id]
      );
    }

    // Load dependencies
    if (include.has('dependencies')) {
      const rawDeps = await mg.query(
        `SELECT d.*, p.name as project_name, p.status as project_status
         FROM portfolio_project_dependencies d
         LEFT JOIN portfolio_projects p ON p.id = d.depends_on_project_id
         WHERE d.project_id = $1`,
        [id]
      );
      // A Business Contributor's dependencies stop at the projects they take part in.
      const visible = await idsInScope(mg, 'projects', rawDeps.map((d: any) => d.depends_on_project_id), opts?.accessScope);
      result.dependencies = rawDeps.filter((d: any) => visible.has(String(d.depends_on_project_id))).map((d: any) => ({
        id: d.id,
        target_type: 'project' as const,
        target_id: d.depends_on_project_id,
        target_name: d.project_name,
        target_status: d.project_status,
      }));
    }

    // Load attachments (exclude inline images)
    if (include.has('attachments')) {
      result.attachments = await mg.query(
        `SELECT id, original_filename, mime_type, size, created_at
         FROM portfolio_project_attachments WHERE project_id = $1 AND source_field IS NULL ORDER BY created_at`,
        [id]
      );
    }

    // Load activity history
    if (include.has('activities')) {
      const activities = await mg.query(
        `SELECT a.*, u.email, u.first_name, u.last_name
         FROM portfolio_activities a
         LEFT JOIN users u ON u.id = a.author_id
         WHERE a.project_id = $1
           AND a.tenant_id = app_current_tenant()
         ORDER BY a.created_at DESC, a.id`,
        [id]
      );
      // Budget lines in the history: named only as far as the reader may read them. The
      // applications and assets, and the request the project came from: named only to a reader
      // of every record of the family.
      const linked = opts?.linked;
      result.activities = withCountedLinkChanges(await budgetLineActivitiesForReader(mg, activities, opts?.readsBudget === true), {
        applications: readsPartOf(linked?.reads, 'applications', linked?.applicationScope),
        assets: readsPartOf(linked?.reads, 'assets'),
        created_from_request: readsPartOf(linked?.reads, 'requests', linked?.requestScope),
      });
      const creators = await resolveRecordCreators(mg, 'portfolio_projects', [id]);
      result.created_by_name = creators.get(id) ?? null;
    }

    // Load phases
    if (include.has('phases')) {
      result.phases = await mg.query(
        `SELECT * FROM portfolio_project_phases
         WHERE project_id = $1
         ORDER BY sequence`,
        [id]
      );
    }

    // Load milestones
    if (include.has('milestones')) {
      result.milestones = await mg.query(
        `SELECT m.*, p.name as phase_name
         FROM portfolio_project_milestones m
         LEFT JOIN portfolio_project_phases p ON p.id = m.phase_id
         WHERE m.project_id = $1
         ORDER BY COALESCE(p.sequence, 999999), m.target_date NULLS LAST`,
        [id]
      );
    }

    // Load time entries
    if (include.has('time_entries')) {
      result.time_entries = await mg.query(
        `SELECT te.*,
                u.email as user_email, u.first_name as user_first_name, u.last_name as user_last_name,
                lb.email as logged_by_email, lb.first_name as logged_by_first_name, lb.last_name as logged_by_last_name
         FROM portfolio_project_time_entries te
         LEFT JOIN users u ON u.id = te.user_id
         LEFT JOIN users lb ON lb.id = te.logged_by_id
         WHERE te.project_id = $1
         ORDER BY te.logged_at DESC`,
        [id]
      );
    }

    // Budget lines: listed for a reader with the budget right (the lines they can read, the others
    // counted), counted only without it, as the Relations tab (spec §5.4).
    const wantsCapex = include.has('capex') || include.has('financials');
    const wantsOpex = include.has('opex') || include.has('financials');
    if ((wantsCapex || wantsOpex) && opts?.readsBudget !== true) {
      if (wantsCapex) result.capex_items = null;
      if (wantsOpex) result.opex_items = null;
      // Without the budget right, the family is not counted either.
      result.budget_lines_hidden = 0;
    } else if (wantsCapex || wantsOpex) {
      result.budget_lines_hidden = await hiddenLineCount(mg, 'project', id);
      if (wantsCapex) {
        result.capex_items = await mg.query(
          `SELECT c.id, c.product_name AS description, c.item_number, c.currency, c.status,
                  sup.name as supplier_name
           FROM portfolio_project_opex pc
           JOIN spend_items c ON c.id = pc.opex_id AND c.nature = 'capex'
           LEFT JOIN suppliers sup ON sup.id = c.supplier_id
           WHERE pc.project_id = $1`,
          [id]
        );
      }
      if (wantsOpex) {
        result.opex_items = await mg.query(
          `SELECT s.id, s.product_name, s.item_number, s.description, s.currency, s.status,
                  sup.name as supplier_name
           FROM portfolio_project_opex po
           JOIN spend_items s ON s.id = po.opex_id AND s.nature = 'opex'
           LEFT JOIN suppliers sup ON sup.id = s.supplier_id
           WHERE po.project_id = $1`,
          [id]
        );
      }
    }

    return result;
  }

  /**
   * Create a new project (fast-track/legacy only).
   */
  async create(
    body: Partial<PortfolioProject>,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProject);

    if (!tenantId) throw new BadRequestException('Tenant context is required');
    refuseActualDates(body);

    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('name is required');

    // Origin must be fast_track or legacy for direct creation
    const origin = this.normalizeOrigin(body.origin);
    if (origin === 'standard') {
      throw new BadRequestException(
        'Standard projects must be created via Request conversion. Use origin: fast_track or legacy.'
      );
    }
    const purposeContent = await this.normalizeNullable(body.purpose);
    // A stream in its category, a department in its company (`common/record-membership.ts`).
    const membership = await settleRecordMembership(mg, PORTFOLIO_PAIRS, givenMembership(PORTFOLIO_PAIRS, body as Record<string, unknown>), null, tenantId);

    const entity = repo.create({
      tenant_id: tenantId,
      name,
      source_id: body.source_id || null,
      category_id: membership.category_id ?? null,
      stream_id: membership.stream_id ?? null,
      company_id: membership.company_id ?? null,
      department_id: membership.department_id ?? null,
      origin,
      status: 'waiting_list' as ProjectStatus,
      scheduling_mode: body.scheduling_mode || 'independent',
      priority_score: body.priority_score ?? null,
      execution_progress: 0,
      planned_start: body.planned_start || null,
      planned_end: body.planned_end || null,
      estimated_effort_it: body.estimated_effort_it ?? null,
      estimated_effort_business: body.estimated_effort_business ?? null,
      business_sponsor_id: body.business_sponsor_id || null,
      business_lead_id: body.business_lead_id || null,
      it_sponsor_id: body.it_sponsor_id || null,
      it_lead_id: body.it_lead_id || null,
    });

    entity.item_number = await this.itemNumberService.nextItemNumber('project', tenantId, mg);
    const saved = await repo.save(entity);

    await this.integratedDocuments.provisionForProject(
      {
        id: saved.id,
        tenant_id: saved.tenant_id,
        item_number: saved.item_number,
        name: saved.name,
      },
      {
        purpose: purposeContent,
      },
      userId,
      { manager: mg, audit: opts?.audit },
    );

    await this.audit.log({
      table: 'portfolio_projects',
      recordId: saved.id,
      action: 'create',
      before: null,
      after: saved,
      userId,
      ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef } : {}),
    }, { manager: mg });

    return saved;
  }

  /**
   * Convert an approved request to a project. A request that is already converted is refused:
   * a further project for the same need is created from the portfolio and linked to the request.
   */
  async convertFromRequest(
    requestId: string,
    overrides: Partial<PortfolioProject>,
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    refuseActualDates(overrides);
    const mg = this.getManager(opts);
    const projectRepo = mg.getRepository(PortfolioProject);
    const requestRepo = mg.getRepository(PortfolioRequest);
    const linkRepo = mg.getRepository(PortfolioRequestProject);

    const request = await requestRepo.findOne({ where: { id: requestId } });
    if (!request) throw new NotFoundException('Request not found');

    // A converted request already has its project. A further project for the same need is
    // created from the portfolio and linked to the request.
    if (request.status === 'converted') {
      throw new BadRequestException('This request has already been converted to a project.');
    }
    if (request.status !== 'approved') {
      throw new BadRequestException(
        `Cannot convert request with status '${request.status}'. Request must be Approved.`
      );
    }

    // The dialog's classification over the request's: a stream in its category, a department in its
    // company (`common/record-membership.ts`). An empty override keeps the request's value.
    const overridden = Object.fromEntries(Object.entries(givenMembership(PORTFOLIO_PAIRS, overrides as Record<string, unknown>))
      .filter(([key, value]) => key !== 'company_id' && value != null));
    const classification = {
      category_id: request.category_id,
      stream_id: request.stream_id,
      company_id: request.company_id,
      department_id: request.department_id,
      ...(await settleRecordMembership(mg, PORTFOLIO_PAIRS, overridden, request as unknown as Record<string, unknown>, tenantId)),
    };

    // Calculate effort from Time estimation criteria values
    const effortFromCriteria = await this.criteriaService.calculateEffortFromCriteria(
      request.criteria_values || {},
      tenantId,
      { manager: mg }
    );

    const project = projectRepo.create({
      tenant_id: tenantId,
      name: overrides.name || request.name,
      source_id: overrides.source_id ?? request.source_id,
      category_id: classification.category_id,
      stream_id: classification.stream_id,
      company_id: classification.company_id,
      department_id: classification.department_id,
      origin: 'standard' as ProjectOrigin,
      status: 'waiting_list' as ProjectStatus,
      scheduling_mode: overrides.scheduling_mode ?? 'independent',
      priority_score: request.priority_override
        ? request.override_value
        : request.priority_score,
      criteria_values: request.criteria_values || {},
      priority_override: request.priority_override,
      override_value: request.override_value,
      override_justification: request.override_justification,
      execution_progress: 0,
      planned_start: overrides.planned_start || null,
      planned_end: overrides.planned_end || null,
      estimated_effort_it: overrides.estimated_effort_it ?? effortFromCriteria.estimated_effort_it,
      estimated_effort_business: overrides.estimated_effort_business ?? effortFromCriteria.estimated_effort_business,
      business_sponsor_id: overrides.business_sponsor_id ?? request.business_sponsor_id,
      business_lead_id: overrides.business_lead_id ?? request.business_lead_id,
      it_sponsor_id: overrides.it_sponsor_id ?? request.it_sponsor_id,
      it_lead_id: overrides.it_lead_id ?? request.it_lead_id,
    });

    project.item_number = await this.itemNumberService.nextItemNumber('project', tenantId, mg);
    const savedProject = await projectRepo.save(project);

    // Create bidirectional link
    await linkRepo.save(linkRepo.create({
      tenant_id: tenantId,
      request_id: requestId,
      project_id: savedProject.id,
    }));

    const requestBefore = { ...request };
    request.status = 'converted';
    request.converted_date = new Date();
    await requestRepo.save(request);
    // The request's row names the project it became (`converted_to_project_id`, beside the saved
    // row): its history reads "Converted to project: PRJ-7".
    await this.audit.log({
      table: 'portfolio_requests',
      recordId: request.id,
      action: 'update',
      before: requestBefore,
      after: { ...request, converted_to_project_id: savedProject.id },
      userId,
    }, { manager: mg });

    await this.logActivity(mg, {
      request_id: requestId,
      tenant_id: tenantId,
      author_id: userId,
      type: 'change',
      changed_fields: { status: ['approved', 'converted'] },
    });

    await this.integratedDocuments.createProjectPurposeFromRequest(
      {
        id: request.id,
        tenant_id: request.tenant_id,
        item_number: request.item_number,
        name: request.name,
      },
      {
        id: savedProject.id,
        tenant_id: savedProject.tenant_id,
        item_number: savedProject.item_number,
        name: savedProject.name,
      },
      userId,
      { manager: mg },
    );

    // Copy related data from request to project
    await this.copyTeamFromRequest(requestId, savedProject.id, tenantId, mg);
    await this.copyContactsFromRequest(requestId, savedProject.id, tenantId, mg);
    await this.copyCapexFromRequest(requestId, savedProject.id, tenantId, mg, userId);
    await this.copyOpexFromRequest(requestId, savedProject.id, tenantId, mg, userId);
    await this.copyCostsFromRequest(requestId, savedProject.id, tenantId, mg, userId);
    await this.copyDependenciesFromRequest(requestId, savedProject.id, tenantId, mg);
    await this.copyBusinessProcessesFromRequest(requestId, savedProject.id, tenantId, mg);

    // The new project's activity starts with a single entry: where it came from. Its History also
    // lists the budget lines copied, and each line's History the project (`auditBudgetLines`).
    await this.logActivity(mg, {
      project_id: savedProject.id,
      tenant_id: tenantId,
      author_id: userId,
      type: 'change',
      changed_fields: {
        created_from_request: [null, formatItemLabel('REQ', request.item_number, request.name)],
      },
    });

    await this.audit.log({
      table: 'portfolio_projects',
      recordId: savedProject.id,
      action: 'create',
      before: null,
      // The request it came from rides beside the saved row: the history reads "Created from request".
      after: { ...savedProject, source_request_id: requestId },
      userId,
    }, { manager: mg });

    return savedProject;
  }

  /**
   * Update an existing project.
   */
  async update(
    id: string,
    body: Partial<PortfolioProject> & {
      is_decision?: boolean;
      decision_outcome?: string;
      decision_context?: string;
      decision_rationale?: string;
    },
    tenantId: string,
    userId: string | null,
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProject);

    // Read under the write's lock when the body sets a pair (`membershipReadLock`).
    const existing = await repo.findOne({ where: { id }, ...membershipReadLock(mg, PORTFOLIO_PAIRS, body as Record<string, unknown>) });
    if (!existing) throw new NotFoundException('Project not found');
    refuseActualDates(body);

    const before = { ...existing };
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    // The purpose lives in a bound document. A text that repeats what is stored is kept as it is.
    const nextPurpose = has('purpose')
      ? await this.normalizeNullable(
        body.purpose,
        (await loadSlotBodies(mg, existing.tenant_id, 'projects', [existing.id], ['purpose'])).get(existing.id)?.get('purpose'),
      )
      : undefined;

    // Status transition handling
    let movedToInProgress = false;
    if (has('status')) {
      const newStatus = this.normalizeStatus(body.status);
      if (newStatus !== existing.status) {
        this.validateStatusTransition(existing.status, newStatus);
      }

      // Transition to 'in_progress' - capture baseline
      if (newStatus === 'in_progress' && existing.status !== 'in_progress') {
        this.validateInProgressRequirements(existing, body);

        // Normalize null business effort to 0
        if (existing.estimated_effort_business == null) {
          existing.estimated_effort_business = 0;
        }

        captureBaselineOnce(existing);
        movedToInProgress = true;
        // The actual start is set once, the first time the project moves to In progress.
        if (existing.actual_start == null) {
          existing.actual_start = new Date();
        }
      }

      // Set actual end date when transitioning to 'done'
      if (newStatus === 'done' && existing.status !== 'done') {
        existing.actual_end = new Date();
      }

      existing.status = newStatus;
    }

    // Overview fields
    if (has('name')) {
      const name = String(body.name || '').trim();
      if (!name) throw new BadRequestException('name cannot be empty');
      existing.name = name;
    }
    if (has('origin')) {
      // A direct project may switch between fast-track and legacy; a converted one stays standard.
      const origin = this.normalizeOrigin(body.origin);
      if (existing.origin === 'standard' || origin === 'standard') {
        throw new BadRequestException('Only a fast-track or legacy project can change its origin, to fast-track or legacy.');
      }
      existing.origin = origin;
    }
    if (has('source_id')) existing.source_id = body.source_id || null;
    // A stream in its category, a department in its company: a category changed alone drops a stream
    // of another category (`common/record-membership.ts`).
    const membership = await settleRecordMembership(mg, PORTFOLIO_PAIRS, givenMembership(PORTFOLIO_PAIRS, body as Record<string, unknown>), existing, existing.tenant_id);
    Object.assign(existing, membership);
    if (has('scheduling_mode')) existing.scheduling_mode = body.scheduling_mode || 'independent';
    if (has('priority_score')) existing.priority_score = body.priority_score ?? null;
    if (has('execution_progress')) {
      const progress = Number(body.execution_progress);
      if (isNaN(progress) || progress < 0 || progress > 100) {
        throw new BadRequestException('execution_progress must be between 0 and 100');
      }
      existing.execution_progress = progress;
    }

    // Timeline fields
    if (has('planned_start')) existing.planned_start = body.planned_start || null;
    if (has('planned_end')) existing.planned_end = body.planned_end || null;

    // Effort fields
    if (has('estimated_effort_it')) existing.estimated_effort_it = body.estimated_effort_it ?? null;
    if (has('estimated_effort_business')) existing.estimated_effort_business = body.estimated_effort_business ?? null;
    if (has('actual_effort_it')) existing.actual_effort_it = body.actual_effort_it ?? null;
    if (has('actual_effort_business')) existing.actual_effort_business = body.actual_effort_business ?? null;

    // Team
    if (has('business_sponsor_id')) existing.business_sponsor_id = body.business_sponsor_id || null;
    if (has('business_lead_id')) existing.business_lead_id = body.business_lead_id || null;
    if (has('it_sponsor_id')) existing.it_sponsor_id = body.it_sponsor_id || null;
    if (has('it_lead_id')) existing.it_lead_id = body.it_lead_id || null;

    // The purpose lives in a bound document: its change writes the project's history entry
    // (portfolio_project_documents), which dates it (audit/record-dating.ts).
    const saved = await repo.save(existing);
    // The budget: the photo of the costs when the project has none (P42), after the save (it reads the saved
    // estimate), in the same transaction.
    if (movedToInProgress) await this.baselines.captureFirst(tenantId, saved.id, { manager: mg, userId, audit: opts?.audit });
    const sourceDescriptor = {
      id: saved.id,
      tenant_id: saved.tenant_id,
      item_number: saved.item_number,
      name: saved.name,
    };

    if (has('purpose')) {
      await this.integratedDocuments.writeSourceSlotContent(
        'projects',
        sourceDescriptor,
        'purpose',
        nextPurpose,
        userId,
        { manager: mg, logSourceActivity: true, audit: opts?.audit },
      );
    }
    if (before.name !== saved.name) {
      await this.integratedDocuments.syncTitles('projects', sourceDescriptor, userId, { manager: mg, audit: opts?.audit });
    }

    // Log status change as activity (optionally as decision)
    if (has('status') && before.status !== saved.status) {
      const isDecision = body.is_decision === true;
      await this.logActivity(mg, {
        project_id: id,
        tenant_id: tenantId,
        author_id: userId,
        type: isDecision ? 'decision' : 'change',
        content: isDecision
          ? await normalizeMarkdownRichText(body.decision_rationale, { fieldName: 'decision_rationale' })
          : null,
        context: isDecision ? (body.decision_context || null) : null,
        decision_outcome: isDecision ? (body.decision_outcome as any || null) : null,
        changed_fields: { status: [before.status, saved.status] },
      });

      // Notify status change (fire-and-forget)
      const recipients = await this.notifications.getProjectRecipients(id, mg);
      this.notifications.notifyStatusChange({
        itemType: 'project',
        itemId: id,
        itemName: saved.name,
        oldStatus: before.status,
        newStatus: saved.status,
        recipients,
        tenantId,
        excludeUserId: userId ?? undefined,
        itemRef: `PRJ-${saved.item_number}`,
      });
    }

    // Notify when lead/sponsor roles are assigned to new users
    const roleChanges: Array<{ field: string; oldId: string | null; newId: string | null; role: string }> = [
      { field: 'business_sponsor_id', oldId: before.business_sponsor_id, newId: saved.business_sponsor_id, role: 'Business Sponsor' },
      { field: 'business_lead_id', oldId: before.business_lead_id, newId: saved.business_lead_id, role: 'Business Lead' },
      { field: 'it_sponsor_id', oldId: before.it_sponsor_id, newId: saved.it_sponsor_id, role: 'IT Sponsor' },
      { field: 'it_lead_id', oldId: before.it_lead_id, newId: saved.it_lead_id, role: 'IT Lead' },
    ];
    for (const change of roleChanges) {
      // Only notify if a NEW user is assigned (not when clearing or same user)
      // Exclude users with system roles (e.g., Contact) who cannot log in
      if (change.newId && change.newId !== change.oldId) {
        const user = await mg.query(
          `SELECT u.id, u.email, u.first_name, u.last_name, u.locale FROM users u
           JOIN roles ro ON ro.id = u.role_id
           WHERE u.id = $1 AND u.status = 'enabled'
             AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [change.newId],
        );
        if (user.length > 0) {
          // Notify the added user
          this.notifications.notifyTeamAdded({
            itemType: 'project',
            itemId: id,
            itemName: saved.name,
            role: change.role,
            addedUser: { userId: user[0].id, email: user[0].email, locale: user[0].locale },
            tenantId,
            itemRef: `PRJ-${saved.item_number}`,
          });
          // Notify IT Lead about the team change
          const addedUserName = [user[0].first_name, user[0].last_name].filter(Boolean).join(' ') || 'Unknown';
          this.notifications.notifyItLeadOfTeamChange({
            itemType: 'project',
            itemId: id,
            itemName: saved.name,
            addedUserName,
            role: change.role,
            itLeadId: saved.it_lead_id,
            actorId: userId,
            addedUserId: user[0].id,
            tenantId,
          });
        }
      }
    }

    const changes = detectChanges(
      before as unknown as Record<string, unknown>,
      saved as unknown as Record<string, unknown>,
      PROJECT_TRACKED_FIELDS,
    );
    if (changes.length > 0) {
      const changedFields = await resolveDisplayNames(changes, PROJECT_TRACKED_FIELDS, mg);
      await this.logActivity(mg, {
        project_id: id,
        tenant_id: tenantId,
        author_id: userId,
        type: 'change',
        changed_fields: changedFields,
      });
    }

    await this.audit.log({
      table: 'portfolio_projects',
      recordId: id,
      action: 'update',
      before,
      after: saved,
      userId,
      ...(opts?.audit ? { source: opts.audit.source, sourceRef: opts.audit.sourceRef } : {}),
    }, { manager: mg });

    return saved;
  }

  /**
   * Bulk replace team members for a role.
   */
  async bulkReplaceTeam(
    projectId: string,
    role: TeamRole,
    userIds: string[],
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProjectTeam);
    const actorId = this.requireActivityAuthor(opts?.userId);

    const unique = Array.from(new Set((userIds || []).filter(Boolean)));
    const existing = await repo.find({ where: { project_id: projectId, role } });
    const beforeIds = Array.from(new Set(existing.map((e) => e.user_id)));

    const toDelete = existing.filter((e) => !unique.includes(e.user_id));
    const existingSet = new Set(existing.map((e) => e.user_id));

    const project = await this.ensureProject(projectId, mg);

    const newUserIds = unique.filter((id) => !existingSet.has(id));
    const toInsert = newUserIds.map((id) => repo.create({
      tenant_id: project.tenant_id,
      project_id: projectId,
      user_id: id,
      role,
    }));

    if (toDelete.length > 0) await repo.remove(toDelete);
    if (toInsert.length > 0) await repo.save(toInsert);

    // Notify newly added team members (fire-and-forget)
    // Exclude users with system roles (e.g., Contact) who cannot log in
    if (newUserIds.length > 0) {
      const users = await mg.query(
        `SELECT u.id, u.email, u.first_name, u.last_name, u.locale FROM users u
         JOIN roles ro ON ro.id = u.role_id
         WHERE u.id = ANY($1) AND u.status = 'enabled'
           AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
        [newUserIds]
      );
      for (const user of users) {
        // Notify the added user
        this.notifications.notifyTeamAdded({
          itemType: 'project',
          itemId: projectId,
          itemName: project.name,
          role,
          addedUser: { userId: user.id, email: user.email, locale: user.locale },
          tenantId: project.tenant_id,
          itemRef: `PRJ-${project.item_number}`,
        });
        // Notify IT Lead about the team change
        const addedUserName = [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Unknown';
        this.notifications.notifyItLeadOfTeamChange({
          itemType: 'project',
          itemId: projectId,
          itemName: project.name,
          addedUserName,
          role,
          itLeadId: project.it_lead_id,
          actorId,
          addedUserId: user.id,
          tenantId: project.tenant_id,
        });
      }
    }

    const afterIds = Array.from(new Set(unique));
    const beforeSorted = [...beforeIds].sort();
    const afterSorted = [...afterIds].sort();
    if (JSON.stringify(beforeSorted) !== JSON.stringify(afterSorted)) {
      // One after the other: the request's single connection runs its queries in turn anyway.
      const beforeNames = await this.resolveUserNamesByIds(mg, beforeSorted);
      const afterNames = await this.resolveUserNamesByIds(mg, afterSorted);
      await this.logActivity(mg, {
        project_id: projectId,
        tenant_id: project.tenant_id,
        author_id: actorId,
        type: 'change',
        changed_fields: { [role]: [beforeNames, afterNames] },
      });
      // The history reads the people of the role added and removed, by id.
      await this.audit.log({
        table: 'portfolio_project_team',
        recordId: projectId,
        action: 'update',
        before: { role, ids: beforeSorted },
        after: { role, ids: afterSorted },
        userId: actorId,
      }, { manager: mg });
    }

    return { ok: true, added: toInsert.length, removed: toDelete.length };
  }

  /**
   * Bulk replace external contacts.
   */
  async bulkReplaceContacts(
    projectId: string,
    contactIds: string[],
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProjectContact);

    const unique = Array.from(new Set((contactIds || []).filter(Boolean)));
    const existing = await repo.find({ where: { project_id: projectId } });

    const toDelete = existing.filter((e) => !unique.includes(e.contact_id));
    const existingSet = new Set(existing.map((e) => e.contact_id));

    const project = await this.ensureProject(projectId, mg);

    const toInsert = unique
      .filter((id) => !existingSet.has(id))
      .map((id) => repo.create({
        tenant_id: project.tenant_id,
        project_id: projectId,
        contact_id: id,
      }));

    if (toDelete.length > 0) await repo.remove(toDelete);
    if (toInsert.length > 0) await repo.save(toInsert);

    if (toDelete.length > 0 || toInsert.length > 0) {
      const beforeIds = Array.from(new Set(existing.map((e) => String(e.contact_id).toLowerCase()))).sort();
      const afterIds = Array.from(new Set(unique.map((id) => String(id).toLowerCase()))).sort();
      await this.audit.log({
        table: 'portfolio_project_contacts',
        recordId: projectId,
        action: 'update',
        before: { ids: beforeIds },
        after: { ids: afterIds },
        userId: opts?.userId ?? null,
      }, { manager: mg });
    }

    return { ok: true, added: toInsert.length, removed: toDelete.length };
  }

  /**
   * Bulk replace CAPEX items.
   */
  async bulkReplaceCapex(
    projectId: string,
    capexIds: string[],
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProjectOpex);
    const actorId = this.requireActivityAuthor(opts?.userId);

    // Stored ids are lower case: an upper-case id must compare equal to its stored twin.
    const unique = Array.from(new Set((capexIds || []).filter(Boolean).map((id) => String(id).toLowerCase())));
    const project = await this.ensureProject(projectId, mg);
    // Two saves of the project's lines take turns (the last one wins) and the set is read
    // under the lock; a link the line side stored meanwhile is kept, never a unique
    // violation. See project-budget-links.util.ts.
    const lockedAt = await lockProject(mg, project.tenant_id, projectId);
    if (!lockedAt) throw new NotFoundException('Project not found');
    // The project's links to CAPEX lines only (one table with the OPEX ones since lot Z1,
    // `spend/budget-nature.ts`): a link to an OPEX line is neither replaced nor removed. Every id
    // given names a CAPEX line of the tenant, or the request is refused before anything is written.
    const stored = await repo.find({ where: { project_id: projectId } });
    const capexLines = await budgetLineIdsOfKind(mg, 'capex', project.tenant_id, [...stored.map((e) => e.opex_id), ...unique]);
    if (unique.some((id) => !capexLines.has(id))) throw new BadRequestException(CAPEX_ITEMS_NOT_FOUND);
    const existing = stored.filter((e) => capexLines.has(e.opex_id));
    const beforeIds = Array.from(new Set(existing.map((e) => e.opex_id)));

    const toDelete = existing.filter((e) => !unique.includes(e.opex_id));
    const existingSet = new Set(existing.map((e) => e.opex_id));
    const toInsert = unique.filter((id) => !existingSet.has(id));

    // Only what this call wrote counts: a link the line's side stored or removed meanwhile is not
    // logged twice. Both writes are counted (`portfolio-link-writes.util.ts`).
    const gone: Array<{ id: string }> = toDelete.length === 0 ? [] : await mg.query(
      `WITH gone AS (DELETE FROM portfolio_project_opex WHERE tenant_id = $1 AND id = ANY($2::uuid[]) RETURNING opex_id AS id)
       SELECT id FROM gone`,
      [project.tenant_id, toDelete.map((e) => e.id)],
    );
    const put = await insertProjectBudgetLinks(mg, 'capex', project.tenant_id, toInsert.map((itemId) => ({ projectId, itemId })));
    const written = { removed: gone.map((row) => row.id), added: put.map((link) => link.itemId) };

    const beforeSorted = [...beforeIds].sort();
    const afterSorted = appliedLinks(beforeSorted, written);
    if (wroteLinks(written)) {
      // One after the other: the request's single connection runs its queries in turn anyway.
      const beforeLabels = await activityBudgetLines(mg, 'capex', beforeSorted);
      const afterLabels = await activityBudgetLines(mg, 'capex', afterSorted);
      await this.logActivity(mg, {
        project_id: projectId,
        tenant_id: project.tenant_id,
        author_id: actorId,
        type: 'change',
        changed_fields: { capex_items: [beforeLabels, afterLabels] },
      });
      await this.auditBudgetLines(mg, 'capex', projectId, beforeSorted, afterSorted, actorId, opts?.audit, project.tenant_id);
    } else {
      // Nothing written: a line may have posted a link meanwhile, its dating skipping the project this
      // replacement held (`common/relations/linked-ends.ts`).
      await dateRecordMarkedMeanwhile(mg, 'project', project.tenant_id, projectId, lockedAt);
    }

    return { ok: true, added: written.added.length, removed: written.removed.length };
  }

  /**
   * Bulk replace OPEX items.
   */
  async bulkReplaceOpex(
    projectId: string,
    opexIds: string[],
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const repo = mg.getRepository(PortfolioProjectOpex);
    const actorId = this.requireActivityAuthor(opts?.userId);

    // Stored ids are lower case: an upper-case id must compare equal to its stored twin.
    const unique = Array.from(new Set((opexIds || []).filter(Boolean).map((id) => String(id).toLowerCase())));
    const project = await this.ensureProject(projectId, mg);
    // Two saves of the project's lines take turns (the last one wins) and the set is read
    // under the lock; a link the line side stored meanwhile is kept, never a unique
    // violation. See project-budget-links.util.ts.
    const lockedAt = await lockProject(mg, project.tenant_id, projectId);
    if (!lockedAt) throw new NotFoundException('Project not found');
    // The project's links to OPEX lines only (`spend/budget-nature.ts`): a link to a line of another
    // nature is neither replaced nor removed. Every id given names an OPEX line of the tenant, or
    // the request is refused before anything is written.
    const stored = await repo.find({ where: { project_id: projectId } });
    const opexLines = await budgetLineIdsOfKind(mg, 'opex', project.tenant_id, [...stored.map((e) => e.opex_id), ...unique]);
    if (unique.some((id) => !opexLines.has(id))) throw new BadRequestException(OPEX_ITEMS_NOT_FOUND);
    const existing = stored.filter((e) => opexLines.has(e.opex_id));
    const beforeIds = Array.from(new Set(existing.map((e) => e.opex_id)));

    const toDelete = existing.filter((e) => !unique.includes(e.opex_id));
    const existingSet = new Set(existing.map((e) => e.opex_id));
    const toInsert = unique.filter((id) => !existingSet.has(id));

    // Only what this call wrote counts: a link the line's side stored or removed meanwhile is not
    // logged twice. Both writes are counted (`portfolio-link-writes.util.ts`).
    const gone: Array<{ id: string }> = toDelete.length === 0 ? [] : await mg.query(
      `WITH gone AS (DELETE FROM portfolio_project_opex WHERE tenant_id = $1 AND id = ANY($2::uuid[]) RETURNING opex_id AS id)
       SELECT id FROM gone`,
      [project.tenant_id, toDelete.map((e) => e.id)],
    );
    const put = await insertProjectBudgetLinks(mg, 'opex', project.tenant_id, toInsert.map((itemId) => ({ projectId, itemId })));
    const written = { removed: gone.map((row) => row.id), added: put.map((link) => link.itemId) };

    const beforeSorted = [...beforeIds].sort();
    const afterSorted = appliedLinks(beforeSorted, written);
    if (wroteLinks(written)) {
      // One after the other: the request's single connection runs its queries in turn anyway.
      const beforeLabels = await activityBudgetLines(mg, 'opex', beforeSorted);
      const afterLabels = await activityBudgetLines(mg, 'opex', afterSorted);
      await this.logActivity(mg, {
        project_id: projectId,
        tenant_id: project.tenant_id,
        author_id: actorId,
        type: 'change',
        changed_fields: { opex_items: [beforeLabels, afterLabels] },
      });
      await this.auditBudgetLines(mg, 'opex', projectId, beforeSorted, afterSorted, actorId, opts?.audit, project.tenant_id);
    } else {
      // Nothing written: a line may have posted a link meanwhile, its dating skipping the project this
      // replacement held (`common/relations/linked-ends.ts`).
      await dateRecordMarkedMeanwhile(mg, 'project', project.tenant_id, projectId, lockedAt);
    }

    return { ok: true, added: written.added.length, removed: written.removed.length };
  }

  /**
   * The project's line set of one nature, before and after, as the project's history reads it.
   * The lines a limited person cannot read stayed linked: the row says how many (spec §6.6). The
   * line the set gained or lost, when exactly one changed, is the parent: the line's history reads
   * the row too.
   */
  private async auditBudgetLines(
    mg: EntityManager,
    nature: 'opex' | 'capex',
    projectId: string,
    beforeIds: string[],
    afterIds: string[],
    userId: string | null,
    source: AuditSourceOptions | undefined,
    tenantId: string,
  ): Promise<void> {
    const hidden = await hiddenLineCount(mg, 'project', projectId);
    const lineId = singleChangedId(beforeIds, afterIds);
    await this.audit.log({
      table: nature === 'opex' ? 'portfolio_project_opex' : 'portfolio_project_capex',
      recordId: projectId,
      action: 'update',
      before: auditedLinkSet({ ids: beforeIds }, hidden),
      after: auditedLinkSet({ ids: afterIds }, hidden),
      userId,
      source: source?.source,
      sourceRef: source?.sourceRef,
      parent: lineId ? { table: 'spend_items', id: lineId } : null,
    }, { manager: mg });
    // The other end: each line the set gained or lost, but the one named as parent above.
    const beforeSet = new Set(beforeIds);
    const afterSet = new Set(afterIds);
    await markLinkedEnds({
      manager: mg, audit: this.audit, table: 'portfolio_project_opex', end: 'budget_line', from: projectId,
      tenantId,
      written: { added: afterIds.filter((id) => !beforeSet.has(id)), removed: beforeIds.filter((id) => !afterSet.has(id)) },
      userId, source, covered: lineId,
    });
  }

  /** The stored effort allocations of one type, and its mode, as the history reads them. */
  private async effortAllocationState(mg: EntityManager, projectId: string, effortType: 'it' | 'business') {
    const modeColumn = effortType === 'it' ? 'it_effort_allocation_mode' : 'business_effort_allocation_mode';
    const [modeRow] = await mg.query(
      `SELECT ${modeColumn} AS mode FROM portfolio_projects WHERE tenant_id = app_current_tenant() AND id = $1`,
      [projectId],
    );
    const rows: Array<{ user_id: string; allocation_pct: number }> = await mg.query(
      `SELECT user_id, allocation_pct FROM portfolio_project_effort_allocations
        WHERE tenant_id = app_current_tenant() AND project_id = $1 AND effort_type = $2 ORDER BY user_id`,
      [projectId, effortType],
    );
    return {
      effort_type: effortType,
      mode: modeRow?.mode ?? null,
      allocations: rows.map((row) => ({ user_id: String(row.user_id).toLowerCase(), allocation_pct: Number(row.allocation_pct) })),
    };
  }

  /** One audit row when the allocations or their mode changed, none otherwise. */
  private async auditEffortAllocations(
    mg: EntityManager,
    projectId: string,
    before: Awaited<ReturnType<PortfolioProjectsCrudService['effortAllocationState']>>,
    after: Awaited<ReturnType<PortfolioProjectsCrudService['effortAllocationState']>>,
    userId: string | null,
  ): Promise<void> {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    await this.audit.log({
      table: 'portfolio_project_effort_allocations',
      recordId: projectId,
      action: 'update',
      before,
      after,
      userId,
    }, { manager: mg });
  }

  // ==================== EFFORT ALLOCATIONS ====================

  /**
   * Get effort allocations for a project.
   * In auto mode: computes allocations based on business rules.
   * In manual mode: returns stored allocations with orphan detection.
   */
  async getEffortAllocations(
    projectId: string,
    effortType: 'it' | 'business',
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const project = await this.ensureProject(projectId, mg);

    const mode = effortType === 'it'
      ? project.it_effort_allocation_mode
      : project.business_effort_allocation_mode;

    const estimatedEffort = effortType === 'it'
      ? project.estimated_effort_it
      : project.estimated_effort_business;

    // Get eligible users: lead + team members (deduplicated)
    const leadId = effortType === 'it' ? project.it_lead_id : project.business_lead_id;
    const teamRole = effortType === 'it' ? 'it_team' : 'business_team';

    const teamMembers = await mg.query(
      `SELECT pt.user_id, u.email, u.first_name, u.last_name
       FROM portfolio_project_team pt
       JOIN users u ON u.id = pt.user_id
       WHERE pt.project_id = $1 AND pt.role = $2`,
      [projectId, teamRole]
    );

    // Build eligible users map (lead + team, deduplicated)
    const eligibleUsers = new Map<string, { id: string; email: string; first_name: string; last_name: string }>();
    let leadUser: { id: string; email: string; first_name: string; last_name: string } | null = null;

    // Add lead if it exists and is a valid user
    if (leadId) {
      const leadData = await mg.query(
        `SELECT id, email, first_name, last_name FROM users WHERE id = $1`,
        [leadId]
      );
      if (leadData.length > 0) {
        leadUser = {
          id: leadData[0].id,
          email: leadData[0].email,
          first_name: leadData[0].first_name,
          last_name: leadData[0].last_name,
        };
        eligibleUsers.set(leadId, leadUser);
      }
    }

    // Add team members
    const teamContributors: Array<{ id: string; email: string; first_name: string; last_name: string }> = [];
    for (const member of teamMembers) {
      if (!eligibleUsers.has(member.user_id)) {
        eligibleUsers.set(member.user_id, {
          id: member.user_id,
          email: member.email,
          first_name: member.first_name,
          last_name: member.last_name,
        });
      }
      teamContributors.push({
        id: member.user_id,
        email: member.email,
        first_name: member.first_name,
        last_name: member.last_name,
      });
    }

    if (mode === 'auto') {
      const autoAllocations = computeAutoAllocations(
        leadUser,
        teamContributors,
      );
      const allocations = autoAllocations.map((allocation) => {
        const user = eligibleUsers.get(allocation.user_id) ?? {
          id: allocation.user_id,
          email: '',
          first_name: '',
          last_name: '',
        };
        return {
          user_id: allocation.user_id,
          email: user.email,
          first_name: user.first_name,
          last_name: user.last_name,
          allocation_pct: allocation.allocation_pct,
          is_lead: allocation.user_id === leadId,
        };
      });
      return {
        mode: 'auto',
        allocations,
        total_pct: allocations.reduce((sum, a) => sum + a.allocation_pct, 0),
        estimated_effort: estimatedEffort ?? 0,
      };
    }

    // Manual mode - get stored allocations
    const storedAllocations = await mg.query(
      `SELECT ea.user_id, ea.allocation_pct, u.email, u.first_name, u.last_name
       FROM portfolio_project_effort_allocations ea
       JOIN users u ON u.id = ea.user_id
       WHERE ea.project_id = $1 AND ea.effort_type = $2`,
      [projectId, effortType]
    );

    // Mark orphaned users (in stored but no longer eligible)
    const allocations = storedAllocations.map((a: any) => ({
      user_id: a.user_id,
      email: a.email,
      first_name: a.first_name,
      last_name: a.last_name,
      allocation_pct: a.allocation_pct,
      is_lead: a.user_id === leadId,
      is_orphaned: !eligibleUsers.has(a.user_id),
    }));

    return {
      mode: 'manual',
      allocations,
      total_pct: allocations.reduce((sum: number, a: any) => sum + a.allocation_pct, 0),
      estimated_effort: estimatedEffort ?? 0,
    };
  }

  /**
   * Set manual effort allocations for a project.
   * Validates: sum = 100%, all integers, users are valid (lead OR team member).
   */
  async setEffortAllocations(
    projectId: string,
    effortType: 'it' | 'business',
    allocations: Array<{ user_id: string; allocation_pct: number }>,
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    const project = await this.ensureProject(projectId, mg);

    // Validate sum = 100%
    const total = allocations.reduce((sum, a) => sum + a.allocation_pct, 0);
    if (total !== 100) {
      throw new BadRequestException(`Allocations must sum to 100%, got ${total}%`);
    }

    // Validate all are integers between 0-100
    for (const alloc of allocations) {
      if (!Number.isInteger(alloc.allocation_pct) || alloc.allocation_pct < 0 || alloc.allocation_pct > 100) {
        throw new BadRequestException('All allocation percentages must be integers between 0 and 100');
      }
    }

    // Get eligible users
    const leadId = effortType === 'it' ? project.it_lead_id : project.business_lead_id;
    const teamRole = effortType === 'it' ? 'it_team' : 'business_team';

    const teamMembers = await mg.query(
      `SELECT user_id FROM portfolio_project_team WHERE project_id = $1 AND role = $2`,
      [projectId, teamRole]
    );

    const eligibleUserIds = new Set<string>();
    if (leadId) eligibleUserIds.add(leadId);
    for (const m of teamMembers) eligibleUserIds.add(m.user_id);

    // Validate all users are eligible
    for (const alloc of allocations) {
      if (!eligibleUserIds.has(alloc.user_id)) {
        throw new BadRequestException(`User ${alloc.user_id} is not eligible (must be lead or team member)`);
      }
    }

    const before = await this.effortAllocationState(mg, projectId, effortType);

    // Delete existing allocations
    await mg.query(
      `DELETE FROM portfolio_project_effort_allocations WHERE project_id = $1 AND effort_type = $2`,
      [projectId, effortType]
    );

    // Insert new allocations
    for (const alloc of allocations) {
      await mg.query(
        `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct)
         VALUES (app_current_tenant(), $1, $2, $3, $4)`,
        [projectId, alloc.user_id, effortType, alloc.allocation_pct]
      );
    }

    // Set mode to manual
    const modeColumn = effortType === 'it' ? 'it_effort_allocation_mode' : 'business_effort_allocation_mode';
    await mg.query(
      `UPDATE portfolio_projects SET ${modeColumn} = 'manual' WHERE id = $1`,
      [projectId]
    );

    const after = await this.effortAllocationState(mg, projectId, effortType);
    // The allocations are rows of their own: their audit row below dates the project (the mode dates it by its trigger).
    await this.auditEffortAllocations(mg, projectId, before, after, opts?.userId ?? null);

    return { ok: true };
  }

  /**
   * Reset effort allocations to auto mode.
   */
  async resetEffortAllocations(
    projectId: string,
    effortType: 'it' | 'business',
    opts?: ServiceOpts,
  ) {
    const mg = this.getManager(opts);
    await this.ensureProject(projectId, mg);
    const before = await this.effortAllocationState(mg, projectId, effortType);

    // Delete stored allocations
    await mg.query(
      `DELETE FROM portfolio_project_effort_allocations WHERE project_id = $1 AND effort_type = $2`,
      [projectId, effortType]
    );

    // Set mode back to auto
    const modeColumn = effortType === 'it' ? 'it_effort_allocation_mode' : 'business_effort_allocation_mode';
    await mg.query(
      `UPDATE portfolio_projects SET ${modeColumn} = 'auto' WHERE id = $1`,
      [projectId]
    );

    const after = await this.effortAllocationState(mg, projectId, effortType);
    await this.auditEffortAllocations(mg, projectId, before, after, opts?.userId ?? null);

    return { ok: true };
  }

  // ==================== HELPER METHODS ====================

  private async copyTeamFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
  ) {
    const requestTeam = await mg.query(
      `SELECT user_id, role FROM portfolio_request_team WHERE request_id = $1`,
      [requestId]
    );

    const projectTeamRepo = mg.getRepository(PortfolioProjectTeam);
    for (const member of requestTeam) {
      await projectTeamRepo.save(projectTeamRepo.create({
        tenant_id: tenantId,
        project_id: projectId,
        user_id: member.user_id,
        role: member.role,
      }));
    }
  }

  private async copyContactsFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
  ) {
    const contacts = await mg.query(
      `SELECT contact_id FROM portfolio_request_contacts WHERE request_id = $1`,
      [requestId]
    );

    const projectContactRepo = mg.getRepository(PortfolioProjectContact);
    for (const c of contacts) {
      await projectContactRepo.save(projectContactRepo.create({
        tenant_id: tenantId,
        project_id: projectId,
        contact_id: c.contact_id,
      }));
    }
  }

  private async copyCapexFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
    userId: string | null,
  ) {
    // The request's links to CAPEX lines only (one table with the OPEX ones since lot Z1).
    // With its share per year, which the costs read (a request's link covers no one).
    const capexItems = await mg.query(
      `SELECT ro.opex_id, ro.shares FROM portfolio_request_opex ro
        WHERE ro.tenant_id = $2 AND ro.request_id = $1${linkedLineOf('ro.tenant_id', 'ro.opex_id', 'capex')}`,
      [requestId, tenantId]
    );

    const projectOpexRepo = mg.getRepository(PortfolioProjectOpex);
    for (const item of capexItems) {
      await projectOpexRepo.save(projectOpexRepo.create({
        tenant_id: tenantId,
        project_id: projectId,
        opex_id: item.opex_id,
        shares: item.shares ?? {},
      }));
    }
    // The new project's lines, on its History and on each line's (`common/relations/linked-ends.ts`).
    const copied: string[] = Array.from(new Set<string>(capexItems.map((item: { opex_id: string }) => String(item.opex_id).toLowerCase()))).sort();
    if (copied.length > 0) await this.auditBudgetLines(mg, 'capex', projectId, [], copied, userId, undefined, tenantId);
  }

  private async copyOpexFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
    userId: string | null,
  ) {
    // The request's links to OPEX lines only (`spend/budget-nature.ts`).
    // With its share per year, which the costs read (a request's link covers no one).
    const opexItems = await mg.query(
      `SELECT ro.opex_id, ro.shares FROM portfolio_request_opex ro
        WHERE ro.tenant_id = $2 AND ro.request_id = $1${linkedLineOf('ro.tenant_id', 'ro.opex_id', 'opex')}`,
      [requestId, tenantId]
    );

    const projectOpexRepo = mg.getRepository(PortfolioProjectOpex);
    for (const item of opexItems) {
      await projectOpexRepo.save(projectOpexRepo.create({
        tenant_id: tenantId,
        project_id: projectId,
        opex_id: item.opex_id,
        shares: item.shares ?? {},
      }));
    }
    // The new project's lines, on its History and on each line's (`common/relations/linked-ends.ts`).
    const copied: string[] = Array.from(new Set<string>(opexItems.map((item: { opex_id: string }) => String(item.opex_id).toLowerCase()))).sort();
    if (copied.length > 0) await this.auditBudgetLines(mg, 'opex', projectId, [], copied, userId, undefined, tenantId);
  }

  /**
   * The costs of the request follow into the project (E3-8): the shares already came with the links
   * the person reads (`copyCapexFromRequest`, `copyOpexFromRequest`), and the costs entered by hand are
   * copied. A request covers no team member (its effort is valued at one rate). The project's History
   * tells each of them, under the labels of the costs (`portfolio-cost-writes.service.ts`).
   */
  private async copyCostsFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
    userId: string | null,
  ) {
    const links: Array<{ opex_id: string; shares: Record<string, unknown> }> = await mg.query(
      `SELECT opex_id::text AS opex_id, shares FROM portfolio_project_opex
        WHERE tenant_id = $1 AND project_id = $2 ORDER BY opex_id`,
      [tenantId, projectId],
    );
    for (const link of links) {
      if (Object.keys(link.shares ?? {}).length > 0) {
        await this.audit.log({
          table: 'portfolio_cost_shares', recordId: projectId, action: 'update',
          before: { opex_id: link.opex_id, shares: {} }, after: { opex_id: link.opex_id, shares: link.shares }, userId,
        }, { manager: mg });
      }
    }
    const items: Array<{ id: string; label: string; category_id: string | null; amounts: Record<string, number> }> = await mg.query(
      `WITH copied AS (
         INSERT INTO portfolio_cost_items (tenant_id, project_id, label, category_id, amounts, created_at)
         SELECT tenant_id, $2, label, category_id, amounts, created_at FROM portfolio_cost_items
          WHERE tenant_id = $1 AND request_id = $3
         RETURNING id::text AS id, label, category_id::text AS category_id, amounts, created_at
       ) SELECT id, label, category_id, amounts FROM copied ORDER BY created_at, lower(label), id`,
      [tenantId, projectId, requestId],
    );
    for (const item of items) {
      await this.audit.log({ table: 'portfolio_cost_items', recordId: projectId, action: 'create', before: null, after: item, userId }, { manager: mg });
    }
  }

  private async copyDependenciesFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
  ) {
    const deps = await mg.query(
      `SELECT depends_on_request_id, depends_on_project_id, dependency_type, notes
       FROM portfolio_request_dependencies WHERE request_id = $1`,
      [requestId]
    );

    const projectDepRepo = mg.getRepository(PortfolioProjectDependency);

    for (const dep of deps) {
      let targetProjectId: string | null = null;

      if (dep.depends_on_project_id) {
        targetProjectId = dep.depends_on_project_id;
      } else if (dep.depends_on_request_id) {
        const converted = await mg.query(
          `SELECT project_id FROM portfolio_request_projects WHERE request_id = $1 LIMIT 1`,
          [dep.depends_on_request_id]
        );
        if (converted.length > 0) {
          targetProjectId = converted[0].project_id;
        }
      }

      if (targetProjectId) {
        const existing = await projectDepRepo.findOne({
          where: { project_id: projectId, depends_on_project_id: targetProjectId },
        });

        if (!existing) {
          await projectDepRepo.save(projectDepRepo.create({
            tenant_id: tenantId,
            project_id: projectId,
            depends_on_project_id: targetProjectId,
            dependency_type: dep.dependency_type || 'blocks',
            notes: dep.notes || null,
          }));
        }
      }
    }
  }

  /**
   * The request's business processes, copied in one insert. The two links live apart from here on:
   * nothing resynchronises them. No entry of its own on the project's History, as for its team and
   * its contacts: the project's creation entry is enough.
   */
  private async copyBusinessProcessesFromRequest(
    requestId: string,
    projectId: string,
    tenantId: string,
    mg: EntityManager,
  ) {
    await mg.query(
      `INSERT INTO portfolio_project_business_processes (tenant_id, project_id, business_process_id)
       SELECT $1, $2, business_process_id FROM portfolio_request_business_processes
       WHERE tenant_id = $1 AND request_id = $3
       ON CONFLICT DO NOTHING`,
      [tenantId, projectId, requestId],
    );
  }

  async shareProject(
    projectId: string,
    dto: ShareItemDto,
    tenantId: string,
    userId: string,
    opts?: ServiceOpts,
  ) {
    const { userIds, rawEmails } = shareRecipientsOf(dto);

    const mg = this.getManager(opts);

    const project = await mg.findOne(PortfolioProject, {
      where: { id: projectId },
      select: ['id', 'name', 'item_number'],
    });
    if (!project) throw new NotFoundException('Project not found');

    const senderRows = await mg.query(
      'SELECT first_name, last_name, email FROM users WHERE id = $1',
      [userId],
    );
    const senderName = displayName(senderRows[0], 'Someone');

    const recipientRows = userIds.length > 0
      ? await mg.query(
          `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.locale
           FROM users u
           JOIN roles ro ON ro.id = u.role_id
           WHERE u.id = ANY($1) AND u.status = 'enabled'
             AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [userIds],
        )
      : [];

    if (recipientRows.length > 0 || rawEmails.length > 0) {
      this.notifications.notifyShare({
        itemType: 'project',
        itemId: projectId,
        itemName: project.name,
        senderName,
        senderEmail: senderRows[0]?.email ?? null,
        message: dto.message,
        recipients: recipientRows,
        rawEmails,
        tenantId,
        itemRef: `PRJ-${project.item_number}`,
      });
    }

    // The record and the number of people the mail went to: the route's audit row (share-events.interceptor.ts).
    return { success: true, record_id: projectId, mailed_to: recipientRows.length + rawEmails.length };
  }
}
