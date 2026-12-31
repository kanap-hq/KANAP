import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useGuardedLeave } from '../../hooks/leaveGuard';
import type { WorkspaceKey } from '../navigation/workspaces';
import { readActiveStep, writeActiveStep, type ActiveStep } from './activeStep';
import { onboardingApi } from './onboardingApi';
import {
  STEP_ANGLE_PARAM, STEP_PARAM, listedSteps, stepHintKey, stepModules, stepScreen, stepTitleKey, type StepLocationState,
} from './onboardingPaths';
import { publishStepLineHeight } from './stepLineHeight';
import { ONBOARDING_QUERY_KEY, useOnboarding, useOnboardingActions } from './useOnboarding';
import { useOpenStep } from './useOpenStep';

/** While the hint waits for the object of its step, the state is read again this often. */
export const STEP_OBJECT_POLL_MS = 5000;

/** Under the `md` breakpoint the buttons go under the sentence, so that it keeps the width. */
const buttonsSx = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 1,
  flexShrink: 0,
  width: { xs: '100%', md: 'auto' },
} as const;

/** The address of a record without its tab: `/ops/budget/BL-7/overview` is `/ops/budget/BL-7`. */
const recordPathOf = (pathname: string) => pathname.split('/').slice(0, 4).join('/');

/**
 * The hint of a step opened from the first steps, a line of the page under the top bar: one
 * sentence says what to look at. On the example, opening the step marks it done; with your own
 * data, the object the step creates does, or "Done" for a step that creates none. It stays until
 * it is closed (`activeStep.ts`); once the step is done, it opens the next step, or the home page
 * at the end of the path. Outside the modules of its step (`stepModules`) it shrinks to the
 * step's title, with "Resume" back to its screen. Its moves to another screen ask a page with
 * unsaved edits first, as the top bar does.
 */
