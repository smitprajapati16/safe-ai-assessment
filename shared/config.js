export const APP_CONFIG = Object.freeze({
  defaultWindowDays: 7,
  locale: 'en-US',
  currency: 'USD',
  status: Object.freeze({
    minimumMatchedDays: 5,
    minimumRequestsPerWindow: 10_000,
    critical: Object.freeze({ p95Ratio: 2, p95DeltaMs: 150, errorRateRatio: 2, errorRateDeltaPp: 0.5 }),
    watch: Object.freeze({ p95Ratio: 1.3, p95DeltaMs: 50, errorRateRatio: 1.5, errorRateDeltaPp: 0.2 }),
    baselineDays: 14,
  }),
});
