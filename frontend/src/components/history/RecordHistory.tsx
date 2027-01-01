import React from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { interfaceAccessMeta } from '../../auth/useInterfaceQuery';
import { formatShortDateTime } from '../../lib/dateFormat';
import { useLocale } from '../../i18n/useLocale';
import { historyCatalogs, useCatalogLabel } from './useCatalogLabel';
import {
  historyActionText,
  historyActorText,
  historyChildTitle,
  historyLines,
  historySubjectText,
  type HistoryLine,
  type HistoryTextContext,
  type RecordHistoryItem,
  type RecordHistoryPage,
} from './recordHistoryText';
import { RECORD_HISTORY_QUERY_ROOT, recordHistoryQueryKey } from './recordHistoryTabKey';
import { settingsHistoryLines, type SettingsHistoryItem, type SettingsHistoryPage } from './settingsHistoryText';

/**
 * The history of one record, newest write first: one entry per audit row, with its date and time in
 * the reader's timezone, its author, its action, and the changed fields in words. The page only
 * hands its table and its identifier: the API (`GET /records/:table/:id/history`) owns the reading
 * rights, the reference resolution and the presentation of each child kind.
 *
 * A dense list, no card: an entry is a date line and its change lines. The tab is the only title;
 * the empty state is one line. The next page loads on request, so a long history never freezes the
 * tab.
 */

/**
 * A record (`table` and `recordId`), or a settings page (`settingsPage`, with the address of its
 * history, `settingsHistoryUrl`): the same list, the entries of a page read as the audit log detail.
 */
export type RecordHistoryProps =
  | { table: string; recordId: string; settingsPage?: undefined }
  | { settingsPage: string; url: string; table?: undefined; recordId?: undefined };

type HistoryEntryItem = RecordHistoryItem | SettingsHistoryItem;

function isSettingsItem(item: HistoryEntryItem): item is SettingsHistoryItem {
  return 'table' in item && !('changes' in item);
}

const PAGE_SIZE = 50;
const QUERY_ROOT = RECORD_HISTORY_QUERY_ROOT;

function LineSuffix({ suffix }: { suffix?: string[] }) {
  if (!suffix || suffix.length === 0) return null;
  return <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` (${suffix.join(', ')})`}</Box>;
}

function HistoryLineView({ line, separator }: { line: HistoryLine; separator: string }) {
  if (line.text) {
    return (
      <Box sx={{ mt: '2px', fontSize: 13, lineHeight: 1.5, color: 'kanap.text.primary', overflowWrap: 'anywhere' }}>
        {line.text}
        <LineSuffix suffix={line.suffix} />
      </Box>
    );
  }
  return (
    <Box sx={{ mt: '2px', fontSize: 13, lineHeight: 1.5, color: 'kanap.text.primary', overflowWrap: 'anywhere' }}>
      <Box component="span" sx={{ color: 'kanap.text.secondary' }}>{line.label}</Box>
      {separator}
      {line.before !== undefined && (
        <>
          <Box component="span">{line.before}</Box>
          {line.after !== undefined && (
            <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{' → '}</Box>
          )}
        </>
      )}
      {line.after !== undefined && <Box component="span">{line.after}</Box>}
      <LineSuffix suffix={line.suffix} />
    </Box>
  );
}

function HistoryEntry({ item, context, separator }: { item: HistoryEntryItem; context: HistoryTextContext; separator: string }) {
  const settings = isSettingsItem(item);
  const lines = settings ? settingsHistoryLines(item, context.t, context.locale) : historyLines(item, context);
  const childTitle = settings ? null : historyChildTitle(item, context.t, context.table);
  const subject = settings || childTitle ? null : historySubjectText(item.subject, context.t, context.table);
  const kind = settings ? 'record' : item.subject.kind;
  return (
    <Box
      component="li"
      sx={{
        py: '10px',
        borderBottom: '1px solid',
        borderColor: 'kanap.border.soft',
        '&:last-of-type': { borderBottom: 0 },
      }}
    >
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '8px', rowGap: '2px' }}>
        <Box
          component="time"
          dateTime={item.at}
          sx={{ fontSize: 12, color: 'kanap.text.tertiary', fontVariantNumeric: 'tabular-nums' }}
        >
          {formatShortDateTime(item.at, context.locale)}
        </Box>
        <Box component="span" sx={{ fontSize: 13, fontWeight: 500, color: 'kanap.text.primary' }}>
          {historyActorText(item.actor, context.t)}
        </Box>
        {childTitle ? (
          <Box component="span" sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{childTitle}</Box>
        ) : (
          <>
            {kind === 'record' && (
              <Box component="span" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
                {historyActionText(item.action, context.t)}
              </Box>
            )}
            {subject && (
              <Box component="span" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{subject}</Box>
            )}
          </>
        )}
      </Box>
      {lines.map((line, index) => (
        <HistoryLineView key={index} line={line} separator={separator} />
      ))}
    </Box>
  );
}

