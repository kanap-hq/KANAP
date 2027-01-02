import React from 'react';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import EntityKnowledgePanel from '../../../components/EntityKnowledgePanel';
// Lazy like the eight other call sites: a static import here pulls the MDX editor and its
// whole Lexical dependency tree into the entry chunk for every user, including those who
// never open a note editor. The Suspense boundary below was already in place.
const MarkdownEditor = React.lazy(() => import('../../../components/MarkdownEditor'));
import LocationSubItemsTable from './LocationSubItemsTable';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { useUnloadGuard } from '../../../hooks/useUnloadGuard';

type Props = {
  locationId: string;
  initialNotes: string;
  /** Why the site refused the notes of its draft: they stay, unsaved, with the reason. */
  notesRefusal?: string;
  canManage: boolean;
  /** The text just saved, with the site it was saved on (it may no longer be the one shown). */
  onNotesSaved?: (next: string, locationId: string) => void;
  /** A new site: the notes go to its draft, and what needs a saved site stays hidden. */
  onNotesDraft?: (next: string) => void;
  /** Set to a function that saves notes still waiting for their delay ("Cancel" counts them first). */
  notesFlushRef?: React.MutableRefObject<(() => Promise<void>) | null>;
  onSubLocationsCountChange?: (count: number) => void;
  subItemsAnchorRef?: React.RefObject<HTMLDivElement>;
};

const NOTES_DEBOUNCE_MS = 900;

// A text of spaces only is an empty note.
const blank = (text: string) => (text.trim().length > 0 ? text : '');

const writeNotes = (locationId: string, next: string) =>
  api.patch(`/locations/${locationId}`, { additional_info: next.trim().length > 0 ? next : null });

