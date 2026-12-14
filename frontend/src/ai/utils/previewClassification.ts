import { AiMutationPreview } from '../aiTypes';
import { escapeRegExp } from '../../lib/escapeRegExp';

/**
 * The title of a preview's target without its reference: the server names a record by its label,
 * which often starts with the reference ("APP-36 - CheeseTrack"), while the card and the tabs show
 * the reference beside the title. A title that is only the reference gives null.
 */
export function getPreviewTitle(preview: AiMutationPreview): string | null {
  const ref = preview.target?.ref?.trim();
  const title = preview.target?.title?.trim() || null;
  if (!ref || !title) return title;
  if (title === ref) return null;
  // A server label that already repeats the reference ("CON-1 - CON-1 - DB link") loses every
  // leading occurrence: the header shows the reference once, beside the rest of the name.
  const pattern = new RegExp(`^${escapeRegExp(ref)}(?:\\s*[-–—·:|]\\s*|\\s+)`);
  let stripped = title;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = stripped.replace(pattern, '').trim();
    if (next === stripped) break;
    stripped = next;
  }
  return stripped && stripped !== title ? stripped : title;
}

export function getRoadmapPreviewUrl(preview: AiMutationPreview): string | null {
  const url = preview.target?.page_url;
  return preview.tool_name === 'validate_roadmap' && preview.status === 'pending'
    && url?.startsWith('/portfolio/planning?view=board#simulation=') ? url : null;
}

export function getPreviewLabel(preview: AiMutationPreview): string {
  const ref = preview.target?.ref?.trim();
  const title = getPreviewTitle(preview);
  if (ref && title) return `${ref} · ${title}`;
  return ref || title || preview.tool_name;
}