export default function RecordHistory(props: RecordHistoryProps) {
  const { t } = useTranslation(['admin', 'ops', 'common']);
  const locale = useLocale();
  const table = props.table ?? '';
  const catalogLabel = useCatalogLabel(historyCatalogs(table));
  const url = props.settingsPage !== undefined
    ? props.url
    : `/records/${encodeURIComponent(table)}/${encodeURIComponent(props.recordId)}/history`;

  const crossModule = ['interfaces', 'connections'].includes(table);
  const history = useInfiniteQuery({
    meta: crossModule ? interfaceAccessMeta : undefined,
    queryKey: props.settingsPage !== undefined ? [QUERY_ROOT, 'settings-page', props.settingsPage] : recordHistoryQueryKey(table, props.recordId),
    queryFn: async (context) => {
      const { pageParam } = context;
      const res = await api.get<RecordHistoryPage | SettingsHistoryPage>(
        url,
        { ...(crossModule ? { signal: context.signal } : {}), params: { limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) } },
      );
      return res.data;
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: props.settingsPage !== undefined ? !!props.settingsPage : !!table && !!props.recordId,
    // The tab is left and shown again after a change: the history follows what was written.
    refetchOnMount: 'always',
    staleTime: 0,
  });

  const items = React.useMemo(
    () => (history.data?.pages ?? []).flatMap((page): HistoryEntryItem[] => page?.items ?? []),
    [history.data],
  );
  const context = React.useMemo<HistoryTextContext>(() => ({ t, locale, table: table || undefined, catalogLabel }), [t, locale, table, catalogLabel]);
  const separator = t('auditLogs.history.separator');

  // The pages follow audit rows, and an update that presents no change is not an entry: a page can
  // be empty while older pages still hold entries. Keep reading until an entry shows or the history
  // ends, so the tab never offers a bare "Load more" under an empty list.
  React.useEffect(() => {
    if (history.isLoading || history.isError || history.isFetchNextPageError || history.isFetchingNextPage) return;
    if (!history.hasNextPage || items.length > 0) return;
    void history.fetchNextPage();
  }, [history.data, history.isLoading, history.isError, history.isFetchNextPageError, history.isFetchingNextPage, history.hasNextPage, history.fetchNextPage, items.length]);

  if (history.isLoading || (crossModule && (history.isPaused || (history.isFetching && !history.isFetchingNextPage)))) {
    return (
      <Box sx={{ py: 2, display: 'flex', justifyContent: 'center' }}>
        <CircularProgress size={20} />
      </Box>
    );
  }

  if (history.isError || history.isFetchNextPageError) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" sx={{ pt: 1, flexWrap: 'wrap' }}>
        <Typography variant="body2" color="text.secondary">{t('auditLogs.history.error')}</Typography>
        <Button
          size="small"
          variant="text"
          onClick={() => { void history.refetch(); }}
          disabled={history.isFetching}
        >
          {t('common:buttons.retry')}
        </Button>
      </Stack>
    );
  }

  if (items.length === 0) {
    // The pages follow audit rows: while an older page may still hold an entry, the tab reads on
    // instead of showing an empty list.
    if (history.hasNextPage || history.isFetchingNextPage) {
      return (
        <Box sx={{ py: 2, display: 'flex', justifyContent: 'center' }}>
          <CircularProgress size={20} />
        </Box>
      );
    }
    return (
      <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
        {t('auditLogs.history.empty')}
      </Typography>
    );
  }

  return (
    <Box sx={{ pt: 1 }}>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {items.map((item) => (
          <HistoryEntry key={item.id} item={item} context={context} separator={separator} />
        ))}
      </Box>
      {history.hasNextPage && (
        <Box sx={{ pt: 1 }}>
          <Button
            size="small"
            variant="text"
            onClick={() => { void history.fetchNextPage(); }}
            disabled={history.isFetchingNextPage}
          >
            {history.isFetchingNextPage ? t('common:status.loading') : t('auditLogs.history.loadMore')}
          </Button>
        </Box>
      )}
    </Box>
  );
}
