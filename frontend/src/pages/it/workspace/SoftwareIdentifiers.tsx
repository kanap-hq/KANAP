import React from 'react';
import { Box, Chip, Stack, TextField, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import InfoHint from '../../../components/workspace/InfoHint';
import { useFeatures } from '../../../config/FeaturesContext';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { IdentifierTitle } from './IdentifierTitle';
import TechnologyCveNames, { type CveNamePaths, type TechnologyCveName } from './TechnologyCveNames';

// The server's rule (`CPE_PRODUCT_RE` in backend/src/technologies/technology-rows.ts), on the lower-cased value.
export const CPE_PRODUCT_PATTERN = /^[aoh]:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s]){1,100}:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s]){1,100}$/;
export const CPE_DICTIONARY_URL = 'https://nvd.nist.gov/products/cpe/search';

/** The group of the CPE product identifiers and the CVE.org names: an address that ends with it opens it. */
export const SOFTWARE_IDENTIFIERS_ANCHOR = 'vulnerability-identifiers';

export type SoftwareIdentifiersPatch = { cpe_products?: string[]; cve_names?: TechnologyCveName[] };

function CpeProducts({ values, canManage, onChange }: { values: string[]; canManage: boolean; onChange: (values: string[]) => void }) {
  const { t } = useTranslation(['it', 'common']);
  const [draft, setDraft] = React.useState('');
  const [invalid, setInvalid] = React.useState(false);
  const add = () => {
    const value = draft.trim().toLowerCase();
    if (!value) return;
    if (!CPE_PRODUCT_PATTERN.test(value)) { setInvalid(true); return; }
    setInvalid(false);
    setDraft('');
    if (!values.includes(value)) onChange([...values, value]);
  };
  return (
    <Stack spacing={1}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {values.length === 0 && (
          <Typography sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary })}>{t('workspace.technology.cpe.empty')}</Typography>
        )}
        {values.map((value) => (
          <Chip
            key={value}
            size="small"
            variant="outlined"
            label={value}
            sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 12 }}
            onDelete={canManage ? () => onChange(values.filter((item) => item !== value)) : undefined}
            deleteIcon={canManage ? <DeleteIcon aria-label={t('workspace.technology.cpe.remove', { value })} /> : undefined}
          />
        ))}
      </Box>
      {canManage && (
        <Box sx={{ maxWidth: 360 }}>
          <TextField
            variant="standard"
            value={draft}
            fullWidth
            placeholder={t('workspace.technology.placeholders.cpe')}
            error={invalid}
            helperText={invalid ? t('workspace.technology.cpe.invalid') : undefined}
            inputProps={{ 'aria-label': t('workspace.technology.cpe.add') }}
            onChange={(event) => { setDraft(event.target.value); setInvalid(false); }}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }}
            onBlur={() => { if (draft.trim()) add(); }}
          />
        </Box>
      )}
    </Stack>
  );
}

/**
 * What the vulnerabilities of a software are searched on, in one group: the CPE products of the NVD and
 * the names of CVE.org. The same on a technology, a utility and the software an application follows.
 * Folded until someone asks for it: its title says what it holds.
 */
export default function SoftwareIdentifiers({ software, canManage, onChange, cveNamePaths }: {
  software: { id: string; cpe_products?: string[] | null; cve_names?: TechnologyCveName[] | null };
  canManage: boolean;
  onChange: (patch: SoftwareIdentifiersPatch) => void | Promise<void>;
  /** Where the names are searched, for a page that is not under the rights of the technologies. */
  cveNamePaths?: CveNamePaths;
}) {
  const { t } = useTranslation('it');
  const { config } = useFeatures();
  const { hash, key: visit } = useLocation();
  const contentId = React.useId();
  const [openFor, setOpenFor] = React.useState<string | null>(null);
  const open = openFor === software.id;
  // "Add one" lands here, each time it is chosen: opened first, so that its content comes into view with it.
  const asked = React.useRef(false);
  React.useEffect(() => {
    if (hash !== `#${SOFTWARE_IDENTIFIERS_ANCHOR}`) return;
    asked.current = true;
    setOpenFor(software.id);
  }, [hash, software.id, visit]);
  React.useEffect(() => {
    if (!open || !asked.current) return;
    asked.current = false;
    document.getElementById(SOFTWARE_IDENTIFIERS_ANCHOR)?.scrollIntoView?.({ block: 'start' });
  }, [open, visit]);

  const cpeProducts = software.cpe_products ?? [];
  // Without the CVE.org list, its names match nothing: they do not count as identifiers.
  const cveNamesShown = config.features.cveNames === true;
  const cveNames = software.cve_names ?? [];
  const summary = [
    ...(cpeProducts.length > 0 ? [t('workspace.technology.identifiers.cpeCount', { count: cpeProducts.length })] : []),
    ...(cveNamesShown && cveNames.length > 0 ? [t('workspace.technology.identifiers.cveNameCount', { count: cveNames.length })] : []),
  ].join(' · ') || t('workspace.technology.identifiers.none');
  const Chevron = open ? ExpandLessIcon : ExpandMoreIcon;

  return (
    <Box id={SOFTWARE_IDENTIFIERS_ANCHOR} sx={{ scrollMarginTop: 16 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography component="h2" sx={{ m: 0, minWidth: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.4 }}>
          <Box
            component="button"
            type="button"
            aria-expanded={open}
            aria-controls={contentId}
            onClick={() => setOpenFor(open ? null : software.id)}
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.5,
              p: 0,
              border: 0,
              background: 'none',
              font: 'inherit',
              textAlign: 'left',
              color: 'kanap.text.primary',
              cursor: 'pointer',
              '&:hover .identifiers-chevron': { color: 'kanap.text.primary' },
            }}
          >
            <Box component="span" sx={{ minWidth: 0 }}>
              {t('workspace.technology.identifiers.title')}
              <Box component="span" sx={{ fontSize: 13, fontWeight: 400, color: 'kanap.text.tertiary' }}>{` · ${summary}`}</Box>
            </Box>
            <Chevron className="identifiers-chevron" aria-hidden sx={{ fontSize: 16, color: 'kanap.text.tertiary' }} />
          </Box>
        </Typography>
        <InfoHint text={t(cveNamesShown ? 'workspace.technology.identifiers.hint' : 'workspace.technology.identifiers.hintCpe')} />
      </Box>
      {open && (
        <Stack id={contentId} spacing={2.5} sx={{ mt: 1.5 }}>
          <Box>
            <IdentifierTitle title={t('workspace.technology.cpe.title')} hint={t('workspace.technology.cpe.hint')} href={CPE_DICTIONARY_URL} site={t('workspace.technology.cpe.dictionary')} />
            <CpeProducts values={cpeProducts} canManage={canManage} onChange={(cpe_products) => { void onChange({ cpe_products }); }} />
          </Box>
          {cveNamesShown && (
            <TechnologyCveNames
              technologyId={software.id}
              names={cveNames}
              cpeProducts={cpeProducts}
              canManage={canManage}
              onChange={(cve_names) => onChange({ cve_names })}
              paths={cveNamePaths}
            />
          )}
        </Stack>
      )}
    </Box>
  );
}
