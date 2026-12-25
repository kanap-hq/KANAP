import React from 'react';
import { Link, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../../auth/AuthContext';
import { useNotify } from '../../../../components/notify/NotifyProvider';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import JobDialog from '../interface-instances/JobDialog';
import { jobWhere } from '../interface-instances/labels';
import type { Job } from '../interface-instances/types';
import { useInstanceEditor } from '../interface-instances/useInstanceEditor';
import { PATH_BLOCKERS } from '../interface-instances/useInstanceGestures';
import { useTreatmentChange } from '../interface-instances/useTreatmentChange';
import { FlowLines } from './MapFlows';
import type { FlowMapInterface } from './flowMap';
import { mappingHref, mergeFlows } from './targetMap';

/** A job of a panel: its name opens its window over the map. */
export function JobLink({ name, onOpen }: { name: string; onOpen: () => void }) {
  return <Link component="button" type="button" underline="hover" onClick={onOpen}
    sx={{ font: 'inherit', textAlign: 'left', verticalAlign: 'baseline', overflowWrap: 'anywhere' }}>{name}</Link>;
}

/** What an interface carries, and the jobs that run it, each with its place. */
export function InterfaceContents({ intf, group, onOpenJob }: { intf: FlowMapInterface; group?: string[]; onOpenJob: (job: string) => void }) {
  const { t } = useTranslation(['it', 'common']);
  const read = useInstanceEditor(intf.id);
  const flow = mergeFlows(intf.flows);
  const where = (job: Job) => jobWhere(t, job, [...new Set((read.data?.instances ?? []).flatMap((row) =>
    row.usages.filter((usage) => usage.job_ids?.includes(job.id)).map((usage) => usage.environment)))]);
  return (
    <>
      {/* The map names the messages its flows send. The interface may hold others, still to link. */}
      <FlowLines intf={intf} flow={{ ...flow, messages: read.data?.messages?.items ?? flow.messages }} group={group} />
      {read.isError && <Typography variant="body2" color="error">{getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))}</Typography>}
      {!!read.data?.jobs.length && (
        <Stack spacing={0.25}>
          <Typography variant="body2">{t('pages.interfaceMap.flows.jobs')}</Typography>
          {read.data.jobs.map((job) => (
            <Typography key={job.id} variant="body2" sx={{ pl: 1 }}>
              <JobLink name={job.name} onOpen={() => onOpenJob(job.id)} />{where(job) && ` · ${where(job)}`}
            </Typography>
          ))}
        </Stack>
      )}
    </>
  );
}

/** The window of a job, opened over the map. The map reads again what a change may have moved once the window closes. */
export function JobWindow({ intf, jobId, onClose }: { intf: { id: string; interface_reference?: string | null }; jobId: string; onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const { hasLevel } = useAuth();
  const notify = useNotify();
  const client = useQueryClient();
  const read = useInstanceEditor(intf.id);
  const changed = React.useRef(false);
  const editor = useTreatmentChange(read.data, () => undefined, PATH_BLOCKERS, async () => {
    changed.current = true;
    await read.refetch();
  });
  const close = () => {
    if (changed.current) void client.invalidateQueries({ queryKey: ['interface-map'] });
    onClose();
  };
  const job = read.data?.jobs.find((one) => one.id === jobId);
  // Gone since the map was read, or a read that failed: said, and nothing opens.
  const problem = job || read.isFetching ? null : read.isError ? getApiErrorMessage(read.error, t, t('messages.loadInterfaceFailed'))
    : t('workspace.interface.instances.changedMeanwhile');
  const end = React.useRef(close);
  React.useEffect(() => { end.current = close; });
  React.useEffect(() => {
    if (!problem) return;
    notify({ message: problem, tone: 'info' });
    changed.current = true;
    end.current();
  }, [problem, notify]);
  if (!read.data || !job) return null;
  return (
    <>
      <JobDialog data={read.data} job={job} readOnly={!hasLevel('applications', 'member')} onWrite={editor.write} onClose={close}
        onMapping={(message) => window.open(mappingHref(intf, message), '_blank', 'noopener')} />
      {editor.dialog}
    </>
  );
}
