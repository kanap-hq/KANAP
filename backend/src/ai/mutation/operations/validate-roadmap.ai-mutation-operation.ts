import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../../audit/audit.service';
import { codedForbidden } from '../../../auth/module-right-required';
import { timeZoneOf } from '../../../common/csv-sheet';
import type { PlanningRoadmapResponse } from '../../../portfolio/dto/planning-roadmap.dto';
import { assertCanValidateRoadmap, proposeRoadmap, validateRoadmap } from '../../../portfolio/services/portfolio-planning-versions';
import { PortfolioProjectsCrudService } from '../../../portfolio/services/portfolio-projects-crud.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiPolicyService } from '../../ai-policy.service';
import { AiWriteLanguage, PREVIEW_ROADMAP_CHANGED_MESSAGE } from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import { AiMutationOperation, AiMutationPreviewPresentation, AiPreparedMutationPreview } from '../ai-mutation-operation.types';

const input = z.object({
  source: z.enum(['simulation', 'new_proposal']),
}).strict();

const words = {
  en: ['Roadmap', 'Version', 'Scheduled projects', 'Projects without dates', 'Concurrent projects per person', 'Allow pauses', 'Include business effort', 'Yes', 'No', 'Approval saves the order and settings and updates planned dates. Deadlines stay unchanged.'],
  fr: ['Feuille de route', 'Version', 'Projets planifiés', 'Projets sans dates', 'Projets simultanés par personne', 'Autoriser les pauses', 'Compter la charge métier', 'Oui', 'Non', 'L’approbation enregistre le classement et les paramètres et met à jour les dates prévues. Les échéances restent inchangées.'],
  de: ['Roadmap', 'Version', 'Geplante Projekte', 'Projekte ohne Termine', 'Gleichzeitige Projekte pro Person', 'Pausen erlauben', 'Fachaufwand einbeziehen', 'Ja', 'Nein', 'Die Freigabe speichert Reihenfolge und Einstellungen und aktualisiert die geplanten Termine. Fristen bleiben unverändert.'],
  es: ['Hoja de ruta', 'Versión', 'Proyectos planificados', 'Proyectos sin fechas', 'Proyectos simultáneos por persona', 'Permitir pausas', 'Contar la carga de negocio', 'Sí', 'No', 'La aprobación guarda el orden y la configuración y actualiza las fechas previstas. Los plazos no cambian.'],
};

const rankLabels = { en: 'Project ranks', fr: 'Rangs des projets', de: 'Projektränge', es: 'Posiciones de los proyectos' };

const outcomes = {
  rejected: {
    en: 'Proposal rejected. No roadmap version was saved and no project dates changed.',
    fr: 'Proposition rejetée. Aucune version de la feuille de route n’a été enregistrée. Les dates des projets restent inchangées.',
    de: 'Vorschlag abgelehnt. Keine Roadmap-Version wurde gespeichert. Die Projekttermine bleiben unverändert.',
    es: 'Propuesta rechazada. No se ha guardado ninguna versión de la hoja de ruta. Las fechas de los proyectos no han cambiado.',
  },
  executed: {
    en: 'Roadmap saved. Planned project dates have been updated. Deadlines are unchanged.',
    fr: 'Feuille de route enregistrée. Les dates prévues des projets ont été mises à jour. Les échéances restent inchangées.',
    de: 'Roadmap gespeichert. Die geplanten Projekttermine wurden aktualisiert. Die Fristen bleiben unverändert.',
    es: 'Hoja de ruta guardada. Se han actualizado las fechas previstas de los proyectos. Los plazos no han cambiado.',
  },
  expired: {
    en: 'Proposal expired. No changes were made.',
    fr: 'Proposition expirée. Aucune modification n’a été appliquée.',
    de: 'Vorschlag abgelaufen. Es wurden keine Änderungen vorgenommen.',
    es: 'La propuesta ha caducado. No se ha aplicado ningún cambio.',
  },
  failed: {
    en: 'The roadmap could not be saved.',
    fr: 'La feuille de route n’a pas pu être enregistrée.',
    de: 'Die Roadmap konnte nicht gespeichert werden.',
    es: 'No se ha podido guardar la hoja de ruta.',
  },
  approved: {
    en: 'Proposal approved. The roadmap is being saved.',
    fr: 'Proposition approuvée. Enregistrement de la feuille de route en cours.',
    de: 'Vorschlag genehmigt. Die Roadmap wird gespeichert.',
    es: 'Propuesta aprobada. Se está guardando la hoja de ruta.',
  },
};

function checkProposal(p: PlanningRoadmapResponse) {
  if (p.resumed?.trialDeadline || p.resumed?.request || p.simulatedRequest || p.resumed?.excludedProjectIds?.length) {
    throw new BadRequestException('Remove simulated requests and trial deadlines and restore all projects before validation.');
  }
  if (!p.projects.length || p.projects.some((project) => !project.id)) {
    throw new BadRequestException('A complete roadmap with readable projects is required.');
  }
}