export default function LocationOverviewTab({
  locationId,
  initialNotes,
  notesRefusal,
  canManage,
  onNotesSaved,
  onNotesDraft,
  notesFlushRef,
  onSubLocationsCountChange,
  subItemsAnchorRef,
}: Props) {
  const { t } = useTranslation(['it', 'common']);
  const [notes, setNotes] = React.useState(initialNotes);
  const [status, setStatus] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = React.useState<string | null>(null);
  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedStatusTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // True from the moment the tab is shown until it goes. A save that finishes after that
  // (including notes the unmount clean-up still writes) must not start the "saved" timer.
  const mountedRef = React.useRef(false);
  const latestRef = React.useRef(initialNotes);
  const baselineRef = React.useRef(initialNotes);
  const locationIdRef = React.useRef(locationId);
  locationIdRef.current = locationId;

  const clearSavedStatusTimer = () => {
    if (savedStatusTimerRef.current == null) return;
    clearTimeout(savedStatusTimerRef.current);
    savedStatusTimerRef.current = null;
  };

  // The notes shown start again from the page's text when the site changes, or when that text is not
  // what this tab saved last (the page handing the saved text back changes nothing: a newer text
  // being typed stays).
  const shownIdRef = React.useRef(locationId);
  const notesRefusalRef = React.useRef(notesRefusal);
  notesRefusalRef.current = notesRefusal;
  React.useEffect(() => {
    const sameSite = shownIdRef.current === locationId;
    shownIdRef.current = locationId;
    if (sameSite && blank(initialNotes) === blank(baselineRef.current)) return;
    baselineRef.current = initialNotes;
    if (!sameSite && notesRefusalRef.current) {
      setStatus('error');
      setError(notesRefusalRef.current);
      return;
    }
    setNotes(initialNotes);
    latestRef.current = initialNotes;
  }, [initialNotes, locationId]);

  const persist = React.useCallback(
    async (next: string) => {
      if (next === baselineRef.current) return;
      // A new save takes the place of the previous "saved" timer.
      clearSavedStatusTimer();
      if (mountedRef.current) {
        setStatus('saving');
        setError(null);
      }
      try {
        await writeNotes(locationId, next);
        baselineRef.current = next;
        onNotesSaved?.(next, locationId);
        if (!mountedRef.current) return;
        setStatus('saved');
        savedStatusTimerRef.current = setTimeout(() => {
          savedStatusTimerRef.current = null;
          setStatus((current) => (current === 'saved' ? 'idle' : current));
        }, 1500);
      } catch (e: any) {
        if (!mountedRef.current) return;
        setStatus('error');
        setError(getApiErrorMessage(e, t, t('messages.saveLocationFailed')));
      }
    },
    [locationId, onNotesSaved, t],
  );
  const persistRef = React.useRef(persist);
  persistRef.current = persist;
  const onSavedRef = React.useRef(onNotesSaved);
  onSavedRef.current = onNotesSaved;

  const handleNotesChange = (value: string) => {
    setNotes(value);
    latestRef.current = value;
    if (onNotesDraft) {
      onNotesDraft(value);
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void persist(latestRef.current);
    }, NOTES_DEBOUNCE_MS);
  };

  // Before the clean-up that writes notes still waiting, so that write keeps the text
  // and does not start the "saved" timer. Setup runs again after the development double mount.
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearSavedStatusTimer();
    };
  }, []);

  // Notes still waiting for their delay are written when the tab goes (the site closes, Create, another
  // tab or page) or shows another site: once, with the last text, to the site they were typed on.
  React.useEffect(() => () => {
    if (!debounceRef.current) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = null;
    const typed = latestRef.current;
    if (locationIdRef.current === locationId) {
      void persistRef.current(typed);
    } else if (typed !== baselineRef.current) {
      void writeNotes(locationId, typed).then(() => onSavedRef.current?.(typed, locationId), () => undefined);
    }
  }, [locationId]);

  const flushNotes = React.useCallback(async () => {
    if (!debounceRef.current) return;
    clearTimeout(debounceRef.current);
    debounceRef.current = null;
    await persistRef.current(latestRef.current);
  }, []);
  React.useEffect(() => {
    if (!notesFlushRef) return undefined;
    notesFlushRef.current = flushNotes;
    return () => { notesFlushRef.current = null; };
  }, [flushNotes, notesFlushRef]);
  // Waiting, on their way or refused: the notes on screen are not the ones stored.
  useUnloadGuard(() => !onNotesDraft && latestRef.current !== baselineRef.current, () => { void flushNotes(); });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <Box data-creation-description={canManage ? '' : undefined}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 1 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary' }}>
            {t('it:common.notes')}
          </Typography>
          {status === 'saving' && (
            <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{t('common:status.saving')}</Typography>
          )}
          {status === 'saved' && (
            <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary' }}>{t('common:status.saved')}</Typography>
          )}
          {status === 'error' && error && (
            <Typography sx={{ fontSize: 11, color: 'error.main' }}>{error}</Typography>
          )}
        </Box>
        <React.Suspense
          fallback={
            <Box
              sx={(theme) => ({
                minHeight: 154,
                maxWidth: 900,
                border: `1px solid ${theme.palette.kanap.border.default}`,
                borderRadius: '8px',
                bgcolor: theme.palette.kanap.bg.composer,
              })}
            />
          }
        >
          <MarkdownEditor
            value={notes}
            onChange={handleNotesChange}
            placeholder={t('it:workspace.location.overview.notesPlaceholder')}
            minRows={4}
            maxRows={14}
            disabled={!canManage}
            hideToolbarUntilFocus
            surface
          />
        </React.Suspense>
      </Box>

      {!onNotesDraft && (
        <>
          <Box ref={subItemsAnchorRef}>
            <LocationSubItemsTable
              locationId={locationId}
              canManage={canManage}
              onCountChange={onSubLocationsCountChange}
            />
          </Box>

          <Box>
            <EntityKnowledgePanel entityType="locations" entityId={locationId} canCreate={canManage} />
          </Box>
        </>
      )}
    </Box>
  );
}
