import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../../../api';
import { getApiErrorCode } from '../../../../utils/apiErrorMessage';
import type { Exploration, RoadmapResponse } from './types';
import { roadmapPath, useRoadmap, useRequestSearchKey } from './useRoadmap';

type Proposal = { roadmap: RoadmapResponse; input: Exploration; restart?: 'version' | 'comparison' };

function body({ settings, rank, removed, request, trialDeadline }: Exploration) {
  return { settings, ...(trialDeadline && { trialDeadline }), ...(request && { request }), ...(rank && { rank }), excludedProjectIds: removed.map((p) => p.id) };
}

export async function propose(input: Exploration | undefined, tz: string, signal?: AbortSignal, resume?: string): Promise<RoadmapResponse> {
  const payload = resume !== undefined ? { resume } : input ? body(input) : {};
  const response = await api.post<RoadmapResponse>(roadmapPath + '/propose', payload, { params: { tz, link: signal ? undefined : '1' }, signal });
  return response.data;
}

// A project outside the calculation (e.g. business effort switched off) keeps its place in
// the order. Forget ids that the answer no longer names, including newly masked projects.
function visibleInput(input: Exploration | undefined, roadmap: RoadmapResponse): Exploration {
  const accepted = new Set(roadmap.excludedProjectIds);
  const removed = input?.removed.filter((p) => accepted.has(p.id)) ?? [];
  const visible = roadmap.projects.flatMap((p) => p.id ? [p.id] : []);
  const named = new Set([
    ...roadmap.missing.excluded.map(({ project }) => project.ref && project.key),
    ...roadmap.onHold.map((p) => p.ref && p.key),
    ...accepted,
  ]);
  const slots = [...visible];
  input?.slots.forEach((id, i) => {
    if (named.has(id)) slots.splice(i, 0, id);
  });
  const readable = new Set(slots);
  const rank = input?.rank?.filter((id) => readable.has(id));
  return { settings: roadmap.settings, removed, rank, slots, request: input?.request, trialDeadline: input?.trialDeadline };
}

export function moveProject(roadmap: RoadmapResponse, input: Exploration, from: string, to: string) {
  const order = roadmap.projects.flatMap((p) => p.id ? [p.id] : []);
  const source = order.indexOf(from);
  const target = order.indexOf(to);
  if (source < 0 || target < 0 || source === target) return input;
  order.splice(source, 1);
  order.splice(target, 0, from);
  // Only the visible slots move. Keep the other projects for when they return.
  const moving = new Set(order);
  let next = 0;
  const rank = input.slots.map((id) => moving.has(id) ? order[next++] : id);
  return { ...input, rank, slots: rank };
}

export function lostAccess(error: unknown) {
  const refusal = error as { response?: { status?: number } } | undefined;
  return refusal?.response?.status === 403 || ['roadmap_request_unavailable', 'roadmap_simulation_unavailable'].includes(getApiErrorCode(refusal));
}

export function useExploration() {
  const client = useQueryClient();
  const opening = useRoadmap();
  const { queryKey, tz } = opening;
  const searchKey = useRequestSearchKey();
  function clearOpening() {
    // Participation can change while the simulation is open. Forget every search term.
    client.removeQueries({ queryKey: ['relation-add', searchKey] });
    void client.resetQueries({ queryKey, exact: true });
  }
  // TanStack observes the last gesture only. While it runs, and on failure, keep the last
  // successful board together with the exact input that produced it.
  const calculation = useMutation({
    gcTime: 0,
    onError: (error) => {
      if (lostAccess(error)) clearOpening();
    },
    mutationFn: async ({ input, previous, reference, resume }: {
      resume?: string;
      input?: Exploration;
      previous?: Proposal;
      reference?: RoadmapResponse;
    }): Promise<Proposal> => {
      // The reference from Compare can be the first answer to reveal a change of access.
      // Show only what it still names, and require a fresh proposal before doing anything else.
      const roadmap = reference ?? await propose(input, tz, undefined, resume);
      if (roadmap.resumed) {
        const restored = { ...roadmap.resumed, settings: roadmap.settings, removed: [], slots: roadmap.resumed.rank ?? [] };
        return { roadmap, input: visibleInput(restored, roadmap) };
      }
      const versionMoved = !!input && (previous ? previous.roadmap : opening.data)?.version?.number !== roadmap.version?.number;
      const restart = reference ? 'comparison' : versionMoved ? 'version' : undefined;
      return { roadmap, input: visibleInput(input, roadmap), restart };
    },
  });
  const shown = lostAccess(calculation.error) ? undefined : calculation.data ?? calculation.variables?.previous;
  const validation = useMutation({
    mutationFn: async ({ input, roadmap }: Proposal) => {
      const payload = {
        ...body(input),
        weekZero: roadmap.weekZero,
        basedOnVersion: roadmap.version?.number ?? null,
        proposal: roadmap.projects.map(({ id, start, end }) => ({ projectId: id, start, end })),
      };
      return (await api.post<RoadmapResponse>(roadmapPath + '/validate', payload, { params: { tz } })).data;
    },
    onSuccess: async (reopened) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, reopened);
      for (const key of ['portfolio-timeline', 'portfolio-project', 'portfolio-projects']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      calculation.reset();
    },
  });
  const refusal = getApiErrorCode(validation.error);
  const restart = shown?.restart ?? (refusal === 'roadmap_version_moved' ? 'version' : undefined);
  const conflict = !!restart || refusal === 'roadmap_week_moved' || refusal === 'roadmap_changed';
  const calculate = (input?: Exploration) => {
    validation.reset();
    calculation.mutate({ input, previous: shown });
  };
  return {
    opening, shown, calculate, validation, conflict, restart, tz,
    resume: (token: string) => {
      validation.reset();
      calculation.mutate({ resume: token });
    },
    outdated: (reference: RoadmapResponse) => calculation.mutate({ input: shown?.input, reference }),
    pending: calculation.isPending, failed: calculation.isError,
    requested: calculation.isPending ? calculation.variables.input : shown?.input,
    error: calculation.error ?? validation.error,
    retry: () => calculate(restart ? undefined : calculation.isError ? calculation.variables.input : shown?.input),
    back: () => {
      validation.reset();
      // A project the opening once named may now be masked. Hide that cache entry
      // before dropping the proposal, including while the new opening loads.
      clearOpening();
      calculation.reset();
    },
  };
}
