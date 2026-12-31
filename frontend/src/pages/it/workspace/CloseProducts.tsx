import type { ReactNode } from 'react';
import { Box, Button, Link, Typography } from '@mui/material';
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import InfoHint from '../../../components/workspace/InfoHint';
import { softwarePath } from '../../../utils/softwareKind';
import { editorBeside, type CloseProduct } from '../components/knownProducts';

/**
 * The products a software without identifier may be, the closest names first: one gesture says which, and its
 * vulnerabilities are looked for. Each row says what tells them apart: the publisher, how much is published, and
 * the record that follows it already.
 */
export default function CloseProducts({ products, busy, onChoose, children }: {
  products: readonly CloseProduct[];
  busy: boolean;
  onChoose: (product: CloseProduct) => void;
  /** What to do when it is none of them. */
  children?: ReactNode;
}) {
  const { t } = useTranslation('it');
  return (
    <Box
      data-testid="close-products"
      sx={{ px: 1.5, py: 1.25, border: 1, borderColor: 'kanap.border.default', borderRadius: '8px', bgcolor: 'kanap.bg.drawer' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <AutoAwesomeOutlinedIcon aria-hidden sx={{ mr: 0.75, fontSize: 18, color: 'kanap.text.secondary', flexShrink: 0 }} />
        <Typography sx={{ minWidth: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.4, color: 'kanap.text.primary' }}>
          {t('workspace.technology.suggestion.close', { count: products.length })}
        </Typography>
        <InfoHint text={t('workspace.technology.suggestion.closeHint')} />
      </Box>
      <Box component="ul" sx={{ m: 0, mt: 0.75, p: 0, pl: { xs: 0, sm: '32px' }, listStyle: 'none' }}>
        {products.map((product) => {
          const editor = editorBeside(product.name, product.editor);
          const page = product.record && softwarePath(product.record.kind, product.record.reference);
          return (
            <Box
              component="li"
              key={product.catalog_key ?? [...product.cpe_products, ...product.cve_names.map(({ vendor, product: name }) => `${vendor}/${name}`)].join('|')}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 0.75, borderTop: 1, borderColor: 'kanap.border.soft' }}
            >
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 13, lineHeight: 1.4, color: 'kanap.text.primary', overflowWrap: 'anywhere' }}>
                  {product.name}
                  {editor && <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{` · ${editor}`}</Box>}
                </Typography>
                <Typography sx={{ fontSize: 12, lineHeight: 1.4, color: 'kanap.text.tertiary' }}>
                  {product.vulnerabilities > 0 ? t('workspace.technology.suggestion.published', { count: product.vulnerabilities }) : t('workspace.technology.suggestion.publishedNone')}
                  {product.record && page && (
                    <>
                      {` · ${t('workspace.technology.suggestion.tracked')} `}
                      <Link component={RouterLink} to={page} underline="hover" sx={{ color: 'kanap.text.secondary', '&:hover': { color: 'primary.main' } }}>{product.record.name}</Link>
                    </>
                  )}
                </Typography>
              </Box>
              <Button variant="action" size="small" disabled={busy} aria-label={t('workspace.technology.suggestion.pickNamed', { name: product.name })} onClick={() => onChoose(product)} sx={{ flexShrink: 0 }}>
                {t('workspace.technology.suggestion.pick')}
              </Button>
            </Box>
          );
        })}
      </Box>
      {children && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 0.75, pl: { xs: 0, sm: '32px' } }}>{children}</Box>}
    </Box>
  );
}
