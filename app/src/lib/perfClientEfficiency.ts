import { PERF_CLIENT_EFFICIENCY_FLAG, isFeatureOn } from './featureFlagModel';

let enabled = true;

export function isPerfClientEfficiencyEnabled(): boolean {
  return enabled;
}

export function setPerfClientEfficiencyFromFeatures(features: Record<string, unknown>): void {
  enabled = isFeatureOn(features, PERF_CLIENT_EFFICIENCY_FLAG);
}

export function setPerfClientEfficiencyEnabledForTests(value: boolean): void {
  enabled = value;
}
