import { Link, Typography, type SxProps, type Theme } from '@mui/material';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import { tealLinkSx } from '../../../theme/formSx';

/** Known distributor trackers, keyed by their page without a trailing slash. */
const SECURITY_TRACKER_KEYS: Record<string, string> = {
  'https://ubuntu.com/security/cves': 'workspace.technology.versions.trackers.ubuntu',
  'https://access.redhat.com/security/security-updates/cve': 'workspace.technology.versions.trackers.redhat',
  'https://security-tracker.debian.org/tracker': 'workspace.technology.versions.trackers.debian',
  'https://www.suse.com/security/cve': 'workspace.technology.versions.trackers.suse',
  'https://errata.rockylinux.org': 'workspace.technology.versions.trackers.rocky',
  'https://errata.almalinux.org': 'workspace.technology.versions.trackers.alma',
  'https://linux.oracle.com/security': 'workspace.technology.versions.trackers.oracle',
  'https://alas.aws.amazon.com': 'workspace.technology.versions.trackers.amazon',
  'https://security.alpinelinux.org': 'workspace.technology.versions.trackers.alpine',
};

/** The link text of a distributor's tracker: its name, or "security tracker of <editor>". */
function securityTrackerName(url: string, editor: string | null, t: TFunction): string {
  const key = SECURITY_TRACKER_KEYS[url.replace(/\/+$/, '')];
  if (key) return t(key);
  const name = editor?.trim();
  return name
    ? t('workspace.technology.versions.securityTrackerOf', { editor: name })
    : t('workspace.technology.versions.securityTracker');
}

/** On a distribution: its publisher lists vulnerabilities by package, few bear the name of the system, and where to read them. */
export default function SecurityTrackerNote({ url, editor, sx }: { url: string; editor: string | null; sx?: SxProps<Theme> }) {
  const { t } = useTranslation('it');
  return (
    <Typography data-testid="security-tracker-note" sx={[{ fontSize: 12, lineHeight: 1.4, color: 'kanap.text.tertiary' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <Trans
        t={t}
        i18nKey="workspace.technology.versions.securityTrackerNote"
        values={{ name: securityTrackerName(url, editor, t) }}
        components={{ tracker: <Link href={url} target="_blank" rel="noopener noreferrer" underline="none" sx={tealLinkSx} /> }}
      />
    </Typography>
  );
}
