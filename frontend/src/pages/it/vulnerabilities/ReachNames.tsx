import { useMemo } from 'react';
import { Box } from '@mui/material';
import PublicOutlined from '@mui/icons-material/PublicOutlined';
import { useTranslation } from 'react-i18next';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { useLocalizedItOpsSettings } from '../../../hooks/useLocalizedItOpsSettings';
import { useLocale } from '../../../i18n/useLocale';

/** An application of a line. `critical`: at the highest level of the workspace's business criticality. */
export type NamedApplication = { name: string; critical: boolean; external_facing: boolean };

/** The marks an application is filtered by, as `GET /vulnerabilities` names them. */
export const APPLICATION_MARKS = ['critical', 'external_facing'] as const;
export type ApplicationMark = (typeof APPLICATION_MARKS)[number];

/** The label of that level, in the workspace's words. */
export function useTopCriticality(options: { enabled?: boolean } = {}): string {
  const { t } = useTranslation('it');
  const { data } = useLocalizedItOpsSettings(options);
  return useMemo(() => {
    const levels = (data?.businessCriticalityLevels ?? []).filter((level) => !level.deprecated);
    const top = levels.reduce<(typeof levels)[number] | null>((best, level) => (!best || (level.rank ?? 0) > (best.rank ?? 0) ? level : best), null);
    return top?.label ?? t('pages.vulnerabilities.severities.critical');
  }, [data?.businessCriticalityLevels, t]);
}

/** What makes an application come first: the highest criticality, in orange, and a globe when it is open to the Internet. */
export function ApplicationMarks({ application }: { application: Pick<NamedApplication, 'critical' | 'external_facing'> }) {
  const { t } = useTranslation('it');
  const level = useTopCriticality();
  const internet = t('pages.vulnerabilities.internetFacing');
  return (
    <>
      {application.critical && <Box component="span" data-critical="" sx={{ ml: '6px', fontSize: 12, color: 'kanap.orangeText' }}>{level}</Box>}
      {application.external_facing && (
        <TextTooltip asChild title={internet}>
          <Box component="span" role="img" aria-label={internet} sx={{ display: 'inline-flex', ml: '6px', verticalAlign: 'middle', color: 'kanap.text.tertiary', lineHeight: 0 }}>
            <PublicOutlined aria-hidden sx={{ fontSize: 14 }} />
          </Box>
        </TextTooltip>
      )}
    </>
  );
}

const Dash = () => <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>–</Box>;
const nameSx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } as const;
/** The name gives way, never the marks nor the count. */
const cellSx = { display: 'flex', alignItems: 'center', minWidth: 0, maxWidth: '100%', whiteSpace: 'nowrap' } as const;

/** "SRV-1 + 3": the first name, how many follow, and the names on hover. */
function Names({ names, total, first, more = [] }: { names: string[]; total: number; first?: React.ReactNode; more?: Array<string | false | null> }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  if (total === 0) return <Dash />;
  const unnamed = total - names.length;
  const tip = [
    ...(names.length > 0 ? names : []),
    names.length > 0 && unnamed > 0 && more.length === 0 && t('pages.vulnerabilities.packages.check.moreNames', { count: unnamed }),
    ...more,
  ].filter(Boolean).join('\n');
  const others = total - (names.length > 0 ? 1 : 0);
  return (
    <TextTooltip asChild title={tip}>
      <Box component="span" sx={cellSx}>
        {names.length > 0 && <Box component="span" sx={nameSx}>{names[0]}</Box>}
        {first}
        {others > 0 && <Box component="span" sx={{ flexShrink: 0, ml: names.length > 0 ? '6px' : 0, color: 'kanap.text.tertiary' }}>{`+ ${others.toLocaleString(locale)}`}</Box>}
      </Box>
    </TextTooltip>
  );
}

export function ServerNames({ names, total }: { names: string[] | undefined; total: number }) {
  return <Names names={names ?? []} total={total} />;
}

/**
 * The applications the person reads, the most critical first. Those the person does not read are counted, and
 * the tooltip says so: never named, never marked.
 */
export function ApplicationNames({ names, total, hidden = 0, hint }: { names: NamedApplication[] | null | undefined; total: number | null; hidden?: number; hint?: string | null }) {
  const { t } = useTranslation('it');
  const read = names ?? [];
  const unnamed = (total ?? 0) - read.length;
  const more = [
    read.length > 0 && unnamed > 0 && t('pages.vulnerabilities.packages.check.moreNames', { count: unnamed }),
    hint,
    hidden > 0 && t('pages.vulnerabilities.updates.applicationsHidden', { count: hidden }),
  ].filter((text): text is string => !!text);
  return <Names names={read.map(({ name }) => name)} total={(total ?? 0) + hidden} first={read[0] && <ApplicationMarks application={read[0]} />} more={more} />;
}
