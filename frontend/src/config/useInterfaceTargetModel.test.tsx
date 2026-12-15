import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const features = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock('./FeaturesContext', () => ({ useFeatures: () => features.value }));

import { useInterfaceTargetModel } from './useInterfaceTargetModel';

const read = (value: unknown) => {
  features.value = value;
  return renderHook(() => useInterfaceTargetModel()).result.current;
};

describe('useInterfaceTargetModel', () => {
  it('is off while the configuration loads, even announced', () => {
    expect(read({ isLoading: true, config: { features: { interfaceTargetModel: true } } })).toBe(false);
  });

  it('is off by default', () => {
    expect(read({ isLoading: false, config: { features: { interfaceTargetModel: false } } })).toBe(false);
    expect(read({ isLoading: false, config: { features: {} } })).toBe(false);
  });

  it('is on when the server announces the model', () => {
    expect(read({ isLoading: false, config: { features: { interfaceTargetModel: true } } })).toBe(true);
  });
});
