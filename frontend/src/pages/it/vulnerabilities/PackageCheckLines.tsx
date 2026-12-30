import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import InfoHint from '../../../components/workspace/InfoHint';
import type { PackageCheck } from './linuxPackages';

/** What was examined on a server or in a container, and what was not: what is not examined is never said to have nothing. */
export default function PackageCheckLines({ check, of = 'server' }: { check: PackageCheck; of?: 'server' | 'container' }) {
  const { t } = useTranslation('it');
  const K = 'pages.vulnerabilities.packages.check';
  const lineSx = { fontSize: 12, color: 'kanap.text.tertiary', mt: 0.5 } as const;
  if (check.state !== 'examined') {
    return <Typography component="div" role="status" data-testid="reach-package-check" sx={{ ...lineSx, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}.${!check.release ? (of === 'server' ? 'no_system_server' : 'no_system') : check.reason ?? (check.state === 'partial' && of === 'container' ? 'partial_container' : check.state)}`, { release: check.release })}</Typography>;
  }
  const more = check.unrecognised - check.unrecognised_names.length;
  // The kernel is counted apart: the line says the total, and its part.
  const unfixed = (check.unfixed ?? 0) + (check.unfixed_kernel ?? 0);
  const names = [check.unrecognised_names.join(', '), more > 0 ? t(`${K}.moreNames`, { count: more }) : null].filter(Boolean).join(' ');
  return (
    <Box data-testid="reach-package-check">
      <Typography component="div" sx={{ ...lineSx, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '6px' }}>
        <span>{[check.release, t(`${K}.examined`, { count: check.packages - check.unrecognised })].join(' · ')}</span>
        {check.unrecognised > 0 && (
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            {`· ${t(`${K}.unrecognised`, { count: check.unrecognised })}`}
            <InfoHint text={t(`${K}.unrecognisedHint`, { names })} />
          </Box>
        )}
        {unfixed > 0 && <span>{`· ${t(`${K}.unfixed${check.unfixed_kernel ? 'Kernel' : ''}`, { count: unfixed, kernel: check.unfixed_kernel })}`}</span>}
        {check.unfixed === null && <span>{`· ${t(`${K}.fixedOnly`)}`}</span>}
      </Typography>
      {check.kernel?.version === null && <Typography component="div" sx={lineSx}>{t(`${K}.kernelMissing.${check.kernel.missing ?? 'foreign'}`, { name: check.kernel.name })}</Typography>}
      {check.kernel?.version && !check.kernel.known && <Typography component="div" sx={lineSx}>{t(`${K}.kernelUnknown`, { version: check.kernel.version })}</Typography>}
    </Box>
  );
}