export default function StepHint({ workspace }: {
  /** The module the top bar shows for the address on screen (Layout); the home page is in none. */
  workspace: WorkspaceKey | 'home';
}) {
  const { t, i18n } = useTranslation('common');
  const location = useLocation();
  const navigate = useNavigate();
  const guardedLeave = useGuardedLeave();
  const { state } = useOnboarding();
  const { markDone } = useOnboardingActions();
  const openStep = useOpenStep();

  const paramKey = new URLSearchParams(location.search).get(STEP_PARAM);
  const [active, setActive] = React.useState<ActiveStep | null>(readActiveStep);
  const arrival = location.state as StepLocationState | null;
  const recordPath = recordPathOf(location.pathname);
  const arrivalRecord = arrival?.onboardingRecord;
  // A step opened from the first steps becomes the open one, with the record it opened: a change of
  // tab leaves the state of the first address behind.
  React.useEffect(() => {
    if (!paramKey) return;
    setActive((current) => {
      if (current?.key === paramKey && (!arrivalRecord || (current.record?.name === arrivalRecord && current.record.path === recordPath))) return current;
      const next: ActiveStep = arrivalRecord ? { key: paramKey, record: { name: arrivalRecord, path: recordPath } } : { key: paramKey };
      writeActiveStep(next);
      return next;
    });
  }, [arrivalRecord, paramKey, recordPath]);
  // The step that found no record to open. Kept here: a list writes its filters in its address as
  // it opens, and the state of the first address goes with it.
  const [emptyStep, setEmptyStep] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!paramKey || !arrival) return;
    if (arrival.onboardingEmpty) setEmptyStep(paramKey);
    else if (arrival.onboardingRecord) setEmptyStep(null);
  }, [arrival, paramKey]);
  const key = paramKey ?? active?.key ?? null;
  const found = key && state ? state.steps.find((candidate) => candidate.key === key) ?? null : null;
  const screen = found && state ? stepScreen(found.key, state.angle) : null;
  // The line stays on every screen until it is closed: a step leads out of its own address (from
  // the end of support to a technology and to the vulnerabilities, from a request to the project it
  // was converted into).
  const step = screen ? found : null;
  const discover = state?.mode === 'example';
  // The home tile already shows completion. Drop the last hint so it cannot return on the next visit.
  const finishedAtHome = workspace === 'home' && state?.completed && !paramKey;
  const shown = !!step && !!state && !finishedAtHome;
  React.useEffect(() => {
    if (!finishedAtHome || !active) return;
    writeActiveStep(null);
    setActive(null);
  }, [active, finishedAtHome]);

  // The object of the step may be created in a dialog, with no change of address.
  const waiting = !!step && step.automatic && !step.done_at;
  useQuery({
    queryKey: ONBOARDING_QUERY_KEY,
    queryFn: onboardingApi.get,
    enabled: waiting,
    refetchInterval: waiting ? STEP_OBJECT_POLL_MS : false,
  });

  const markedRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!step || !discover || step.done_at || markedRef.current === step.key) return;
    markedRef.current = step.key;
    markDone.mutate(step.key);
  }, [discover, markDone, step]);

  const close = React.useCallback(() => {
    writeActiveStep(null);
    setActive(null);
    if (!paramKey) return;
    const params = new URLSearchParams(location.search);
    params.delete(STEP_PARAM);
    params.delete(STEP_ANGLE_PARAM);
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
  }, [location.pathname, location.search, navigate, paramKey]);

  const finish = React.useCallback(() => {
    void guardedLeave(() => {
      writeActiveStep(null);
      setActive(null);
      navigate('/');
    });
  }, [guardedLeave, navigate]);

  // A record opened by its step is named in the hint while it is on screen, when the step has a sentence for it.
  const record = arrivalRecord ?? (active && active.key === key && active.record?.path === recordPath ? active.record.name : undefined);
  const emptyKey = step ? `onboarding.firstSteps.steps.${step.key}.hintEmpty` : '';
  const empty = !!step && emptyStep === step.key && i18n.exists(`common:${emptyKey}`);
  const recordKey = step ? `onboarding.firstSteps.steps.${step.key}.hintRecord` : '';
  const hint = step && state
    ? (record && i18n.exists(`common:${recordKey}`)
      ? t(recordKey, { record })
      : t(empty ? emptyKey : stepHintKey(step.key, state.angle)))
    : '';

  // Pages sized to the window take the line's height off theirs (`stepLineHeight.ts`). Measured
  // after layout, and again when the sentence wraps or the line shrinks; nothing once it closes.
  const lineRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const node = lineRef.current;
    if (!shown || !node) {
      publishStepLineHeight(0);
      return undefined;
    }
    const publish = () => publishStepLineHeight(node.getBoundingClientRect().height);
    publish();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish);
    observer?.observe(node);
    return () => {
      observer?.disconnect();
      publishStepLineHeight(0);
    };
  }, [shown]);

  if (!step || !state || !shown) return null;

  const title = t(stepTitleKey(step.key, state.angle));
  // Counted on the steps the first steps tile lists.
  const listed = listedSteps(state.steps);
  const rank = t('onboarding.firstSteps.line.rank', {
    rank: listed.findIndex((candidate) => candidate.key === step.key) + 1,
    total: listed.length,
  });
  const inModule = stepModules(step.key, state.angle).includes(workspace);
  const open = (stepKey: string) => { void guardedLeave(() => { void openStep(stepKey, state.angle); }); };

  return (
    // A line of the page, between the top bar and the side menu and page: it covers nothing. An
    // open drawer and a dialog stand in front of it, as in front of the page.
    <Box
      component="section"
      ref={lineRef}
      aria-label={title}
      sx={{
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        flexWrap: { xs: 'wrap', md: 'nowrap' },
        columnGap: 2,
        rowGap: 1,
        px: 2,
        py: 1,
        bgcolor: 'kanap.navChip.bg',
        borderBottom: 1,
        borderColor: 'kanap.border.default',
      }}
    >
      <Typography variant="body2" noWrap sx={{ flexShrink: 0, fontWeight: 500, color: 'text.primary' }}>
        {state.completed
          ? t('onboarding.firstSteps.end.title', { path: t(`onboarding.about.angles.${state.angle ?? 'none'}`) })
          : rank}
      </Typography>
      {inModule ? (
        <>
          <Typography variant="body2" sx={{ flex: '1 1 0', minWidth: 0, color: 'text.primary' }}>{hint}</Typography>
          <Box sx={buttonsSx}>
            {step.done_at && !discover ? (
              <CheckCircleIcon aria-hidden sx={{ fontSize: 18, color: 'success.main' }} />
            ) : null}
            {step.done_at ? (
              <>
                <Button variant="action" onClick={close}>{t('onboarding.firstSteps.gotIt')}</Button>
                {state.next_step ? (
                  <Button variant="action-primary" onClick={() => open(state.next_step!)}>
                    {t('onboarding.firstSteps.nextStep')}
                  </Button>
                ) : (
                  <Button variant="action-primary" onClick={finish}>{t('onboarding.firstSteps.finish')}</Button>
                )}
              </>
            ) : discover || step.automatic ? (
              <Button variant="action" onClick={close}>{t('onboarding.firstSteps.gotIt')}</Button>
            ) : (
              <>
                <Button variant="action" onClick={close}>{t('onboarding.firstSteps.later')}</Button>
                <Button
                  variant="action-primary"
                  disabled={markDone.isPending}
                  onClick={() => markDone.mutate(step.key)}
                >
                  {t('onboarding.firstSteps.done')}
                </Button>
              </>
            )}
          </Box>
        </>
      ) : (
        <>
          <Typography variant="body2" sx={{ flex: '1 1 0', minWidth: 0, color: 'text.primary' }}>{title}</Typography>
          <Box sx={buttonsSx}>
            <Button variant="action" onClick={() => open(step.key)}>
              {t('onboarding.firstSteps.line.resume')}
            </Button>
            <Tooltip title={t('onboarding.firstSteps.line.close')}>
              <IconButton size="small" aria-label={t('onboarding.firstSteps.line.close')} onClick={close} sx={{ color: 'text.secondary' }}>
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        </>
      )}
    </Box>
  );
}
