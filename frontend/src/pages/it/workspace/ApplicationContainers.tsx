import React from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import InfoHint from '../../../components/workspace/InfoHint';
import { RelationsEmpty, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { useKanapDialogs } from '../../../components/design';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDate } from '../../../lib/dateFormat';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import PackageCheckLines from '../vulnerabilities/PackageCheckLines';
import { containerName, type ApplicationContainer } from '../vulnerabilities/linuxPackages';

const K = 'pages.vulnerabilities.packages.container';

/**
 * The containers of an application, each from a CycloneDX file put here: its image, its system, what was
 * examined of it and what was not. A newer file of the same image takes the place of the one before.
 */
export default function ApplicationContainers({ applicationId, containers, canEdit }: { applicationId: string; containers: ApplicationContainer[]; canEdit: boolean }) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const dialogs = useKanapDialogs();
  const queryClient = useQueryClient();
  const input = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const done = () => queryClient.invalidateQueries({ queryKey: ['vulnerabilities'] });
  const failed = (e: unknown) => setError(getApiErrorMessage(e, t, t(`${K}.failed`)));
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const form = new FormData();
        form.append('file', file);
        await api.post(`/applications/${applicationId}/containers`, form);
      }
    },
    onMutate: () => setError(null),
    onError: failed,
    onSettled: done,
  });
  const removal = useMutation({
    mutationFn: (container: ApplicationContainer) => api.delete(`/applications/${applicationId}/containers/${container.id}`),
    onMutate: () => setError(null),
    onError: failed,
    onSettled: done,
  });
  const remove = async (container: ApplicationContainer) => {
    const ok = await dialogs.confirm({ message: t(`${K}.confirmRemove`, { name: containerName(container) }), confirmLabel: t('common:buttons.delete'), intent: 'danger' });
    if (ok) removal.mutate(container);
  };
  const others = (container: ApplicationContainer) => container.others
    .map(({ kind, count }) => `${count.toLocaleString(locale)} ${kind === 'other' ? t(`${K}.otherKind`) : kind}`).join(', ');

  const columns: Array<RelationsColumn<ApplicationContainer>> = [
    {
      key: 'container',
      header: t(`${K}.columns.container`),
      width: 180,
      wrap: true,
      render: (row) => <TextTooltip title={row.file_name}>{containerName(row)}</TextTooltip>,
    },
    {
      key: 'examined',
      header: t(`${K}.columns.examined`),
      wrap: true,
      render: (row) => (
        <>
          {row.check
            ? <PackageCheckLines check={row.check} of="container" />
            : <Typography component="div" role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}.waiting`)}</Typography>}
          {row.others.length > 0 && (
            <Typography component="div" data-testid="container-not-examined" sx={{ fontSize: 12, color: 'kanap.text.tertiary', mt: 0.5 }}>
              {t(`${K}.others`, { list: others(row) })}
            </Typography>
          )}
        </>
      ),
    },
    { key: 'date', header: t(`${K}.columns.added`), width: 92, render: (row) => formatShortDate(row.imported_at, locale) },
  ];
  const title = t(`${K}.title`);
  return (
    <Box data-testid="application-containers" sx={{ mt: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
        <Typography component="h3" sx={{ m: 0, fontSize: 13, fontWeight: 500, color: 'kanap.text.secondary' }}>
          {containers.length > 0 ? `${title} (${containers.length.toLocaleString(locale)})` : title}
        </Typography>
        <InfoHint text={t(`${K}.hint`)} />
        {canEdit && (
          <>
            <Button variant="text" size="small" disabled={upload.isPending} onClick={() => input.current?.click()} sx={{ fontSize: 12, minWidth: 0, px: 1 }}>
              {t(upload.isPending ? `${K}.adding` : `${K}.add`)}
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              multiple
              accept=".json,application/json"
              aria-label={t(`${K}.add`)}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                // The same file can be chosen again.
                event.target.value = '';
                if (files.length > 0) upload.mutate(files);
              }}
            />
          </>
        )}
      </Box>
      {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 1 }}>{error}</Alert>}
      {containers.length === 0 ? <RelationsEmpty>{t(`${K}.empty`)}</RelationsEmpty> : (
        <RelationsTable
          columns={columns}
          rows={containers}
          rowKey={(row) => row.id}
          onRemove={canEdit ? (row) => void remove(row) : undefined}
          removeLabel={(row) => t(`${K}.remove`, { name: containerName(row) })}
          ariaLabel={title}
        />
      )}
    </Box>
  );
}
