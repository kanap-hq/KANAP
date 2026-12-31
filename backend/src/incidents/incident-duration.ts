import type { CsvLanguage } from '../common/csv-sheet';

/** The label and the units of the screen (`workspace.incident` in `it.json`; a spec compares them). */
export const INCIDENT_DURATION_WORDS: Record<CsvLanguage, { label: string; days: string; hours: string; minutes: string }> = {
  en: { label: 'Duration', days: '{{count}}d', hours: '{{count}}h', minutes: '{{count}}m' },
  fr: { label: 'Durée', days: '{{count}} j', hours: '{{count}} h', minutes: '{{count}} min' },
  de: { label: 'Dauer', days: '{{count}} T', hours: '{{count}} Std.', minutes: '{{count}} Min.' },
  es: { label: 'Duración', days: '{{count}} d', hours: '{{count}} h', minutes: '{{count}} min' },
};

/**
 * The time from the detection to the resolution, as the incident's page shows it: the rule of
 * `formatIncidentDuration` (`frontend/src/pages/it/workspace/incidentWorkspace.ts`). Each date is cut
 * to its minute first. Empty without a resolution, or when it comes before the detection.
 */
export function incidentDurationText(
  detectedAt: Date | string | null | undefined,
  resolvedAt: Date | string | null | undefined,
  language: CsvLanguage,
): string {
  if (!detectedAt || !resolvedAt) return '';
  const minute = (value: Date | string) => Math.floor(new Date(value).getTime() / 60000);
  const total = minute(resolvedAt) - minute(detectedAt);
  if (!Number.isFinite(total) || total < 0) return '';
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  const words = INCIDENT_DURATION_WORDS[language];
  const part = (unit: 'days' | 'hours' | 'minutes', count: number) => words[unit].replace('{{count}}', String(count));
  if (days > 0) return `${part('days', days)} ${part('hours', hours)}`;
  if (hours > 0) return `${part('hours', hours)} ${part('minutes', minutes)}`;
  return part('minutes', minutes);
}
