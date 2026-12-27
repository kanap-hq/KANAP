import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import * as path from 'node:path';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { fixMulterFilename, uploadedBytes } from '../common/upload';
import { boundedText, INVENTORY_LIMITS } from '../inventory/inventory.types';
import { TechnologyCpeEvents } from '../technologies/technology-cpe-events';
import { UUID_RE } from '../technologies/technology-rows';
import { ContainerListError, readContainerList, type ContainerList, type ContainerListRefusal } from './linux-packages/container-list';
import type { PackageCheck } from './linux-packages/linux-packages.service';
import type { VulnOpts } from './vulnerabilities.service';

/** A container of an application, as its record shows it. */
export type ApplicationContainer = {
  id: string;
  /** The image, without its tag. */
  name: string;
  version: string | null;
  file_name: string;
  /** `Alpine Linux 3.20`; null when the file does not say. */
  system: string | null;
  /** The packages of its system. */
  packages: number;
  /** The components not examined, by kind (`npm`, `pypi`, `maven`, `other`), the most frequent first. */
  others: Array<{ kind: string; count: number }>;
  /** What the judgement says of its packages; null while they wait for it. */
  check: PackageCheck | null;
  generated_at: string | null;
  imported_at: string;
  imported_by: string | null;
};

const CONTAINERS_MAX = 200;
const MESSAGES: Record<ContainerListRefusal, string> = {
  not_json: 'This file is not JSON. Choose a CycloneDX file in JSON format.',
  not_cyclonedx: 'This file is not a CycloneDX list of components.',
  spdx: 'This file is in SPDX format. Export the list in CycloneDX JSON format.',
  too_large: 'This file is too large. The limit is 20 MB.',
  too_deep: 'The components of this file are nested too deeply.',
  too_many: 'This file has more than 50,000 components.',
  no_component: 'This file has no package.',
};

/**
 * What to do with a file whose image the application already holds, under this tag or another: take the place of the
 * container it holds, or stand beside it. Without an answer nothing is saved, and the refusal says which one would go
 * (`SameImage`). `replaces`: its id, so that no other goes if the application changed since.
 */
export type SameImageChoice = { same_image?: unknown; replaces?: unknown };
/**
 * The container a file would replace, and whether that file is older. Its date is that of its list, else the day it was
 * put there. `other_tag`: their tags have nothing in common (15 and 16), so the two may well run side by side.
 */
export type SameImage = { id: string; name: string; date: string; file_name: string; file_date: string | null; older: boolean; other_tag: boolean };

/** How much two tags begin the same: 15 and 15.10 or 15.9 and 15.10 by one word, 1.27-alpine and 1.27-bookworm by two, 15 and 16 by none. */
const sameStart = (left: string | null, right: string | null): number => {
  const [a, b] = [left, right].map((tag) => (tag ?? '').toLowerCase().replace(/^v(?=\d)/, '').split(/[.\-_+]/).filter(Boolean));
  const differs = a.findIndex((word, at) => word !== b[at]);
  return differs < 0 ? a.length : differs;
};

const imageName = (name: string, version: string | null) => (version ? `${name}:${version}` : name);

/** What the history of the application keeps of a container, under the names its fields have there: the packages are in the file, by hundreds. */
type Kept = { application_id: string; name: string; version: string | null; original_filename: string; operating_system: string | null; packages: number; others: Record<string, number>; generated_at: string | null };

/**
 * The containers of an application, from the lists of components (SBOM, CycloneDX in JSON) a person puts
 * on it. The file is read once and not kept: its packages are, and compared each day with what their
 * distribution publishes (`LinuxPackagesService`), without the person doing anything more. For a file of an image the
 * application already holds, the person says whether it replaces the first or both stay.
 */
@Injectable()
export class ApplicationContainersService {
  constructor(private readonly audit: AuditService, private readonly cpeEvents: TechnologyCpeEvents) {}

  async list(mg: EntityManager, tenantId: string, applicationId: string): Promise<ApplicationContainer[]> {
    const rows: Array<Omit<ApplicationContainer, 'others'> & { others: Record<string, number> }> = await mg.query(
      `SELECT s.id, s.name, s.version, s.file_name, s.system, jsonb_array_length(s.packages) AS packages, s.others, s.package_check AS check, s.generated_at, s.imported_at,
              NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS imported_by
         FROM application_sboms s LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.imported_by
        WHERE s.tenant_id = $1 AND s.application_id = $2 ORDER BY lower(s.name), s.version, s.imported_at, s.id`,
      [tenantId, applicationId],
    );
    return rows.map((row) => ({ ...row, others: Object.entries(row.others).map(([kind, count]) => ({ kind, count })).sort((a, b) => Number(a.kind === 'other') - Number(b.kind === 'other') || b.count - a.count || (a.kind < b.kind ? -1 : 1)) }));
  }

