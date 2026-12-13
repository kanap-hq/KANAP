import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import useAutosave from '../../../hooks/useAutosave';
import type { ScoringEditorHandle } from './ScoringEditor';

/** Each score POST replaces all answers. Queue the latest set, even while the preceding one is saving. */
export function useScoringAutosave(
  family: 'portfolio-request' | 'portfolio-project',
  id: string,
  readOnly: boolean,
  setForm: React.Dispatch<React.SetStateAction<any>>,
) {
  const client = useQueryClient();
  const scoringEditorRef = useRef<ScoringEditorHandle>(null);
  const [scoringDirty, setDirty] = useState(false);
  const revision = useRef(0);
  const { schedule, flush, discard, isSaving } = useAutosave({ delay: 900 });

  const resetScoring = useCallback(() => {
    revision.current++;
    discard();
    setDirty(false);
    scoringEditorRef.current?.reset();
  }, [discard]);

  useLayoutEffect(() => {
    if (readOnly) resetScoring();
    return () => { revision.current++; };
  }, [readOnly, resetScoring]);

  const onDirtyChange = (dirty: boolean) => {
    setDirty(dirty);
    if (!dirty || readOnly) return;
    const edit = ++revision.current;
    // A reply may belong to a superseded edit, a discarded draft or a previous record.
    const current = () => revision.current === edit && scoringEditorRef.current !== null;
    schedule(async () => {
      if (current()) await scoringEditorRef.current?.save(current);
    });
  };

  const onScoreChange = (priority_score: number | null) => {
    const editor = scoringEditorRef.current;
    if (!editor) return;
    const patch = { ...editor.getSnapshot(), priority_score };
    setForm((prev: any) => ({ ...prev, ...patch }));
    client.setQueriesData({ queryKey: [family, id] }, (old: any) => old ? { ...old, ...patch } : old);
    void client.invalidateQueries({ queryKey: [family + 's'] });
  };

  const flushScoring = async () => {
    if (!scoringEditorRef.current?.isDirty()) return true;
    if (readOnly) return false;
    // A previous failure can leave a draft with no scheduled save. Retry on an explicit save.
    if (!isSaving()) onDirtyChange(true);
    return flush();
  };

  return { scoringDirty, resetScoring, flushScoring, editorProps: { scoringEditorRef, onDirtyChange, onScoreChange, readOnly } };
}
