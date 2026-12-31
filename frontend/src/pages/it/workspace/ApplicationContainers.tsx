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

/** The container a file would replace, as the API names it before it saves anything. `other_tag`: their tags have nothing in common. */
type SameImage = { id: string; name: string; date: string; file_name: string; file_date: string | null; older: boolean; other_tag?: boolean };
const sameImageOf = (error: unknown): SameImage | null => {
  const data = (error as { response?: { data?: { code?: unknown; params?: SameImage } } } | null)?.response?.data;
  return data?.code === 'CONTAINER_LIST_SAME_IMAGE' && data.params ? data.params : null;
};

/**
 * The containers of an application, each from a CycloneDX file put here: its image, its system, what was
 * examined of it and what was not. For a second file of an image, the person chooses which containers stay.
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
  /** Closing the dialog leaves this file out. */
  const choose = async (same: SameImage): Promise<Record<string, string> | null> => {
    const date = formatShortDate(same.date, locale);
    const [replace, keep] = [{ same_image: 'replace', replaces: same.id }, { same_image: 'keep' }];
    // With another tag nothing says that one takes the place of the other: both stay, unless the person says so.
    const other = !!same.other_tag;
    const outcome = await dialogs.confirmOutcome({
      title: t(`${K}.same.title`),
      message: t(`${K}.same.${other ? 'otherTag' : same.older ? 'older' : 'replaces'}`, { file: same.file_name, name: same.name, date, fileDate: same.file_date ? formatShortDate(same.file_date, locale) : '' }),
      confirmLabel: t(`${K}.same.${other ? 'keep' : 'replace'}`),
      cancelLabel: t(`${K}.same.${other ? 'replace' : 'keep'}`),
      stayLabel: t('common:buttons.cancel'),
    });
    if (outcome === 'confirm') return other ? keep : replace;
    return outcome === 'cancel' ? (other ? replace : keep) : null;
  };
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        const send = (choice: Record<string, string> = {}) => {
          const form = new FormData();
          for (const [field, value] of Object.entries(choice)) form.append(field, value);
          form.append('file', file);
          return api.post(`/applications/${applicationId}/containers`, form);
        };
        let choice: Record<string, string> | null = {};
        while (choice) {
          const asked: SameImage | null = await send(choice).then(() => null, (e) => sameImageOf(e) ?? Promise.reject(e));
          choice = asked && await choose(asked);
        }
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
    .map(({ kind, count }) => `${count.toLocaleString(locale)} ${kind === 'other' ? t(`${K}.otherKind`) : kind === 'other_versions' ? t(`${K}.otherVersions`) : kind}`).join(', ');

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