  /** Reads a file and puts its container on the application, in the place of the one of the same image or beside it, as `choice` says. */
  async put(applicationId: string, file: Express.Multer.File | undefined, { manager: mg, tenantId, userId }: VulnOpts, choice: SameImageChoice = {}): Promise<{ id: string; replaced: boolean }> {
    if (choice.same_image && choice.same_image !== 'replace' && choice.same_image !== 'keep') {
      throw new BadRequestException({ message: '`same_image` is "replace" or "keep".', code: 'CONTAINER_LIST_CHOICE' });
    }
    const bytes = uploadedBytes(file);
    const fileName = boundedText(fixMulterFilename(file!.originalname), INVENTORY_LIMITS.name) ?? 'bom.json';
    const list = await readContainerList(bytes).catch((error): never => {
      if (error instanceof ContainerListError) throw new BadRequestException({ message: MESSAGES[error.refusal], code: `CONTAINER_LIST_${error.refusal.toUpperCase()}` });
      throw error;
    });
    // `web.cdx.json`: without a name inside, the file's own says which container it is.
    const name = list.name ?? (path.basename(fileName).replace(/(?:[._-](?:cdx|bom|sbom|cyclonedx))*\.json$/i, '') || fileName);
    await mg.query(`SELECT pg_advisory_xact_lock(hashtext('application-containers'), hashtext($1))`, [applicationId]);
    const held: Array<{ id: string; same: boolean; version: string | null; generated_at: Date | null; imported_at: Date }> = await mg.query(
      `SELECT id, name = $3 AS same, version, generated_at, imported_at FROM application_sboms WHERE tenant_id = $1 AND application_id = $2
        ORDER BY (version IS NOT DISTINCT FROM $4) DESC, COALESCE(generated_at, imported_at) DESC, id`,
      [tenantId, applicationId, name, list.version],
    );
    // The same tag, else the one whose tag begins the most like it, else the latest list.
    const image = held.filter((row) => row.same);
    const alike = Math.max(0, ...image.map((row) => sameStart(row.version, list.version)));
    const same = image.find((row) => row.version === list.version) ?? image.find((row) => sameStart(row.version, list.version) === alike);
    const otherTag = !!same && same.version !== list.version && alike === 0;
    // The one that goes is the one the person was shown; with another tag, it has to be named.
    if (same && (!choice.same_image || (choice.same_image === 'replace' && (choice.replaces || otherTag) && choice.replaces !== same.id))) {
      const params: SameImage = {
        id: same.id, name: imageName(name, same.version), date: (same.generated_at ?? same.imported_at).toISOString(), file_name: imageName(name, list.version), file_date: list.generated_at,
        older: !!list.generated_at && !!same.generated_at && Date.parse(list.generated_at) < same.generated_at.getTime(),
        other_tag: otherTag,
      };
      throw new ConflictException({ message: `This application already holds ${params.name}: send \`same_image\` with "replace" or "keep".`, code: 'CONTAINER_LIST_SAME_IMAGE', params });
    }
    const previous = choice.same_image === 'keep' ? undefined : same;
    if (!previous && held.length >= CONTAINERS_MAX) {
      throw new BadRequestException({ message: `An application holds ${CONTAINERS_MAX} containers at most.`, code: 'CONTAINER_LIST_TOO_MANY_CONTAINERS', params: { max: CONTAINERS_MAX } });
    }
    const before = previous ? await this.take(mg, tenantId, previous.id) : null;
    const kept: Kept = { application_id: applicationId, name, version: list.version, original_filename: fileName, operating_system: list.system, packages: list.packages.length, others: list.others, generated_at: list.generated_at };
    const id = await this.insert(mg, tenantId, userId ?? null, kept, list);
    await this.audit.log({ table: 'application_sboms', recordId: id, action: before ? 'update' : 'create', before, after: kept, userId: userId ?? null }, { manager: mg });
    await this.cpeEvents.emitPackages({ manager: mg, tenantId });
    return { id, replaced: before !== null };
  }

  async remove(applicationId: string, containerId: string, { manager: mg, tenantId, userId }: VulnOpts): Promise<{ ok: true }> {
    const [found]: Array<{ id: string }> = UUID_RE.test(containerId)
      ? await mg.query(`SELECT id FROM application_sboms WHERE tenant_id = $1 AND application_id = $2 AND id = $3`, [tenantId, applicationId, containerId])
      : [];
    if (!found) throw new NotFoundException('Container not found');
    const before = await this.take(mg, tenantId, found.id);
    await this.audit.log({ table: 'application_sboms', recordId: found.id, action: 'delete', before, after: null, userId: userId ?? null }, { manager: mg });
    await this.cpeEvents.emitPackages({ manager: mg, tenantId });
    return { ok: true };
  }

  /** Removes a container. What its packages had to update goes with it at once: the readers look for the container of each line. */
  private async take(mg: EntityManager, tenantId: string, id: string): Promise<Kept> {
    const [kept]: Kept[] = await mg.query(
      `WITH gone AS (DELETE FROM application_sboms WHERE tenant_id = $1 AND id = $2 RETURNING *)
       SELECT application_id, name, version, file_name AS original_filename, system AS operating_system, jsonb_array_length(packages) AS packages, others, generated_at FROM gone`,
      [tenantId, id],
    );
    return kept;
  }

  private async insert(mg: EntityManager, tenantId: string, userId: string | null, kept: Kept, list: ContainerList): Promise<string> {
    const [row]: Array<{ id: string }> = await mg.query(
      `INSERT INTO application_sboms (tenant_id, application_id, name, version, file_name, system, packages, others, generated_at, imported_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10) RETURNING id`,
      [tenantId, kept.application_id, kept.name, kept.version, kept.original_filename, kept.operating_system, JSON.stringify(list.packages), JSON.stringify(list.others), list.generated_at, userId],
    );
    return row.id;
  }
}
