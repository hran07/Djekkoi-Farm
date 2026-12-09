export type StressMultiplier = 1 | 10 | 30;

export interface PerfSample {
  timestamp: number;
  uiFps: number;
  jsFps: number;
  jsBusyPct: number;
  jsHeapMb: number | null;
}

export interface MetricSummary {
  avg: number;
  min: number;
  max: number;
}

export interface PerfSummary {
  windowSeconds: number;
  sampleCount: number;
  uiFps: MetricSummary;
  jsFps: MetricSummary;
  jsBusyPct: MetricSummary;
  jsHeapMb: MetricSummary | null;
}

export interface PerfSnapshot {
  uiFps: number;
  jsFps: number;
  jsBusyPct: number;
  jsHeapMb: number | null;
  stressMultiplier: StressMultiplier;
  baseline: PerfSummary | null;
}

const MAX_SAMPLES = 120; // ~2 minutes at 1s/sample
const DRIFT_INTERVAL_MS = 250;

let samples: PerfSample[] = [];
let listeners = new Set<() => void>();

let currentUiFps = 0;
let currentJsFps = 0;
let currentJsBusyPct = 0;
let currentJsHeapMb: number | null = null;
let stressMultiplier: StressMultiplier = 1;
let savedBaseline: PerfSummary | null = null;

// Accumulators for 1s window
let uiFrameCount = 0;
let uiFrameTimeSum = 0;
let jsFrameCount = 0;
let driftSum = 0;
let driftTicks = 0;

let rafId: number | null = null;
let driftTimerId: ReturnType<typeof setInterval> | null = null;
let sampleTimerId: ReturnType<typeof setInterval> | null = null;
let activeSubscribers = 0;

function readHermesHeapMb(): number | null {
  try {
    const hermes = (globalThis as Record<string, unknown>).HermesInternal as
      | { getInstrumentedStats?: () => Record<string, number> }
      | undefined;
    const stats = hermes?.getInstrumentedStats?.();
    if (!stats) return null;
    const bytes = stats.js_heapSize ?? stats.js_allocatedBytes;
    if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return null;
    return Math.round((bytes / (1024 * 1024)) * 10) / 10;
  } catch {
    return null;
  }
}

function notify() {
  listeners.forEach((cb) => cb());
}

function startLoops() {
  if (!__DEV__) return;
  if (rafId !== null || driftTimerId !== null || sampleTimerId !== null) return;

  // JS FPS via requestAnimationFrame
  const onRaf = () => {
    jsFrameCount += 1;
    rafId = requestAnimationFrame(onRaf);
  };
  rafId = requestAnimationFrame(onRaf);

  // JS thread load (proxy CPU) via 250ms setInterval drift
  let lastTick = Date.now();
  driftTimerId = setInterval(() => {
    const now = Date.now();
    const elapsed = now - lastTick;
    lastTick = now;
    const drift = Math.max(0, elapsed - DRIFT_INTERVAL_MS);
    const pct = Math.min(100, (drift / DRIFT_INTERVAL_MS) * 100);
    driftSum += pct;
    driftTicks += 1;
  }, DRIFT_INTERVAL_MS);

  // Aggregate & emit snapshot at most 1x/sec
  sampleTimerId = setInterval(() => {
    currentUiFps =
      uiFrameCount > 0 && uiFrameTimeSum > 0
        ? Math.min(120, Math.round((uiFrameCount * 1000) / uiFrameTimeSum))
        : 0;
    currentJsFps = Math.min(120, jsFrameCount);
    currentJsBusyPct =
      driftTicks > 0 ? Math.round((driftSum / driftTicks) * 10) / 10 : 0;
    currentJsHeapMb = readHermesHeapMb();

    uiFrameCount = 0;
    uiFrameTimeSum = 0;
    jsFrameCount = 0;
    driftSum = 0;
    driftTicks = 0;

    samples.push({
      timestamp: Date.now(),
      uiFps: currentUiFps,
      jsFps: currentJsFps,
      jsBusyPct: currentJsBusyPct,
      jsHeapMb: currentJsHeapMb,
    });
    if (samples.length > MAX_SAMPLES) {
      samples = samples.slice(samples.length - MAX_SAMPLES);
    }

    notify();
  }, 1000);
}

function stopLoops() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (driftTimerId !== null) {
    clearInterval(driftTimerId);
    driftTimerId = null;
  }
  if (sampleTimerId !== null) {
    clearInterval(sampleTimerId);
    sampleTimerId = null;
  }
}

export function recordUiFrame(timeSincePreviousFrameMs: number | null) {
  if (!__DEV__) return;
  if (
    typeof timeSincePreviousFrameMs === 'number' &&
    timeSincePreviousFrameMs > 0 &&
    timeSincePreviousFrameMs < 1000
  ) {
    uiFrameCount += 1;
    uiFrameTimeSum += timeSincePreviousFrameMs;
  }
}

export function subscribePerf(cb: () => void): () => void {
  listeners.add(cb);
  activeSubscribers += 1;
  if (activeSubscribers === 1) {
    startLoops();
  }
  return () => {
    listeners.delete(cb);
    activeSubscribers = Math.max(0, activeSubscribers - 1);
    if (activeSubscribers === 0) {
      stopLoops();
    }
  };
}

export function getPerfSnapshot(): PerfSnapshot {
  return {
    uiFps: currentUiFps,
    jsFps: currentJsFps,
    jsBusyPct: currentJsBusyPct,
    jsHeapMb: currentJsHeapMb,
    stressMultiplier,
    baseline: savedBaseline,
  };
}

function summarize(values: number[]): MetricSummary {
  if (values.length === 0) return { avg: 0, min: 0, max: 0 };
  let sum = 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    avg: Math.round((sum / values.length) * 10) / 10,
    min: Math.round(min * 10) / 10,
    max: Math.round(max * 10) / 10,
  };
}

export function getPerfSummary(windowSeconds = 10): PerfSummary {
  const cutoff = Date.now() - windowSeconds * 1000;
  const recent = samples.filter((s) => s.timestamp >= cutoff);
  const heapValues = recent
    .map((s) => s.jsHeapMb)
    .filter((v): v is number => v !== null);

  return {
    windowSeconds,
    sampleCount: recent.length,
    uiFps: summarize(recent.map((s) => s.uiFps)),
    jsFps: summarize(recent.map((s) => s.jsFps)),
    jsBusyPct: summarize(recent.map((s) => s.jsBusyPct)),
    jsHeapMb: heapValues.length > 0 ? summarize(heapValues) : null,
  };
}

export function markPerfBaseline(windowSeconds = 10): PerfSummary {
  const summary = getPerfSummary(windowSeconds);
  savedBaseline = summary;
  if (__DEV__) {
    console.log('[PerfMonitor] Baseline marked:', JSON.stringify(summary, null, 2));
  }
  notify();
  return summary;
}

export function resetPerfMonitor() {
  samples = [];
  uiFrameCount = 0;
  uiFrameTimeSum = 0;
  jsFrameCount = 0;
  driftSum = 0;
  driftTicks = 0;
  currentUiFps = 0;
  currentJsFps = 0;
  currentJsBusyPct = 0;
  currentJsHeapMb = readHermesHeapMb();
  savedBaseline = null;
  notify();
}

export function setStressMultiplier(next: StressMultiplier) {
  stressMultiplier = next;
  notify();
}

export function getStressMultiplier(): StressMultiplier {
  return stressMultiplier;
}
