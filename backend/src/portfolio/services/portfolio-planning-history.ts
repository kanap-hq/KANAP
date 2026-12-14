import { BadRequestException, NotFoundException } from '@nestjs/common';
import { hasLevel } from '../../common/relations/relations-access';
import { assertCanReadRoadmap, readableRoadmapProjects, type RoadmapReader } from './portfolio-planning-reading';

interface VersionRow {
  id: string;
  number: number;
  created_at: Date;
  first_name: string | null;
  last_name: string | null;
  max_parallel: number;
  allow_pause: boolean;
  count_business_effort: boolean;
}

interface SnapshotRow {
  id: string;
  item_number: number;
  name: string;
  start: string | null;
  end: string | null;
  current_end: string | null;
}

/** The saved order and dates. Project names, rights and the comparison date are current. */
export async function readRoadmapHistory(reader: RoadmapReader, number?: number) {
  assertCanReadRoadmap(reader.access);
  if (number !== undefined && (!Number.isSafeInteger(number) || number < 0)) {
    throw new BadRequestException('Invalid roadmap version.');
  }
  const { manager, tenantId } = reader;
  const readsPersons = hasLevel(reader.access, 'portfolio_reports', 'reader');
  const headers: VersionRow[] = await manager.query(
    `SELECT v.id, v.number, v.created_at, v.max_parallel, v.allow_pause, v.count_business_effort,
            u.first_name, u.last_name
     FROM portfolio_roadmap_versions v
     LEFT JOIN users u ON u.tenant_id = v.tenant_id AND u.id = v.created_by
     WHERE v.tenant_id = $1 ORDER BY v.number DESC`,
    [tenantId],
  );
  const selected = number === undefined ? headers[0] : headers.find((v) => v.number === number);
  if (!selected && number !== undefined) throw new NotFoundException('Roadmap version not found.');
  const versions = headers.map((v) => ({
    number: v.number,
    savedAt: new Date(v.created_at).toISOString(),
    author: readsPersons && v.number > 0 ? [v.first_name, v.last_name].filter(Boolean).join(' ') || null : null,
  }));
  if (!selected) return { versions, snapshot: null };

  const rows: SnapshotRow[] = await manager.query(
    `SELECT p.id, p.item_number, p.name,
            to_char(vp.planned_start, 'YYYY-MM-DD') AS start,
            to_char(vp.planned_end, 'YYYY-MM-DD') AS end,
            to_char(p.planned_end, 'YYYY-MM-DD') AS current_end
     FROM portfolio_roadmap_version_projects vp
     JOIN portfolio_projects p ON p.tenant_id = vp.tenant_id AND p.id = vp.project_id
     WHERE vp.tenant_id = $1 AND vp.version_id = $2
     ORDER BY vp.rank, vp.project_id`,
    [tenantId, selected.id],
  );
  const scope = await readableRoadmapProjects(reader, rows.map((row) => row.id));
  const projects = rows.filter((row) => scope.ids.has(row.id)).map((row) => ({
    id: row.id, ref: 'PRJ-' + row.item_number, name: row.name,
    start: row.start, end: row.end, currentEnd: row.current_end,
  }));
  return {
    versions,
    snapshot: {
      number: selected.number,
      settings: {
        maxParallel: selected.max_parallel,
        allowPause: selected.allow_pause,
        countBusinessEffort: selected.count_business_effort,
      },
      projects,
    },
  };
}
