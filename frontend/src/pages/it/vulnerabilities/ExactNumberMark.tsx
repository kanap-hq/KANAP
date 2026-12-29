import HelpOutline from '@mui/icons-material/HelpOutline';
import type React from 'react';
import { Box, Link, Tooltip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import TextTooltip from '../../../components/workspace/TextTooltip';

/** Where the exact number of a version is missing: the first names (three at most) of the assets, or of the applications that declare it. */
export type WithoutNumber = { on: 'assets' | 'applications'; names: string[]; total: number };

/** An open vulnerability that may already be fixed, as the server says it (`exact-number.ts`). */
export type ExactNumberRow = {
  may_be_fixed?: boolean;
  /** Null when the person may read none of those records. */
  without_number?: WithoutNumber | null;
  verdict_fixed_version?: string | null;
};

type Translate = (key: string, options?: Record<string, unknown>) => string;
const EXACT = 'pages.vulnerabilities.exactNumber';

/** "SRV-A, SRV-B, SRV-C and 2 more"; empty without a name. */
export function namesWithoutNumber(where: Pick<WithoutNumber, 'names' | 'total'> | null | undefined, t: Translate): string {
  if (!where || where.names.length === 0) return '';
  const names = where.names.join(', ');
  const more = where.total - where.names.length;
  return more > 0 ? `${names} ${t('pages.vulnerabilities.detail.moreServers', { count: more })}` : names;
}

/** What the missing number means for one vulnerability, and where it is missing. Null when it is not in question. */
export function exactNumberHint(row: ExactNumberRow, t: Translate): string | null {
  if (!row.may_be_fixed) return null;
  const names = namesWithoutNumber(row.without_number, t);
  return t(`${EXACT}.${names ? 'hint' : 'hintUnnamed'}`, { names, version: row.verdict_fixed_version });
}

/** "Exact number unknown", beside the version that fixes the vulnerability. */
export function ExactNumberMark({ row }: { row: ExactNumberRow }) {
  const { t } = useTranslation('it');
  const hint = exactNumberHint(row, t);
  if (!hint) return null;
  return (
    <TextTooltip asChild title={hint}>
      <Box component="span" data-exact-number="" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: 12, color: 'kanap.text.secondary' }}>
        <HelpOutline aria-hidden sx={{ fontSize: 14, color: 'kanap.text.tertiary' }} />
        {t(`${EXACT}.unknown`)}
      </Box>
    </TextTooltip>
  );
}

/**
 * A version in a table that counts by version. When the exact number may settle some of what it counts,
 * a quiet mark says how many, and the version opens the page where the number is filled in (`to`, unless
 * the person is on it).
 */
export function VersionWithNumberMark({ text, count, where, to }: {
  text: React.ReactNode;
  count: number | undefined;
  where?: Pick<WithoutNumber, 'names' | 'total'> | null;
  to?: string | null;
}) {
  const { t } = useTranslation('it');
  const { pathname } = useLocation();
  if (!count) return <>{text}</>;
  const tip = [t(`${EXACT}.count`, { count }), namesWithoutNumber(where, t)].filter(Boolean).join('\n');
  return (
    <>
      {to && to !== pathname ? (
        <Link component={RouterLink} to={to} underline="hover" onClick={(event) => event.stopPropagation()} sx={{ color: 'inherit', fontSize: 'inherit', '&:hover': { color: 'primary.main' } }}>
          {text}
        </Link>
      ) : text}
      <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{tip}</span>}>
        <Box component="span" role="img" aria-label={tip} data-exact-number={count} data-own-tooltip="" sx={{ display: 'inline-flex', ml: '6px', verticalAlign: 'middle', color: 'kanap.text.tertiary', lineHeight: 0 }}>
          <HelpOutline aria-hidden sx={{ fontSize: 14 }} />
        </Box>
      </Tooltip>
    </>
  );
}
