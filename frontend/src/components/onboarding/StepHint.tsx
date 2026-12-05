import React from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { workspaceOfPath } from '../navigation/workspaces';
import { readActiveStep, writeActiveStep, type ActiveStep } from './activeStep';
import { onboardingApi } from './onboardingApi';
import {
  STEP_ANGLE_PARAM, STEP_PARAM, stepHintKey, stepModules, stepScreen, stepTitleKey, type StepLocationState,
} from './onboardingPaths';
import { publishStepLineHeight } from './stepLineHeight';
import { ONBOARDING_QUERY_KEY, useOnboarding, useOnboardingActions } from './useOnboarding';
import { useOpenStep } from './useOpenStep';

/** While the hint waits for the object of its step, the state is read again this often. */
export const STEP_OBJECT_POLL_MS = 5000;

/** Under 600 px the buttons go under the sentence. */
const buttonsSx = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 1,
  flexShrink: 0,
  width: { xs: '100%', sm: 'auto' },
} as const;

/**
 * The hint of a step opened from the first steps, a line of the page under the top bar: one
 * sentence says what to look at. On the example, opening the step marks it done; with your own
 * data, the object the step creates does, or "Done" for a step that creates none. It stays until
 * it is closed (`activeStep.ts`); once the step is done, it opens the next step, or the home page
 * at the end of the path. Outside the modules of its step (`stepModules`) it shrinks to the
 * step's title, with "Resume" back to its screen.
 */
export default function StepHint() {
  const { t, i18n } = useTranslation('common');
  const location = useLocation();
  const navigate = useNavigate();
  const { state } = useOnboarding();
  const { markDone } = useOnboardingActions();
  const openStep = useOpenStep();

  const paramKey = new URLSearchParams(location.search).get(STEP_PARAM);
  const [active, setActive] = React.useState<ActiveStep | null>(readActiveStep);
  // A step opened from the first steps becomes the open one.
  React.useEffect(() => {
    if (!paramKey) return;
    setActive((current) => {
      if (current?.key === paramKey) return current;
      const next = { key: paramKey };
      writeActiveStep(next);
      return next;
    });
  }, [paramKey]);
  const key = paramKey ?? active?.key ?? null;
  const found = key && state ? state.steps.find((candidate) => candidate.key === key) ?? null : null;
  const screen = found && state ? stepScreen(found.key, state.angle) : null;
  // The line stays on every screen until it is closed: a step leads out of its own address (from
  // the end of support to a technology and to the vulnerabilities, from a request to the project it
  // was converted into).
  const step = screen ? found : null;
  const discover = state?.mode === 'example';
  const shown = !!step && !!state;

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
    writeActiveStep(null);
    setActive(null);
    navigate('/');
  }, [navigate]);

  // A record opened by its step is named in the hint, when the step has a sentence for it.
  const record = step ? (location.state as StepLocationState | null)?.onboardingRecord : undefined;
  const recordKey = step ? `onboarding.firstSteps.steps.${step.key}.hintRecord` : '';
  const hint = step && state
    ? (record && i18n.exists(`common:${recordKey}`)
      ? t(recordKey, { record })
      : t(stepHintKey(step.key, state.angle)))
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

  if (!step || !state) return null;

  const title = t(stepTitleKey(step.key, state.angle));
  const rank = t('onboarding.firstSteps.line.rank', {
    rank: state.steps.findIndex((candidate) => candidate.key === step.key) + 1,
    total: state.steps.length,
  });
  // The module of the top bar for the address shown; the home page belongs to none.
  const inModule = stepModules(step.key, state.angle).includes(workspaceOfPath(location.pathname));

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
        flexWrap: { xs: 'wrap', sm: 'nowrap' },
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
        {rank}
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
                  <Button variant="action-primary" onClick={() => { void openStep(state.next_step!, state.angle); }}>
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
            <Button variant="action" onClick={() => { void openStep(step.key, state.angle); }}>
              {t('onboarding.firstSteps.line.resume')}
            </Button>
            <IconButton size="small" aria-label={t('onboarding.firstSteps.line.close')} onClick={close} sx={{ color: 'text.secondary' }}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        </>
      )}
    </Box>
  );
}
