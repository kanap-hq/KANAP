import { readRoadmapHistory } from '../portfolio/services/portfolio-planning-history';
import type { RoadmapReader } from '../portfolio/services/portfolio-planning-reading';

/** Project the same rights-filtered history as the screen, without internal ids. */
export async function roadmapHistoryAnswer(reader: RoadmapReader, history: string, offset: number, origin: string | null) {
  const list = history === 'versions';
  const slipped = history === 'slipped';
  const { versions, snapshot } = await readRoadmapHistory(reader, list || slipped ? undefined : Number(history));
  const page_url = (origin ?? '') + '/portfolio/planning?view=board';
  const page = (items: unknown[]) => {
    const next = offset + 25;
    return {
      page_url, items: items.slice(offset, next), total: items.length,
      complete: next >= items.length, truncated: next < items.length, next_offset: next < items.length ? next : null,
    };
  };
  if (!snapshot) return { ...page([]), summary: 'No roadmap has been validated.' };
  if (list) return { ...page(versions), summary: 'Latest first. Version zero is the state before first validation.' };
  const rows = snapshot.projects.map((p, index) => ({
    rank: index + 1, project: p.ref, name: p.name, start: p.start, end: p.end, current_end: p.currentEnd,
  }));
  return {
    ...page(slipped ? rows.filter((p) => p.end && p.current_end && p.current_end > p.end) : rows),
    version: snapshot.number, settings: snapshot.settings,
    summary: slipped
      ? 'Visible projects with a planned finish later today than saved in the version in force. Both dates must be known.'
      : 'Visible projects in saved order. Start and end are saved dates. Current end is the planned finish today.',
  };
}
