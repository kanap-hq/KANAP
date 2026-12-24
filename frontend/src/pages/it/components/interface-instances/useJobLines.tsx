import React from 'react';
import { useTranslation } from 'react-i18next';
import type { JobFields as Fields, JobInput } from '../../../../api/endpoints/interfaceChanges';
import type { Outcome } from '../interface-flow/useLiveSave';
import { jobInput, NO_JOB, runnerFields, type JobDraft } from './jobWrites';
import { placeOf } from './labels';
import { form } from './model';
import { JobRow } from './TreatmentFields';
import type { DiagramData, Edit, Job, Place } from './types';

/** One row of a list of jobs. */
export type JobLine = {
  /** Its rank in its flow: a job just written, or replaced, keeps the row and the cursor. */
  key: string;
  label: string;
  /** What it shows: none for the row to fill, several when flows drawn together each have a job of this name and place. */
  jobs: Job[];
  /** The other jobs of the list: never offered. */
  listed: string[];
  own: Place[];
  /** Other flows of the interface have it and stay as they are: another name or place makes a copy. */
  apart?: boolean;
  /** Puts another job in this place of the list, or none. */
  put: (job: JobInput | null) => Promise<Outcome>;
  /** No other name, place or job, and no removal. */
  locked?: boolean;
};
export type LineCommand = { line: string; wish: JobInput | Fields };

/**
 * The rows of jobs of a window. A name or a place changed gives the interface the job of that name and place: the server
 * says which one, or changes this one in place. `command` is the first change to write, for `useLiveSave`.
 */
export function useJobLines({ lines, environment, readOnly, onWrite }: {
  lines: JobLine[]; environment: string; readOnly: boolean; onWrite: (change: Edit) => Promise<Outcome>;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [drafts, setDrafts] = React.useState<ReadonlyMap<string, Partial<JobDraft>>>(new Map());
  const [typed, setTyped] = React.useState<string>();
  const forget = (key: string) => setDrafts((now) => new Map([...now].filter(([one]) => one !== key)));

  const wishOf = ({ key, jobs: [job] }: JobLine): LineCommand['wish'] | null => {
    const draft = drafts.get(key);
    if (!draft) return null;
    if (draft.id) return draft.id === job?.id ? null : { id: draft.id };
    if (!job) return jobInput({ ...NO_JOB, ...draft });
    const name = draft.name?.trim();
    const wish = {
      ...(name && name !== job.name && { name }),
      ...(draft.runner !== undefined && draft.runner?.id !== placeOf(t, job)?.id && runnerFields(draft.runner)),
    };
    return Object.keys(wish).length ? wish : null;
  };
  const [command = null] = readOnly ? [] : lines.flatMap((line): LineCommand[] => {
    const wish = wishOf(line);
    return wish ? [{ line: line.key, wish }] : [];
  });

  const send = async ({ line: key, wish }: LineCommand): Promise<Outcome> => {
    const line = lines.find((one) => one.key === key)!;
    const sent = drafts.get(key);
    let outcome: Outcome = 'saved';
    if (!line.jobs.length || 'id' in wish) outcome = await line.put(wish as JobInput);
    else if (line.apart) outcome = await line.put({ from: line.jobs[0].id, ...wish });
    else for (const job of line.jobs) {
      outcome = await onWrite({ operation: 'edit_job', job_id: job.id, change: { action: 'rename', fields: wish } });
      if (outcome !== 'saved') break;
    }
    // What was changed meanwhile stays, and goes next.
    if (outcome === 'saved') setDrafts((now) => (now.get(key) === sent ? new Map([...now].filter(([one]) => one !== key)) : now));
    if (outcome === 'dropped') forget(key);
    return outcome;
  };

  const row = (line: JobLine, index: number, { added, onRemove, onOpen }: { added?: boolean; onRemove?: () => void; onOpen: (job: string) => void }) => {
    const [job] = line.jobs;
    const { name = job?.name ?? '', runner = placeOf(t, job) } = drafts.get(line.key) ?? {};
    return (
      <JobRow key={line.key} label={lines.length > 1 ? `${index + 1}. ${line.label}` : line.label} name={name} value={runner} own={line.own}
        listed={line.listed} environment={environment} disabled={readOnly || line.locked} added={added} withheld={!runner && !!job?.runner_withheld}
        onTyped={(yes) => setTyped(yes ? line.key : undefined)}
        onChange={(change) => setDrafts((was) => new Map(was).set(line.key, { ...was.get(line.key), id: undefined, ...change }))}
        onRemove={readOnly || line.locked ? undefined : onRemove} onOpen={job && (() => onOpen(job.id))} />
    );
  };
  return {
    command, send, row,
    /** The row to fill has its name: one more can follow. */
    named: ({ key }: JobLine) => typed === key || !!drafts.get(key)?.name,
    reset: () => { setDrafts(new Map()); setTyped(undefined); },
  };
}

/**
 * The label of a row: how many flows have the job, when it is more than one. `job`: a new name or place reaches every flow of
 * the interface that has it, those of the other instances too.
 */
export const useJobLabel = (data: DiagramData) => {
  const { t } = useTranslation('it');
  return (count: number, job?: string) => {
    const having = job ? data.instances.flatMap((row) => row.usages).filter((usage) => usage.job_ids?.includes(job)).length : 0;
    const flows = Math.max(count, having);
    return flows > 1 ? t(form + 'jobShared', { count: flows }) : t(form + 'job');
  };
};