@Injectable()
export class ValidateRoadmapAiMutationOperation implements AiMutationOperation<z.infer<typeof input>> {
  readonly toolName = 'validate_roadmap' as const;
  readonly description = 'Prepare approval of a complete portfolio roadmap. Changes planned dates only on approval. Never changes deadlines.';
  readonly inputSchema = input;
  readonly inputSummary = { source: 'simulation for a pasted link, one simulation just calculated, or the preceding reply. new_proposal only when explicitly asked for a fresh proposal using the current settings.' };
  readonly businessResource = 'portfolio_planning';
  readonly writePreview = {
    entity_type: 'roadmap',
    fields: ['version', 'ranks', 'scheduled', 'undated', 'parallel', 'pauses', 'business'],
    reversible: false,
    prompt_hint: 'Use validate_roadmap only for an explicit request to validate the portfolio roadmap. If asked to simulate and validate together, first call get_roadmap with simulation, then validate_roadmap with source simulation in the same turn. The server attaches the unique simulation. A pasted link takes precedence, otherwise use the preceding reply only when no new simulation was attempted. Ask for a single link only if missing or ambiguous. Never substitute a new calculation. Use new_proposal only for an explicitly requested fresh proposal with current settings. The chat and approval panel already link to the complete proposal. Do not generate a link. A deadline change needs its own approval.',
  };

  constructor(
    private readonly policy: AiPolicyService,
    private readonly projects: PortfolioProjectsCrudService,
    private readonly audit: AuditService,
  ) {}

  private async writer(context: AiExecutionContextWithManager, zone?: string) {
    if (context.surface !== 'chat') throw codedForbidden('AI_MCP_WRITE_UNAVAILABLE', 'MCP write access is not available.');
    const { tenantId, userId, manager } = context;
    const access = await this.policy.effectiveAccess(context, manager);
    const tz = await timeZoneOf(manager, tenantId, userId, zone ?? context.timeZone);
    const writer = { tenantId, userId, manager, access, tz };
    assertCanValidateRoadmap(writer);
    return writer;
  }

  async prepareCreatePreview(context: AiExecutionContextWithManager, { source }: z.infer<typeof input>): Promise<AiPreparedMutationPreview> {
    const writer = await this.writer(context);
    const links = context.roadmapLinks ?? [];
    if ((source === 'simulation' && links.length !== 1) || (source === 'new_proposal' && links.length)) {
      throw new BadRequestException('Ask for a single personal simulation link from the roadmap.');
    }
    const p = source === 'simulation' ? await proposeRoadmap(writer, { resume: links[0] }) : await proposeRoadmap(writer, {}, true);
    checkProposal(p);
    const resume = p.resumeToken ?? links[0];
    if (!resume) throw new BadRequestException('The complete proposal could not be linked.');
    const ranks = p.projects.filter(row => row.ref && context.roadmapRankRefs?.includes(row.ref))
      .map(row => `${row.rank}. ${row.ref}`).join(' · ');
    const undated = p.projects.filter((r) => r.noDates).length;
    return {
      targetEntityType: 'roadmap', targetEntityId: null,
      mutationInput: { resume, tz: writer.tz },
      currentValues: { ...(ranks && { ranks }), version: p.version?.number ?? null, scheduled: p.projects.length - undated, undated, ...p.settings },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const [title, version, scheduled, undated, parallel, pauses, business, yes, no, summary] = words[language];
    const c = preview.current_values!;
    const { status } = preview;
    const value = (label: string, to: unknown) => ({ label, from: null, to: String(to) });
    return {
      target: {
        entity_type: 'roadmap', entity_id: null, ref: null, title,
        ...(status === 'pending' ? { page_url: '/portfolio/planning?view=board#simulation=' + preview.mutation_input!.resume } : {}),
      },
      summary: status === 'pending' ? summary : outcomes[status][language],
      changes: {
        version: { label: version, from: c.version == null ? null : String(c.version), to: String(Number(c.version ?? 0) + 1) },
        ...(c.ranks ? { ranks: value(rankLabels[language], c.ranks) } : {}),
        scheduled: value(scheduled, c.scheduled), undated: value(undated, c.undated),
        parallel: value(parallel, c.maxParallel), pauses: value(pauses, c.allowPause ? yes : no),
        business: value(business, c.countBusinessEffort ? yes : no),
      },
    };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const { resume, tz } = preview.mutation_input!;
    const writer = await this.writer(context, String(tz));
    try {
      const p = await proposeRoadmap(writer, { resume });
      checkProposal(p);
      await validateRoadmap(writer, {
        ...p.resumed, weekZero: p.weekZero, basedOnVersion: p.version?.number ?? null,
        proposal: p.projects.map(({ id, start, end }) => ({ projectId: id, start, end })),
      }, { projects: this.projects, audit: this.audit, approval: buildAiMutationAudit(preview) });
    } catch (error) {
      if (error instanceof ConflictException) {
        const response = error.getResponse();
        if (typeof response === 'object' && 'code' in response
          && ['roadmap_simulation_unavailable', 'roadmap_version_moved', 'roadmap_changed'].includes(String(response.code))) {
          throw new ConflictException(PREVIEW_ROADMAP_CHANGED_MESSAGE);
        }
      }
      throw error;
    }
  }
}
