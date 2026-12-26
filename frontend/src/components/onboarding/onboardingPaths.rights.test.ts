import { describe, expect, it } from 'vitest';
import type { OnboardingState } from './onboardingApi';
import { stepsWithinRights } from './onboardingPaths';

const state = (keys: string[], done: string[] = [], angle = 'portfolio') => ({
  angle, mode: 'example', completed: false, next_step: keys.find((key) => !done.includes(key)) ?? null,
  steps: keys.map((key) => ({ key, done_at: done.includes(key) ? '2026-12-01T08:00:00.000Z' : null })),
}) as unknown as OnboardingState;

const PORTFOLIO = ['portfolio_request', 'portfolio_project', 'portfolio_tasks', 'portfolio_time', 'portfolio_import'];

describe('stepsWithinRights', () => {
  it('gives the path as it is to a person with every right', () => {
    const all = state(PORTFOLIO);
    expect(stepsWithinRights(all, () => true)).toBe(all);
  });

  it('leaves out what the person cannot open, and ends the path on the steps left', () => {
    const contributor = (resource: string, level: string) => resource !== 'portfolio_reports' && level !== 'admin';
    const left = stepsWithinRights(state(PORTFOLIO, ['portfolio_request', 'portfolio_project']), contributor);
    expect(left.steps.map((step) => step.key)).toEqual(['portfolio_request', 'portfolio_project', 'portfolio_tasks']);
    expect(left.next_step).toBe('portfolio_tasks');
    expect(left.completed).toBe(false);
    const over = stepsWithinRights(state(PORTFOLIO, ['portfolio_request', 'portfolio_project', 'portfolio_tasks']), contributor);
    expect(over.next_step).toBeNull();
    expect(over.completed).toBe(true);
  });

  it('is never complete with no step at all', () => {
    const none = stepsWithinRights(state(PORTFOLIO), () => false);
    expect(none.steps).toEqual([]);
    expect(none.completed).toBe(false);
  });

  it('keeps the invitation for who administers users, and the own profile for everyone on the portfolio path', () => {
    const reader = (_resource: string, level: string) => level === 'reader';
    expect(stepsWithinRights(state(['own_invite'], [], 'budget'), reader).steps).toEqual([]);
    expect(stepsWithinRights(state(['own_invite']), reader).steps).toHaveLength(1);
  });
});
