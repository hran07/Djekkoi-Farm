import React, { Profiler, ProfilerOnRenderCallback } from 'react';

interface ProbeStats {
  commits: number;
  totalMs: number;
  maxMs: number;
}

const probeMap = new Map<string, ProbeStats>();

const onRender: ProfilerOnRenderCallback = (id, _phase, actualDuration) => {
  if (!__DEV__) return;
  const prev = probeMap.get(id);
  if (prev) {
    prev.commits += 1;
    prev.totalMs += actualDuration;
    if (actualDuration > prev.maxMs) prev.maxMs = actualDuration;
  } else {
    probeMap.set(id, {
      commits: 1,
      totalMs: actualDuration,
      maxMs: actualDuration,
    });
  }
};

export interface RenderProbeProps {
  id: string;
  children: React.ReactNode;
}

export const RenderProbe: React.FC<RenderProbeProps> = ({ id, children }) => {
  if (!__DEV__) {
    return <>{children}</>;
  }
  return (
    <Profiler id={id} onRender={onRender}>
      {children}
    </Profiler>
  );
};

export interface RenderReportRow {
  id: string;
  commits: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
}

export function getRenderReport(): RenderReportRow[] {
  const rows: RenderReportRow[] = [];
  probeMap.forEach((stats, id) => {
    rows.push({
      id,
      commits: stats.commits,
      totalMs: Math.round(stats.totalMs * 100) / 100,
      avgMs: Math.round((stats.totalMs / stats.commits) * 100) / 100,
      maxMs: Math.round(stats.maxMs * 100) / 100,
    });
  });
  rows.sort((a, b) => b.commits - a.commits || b.totalMs - a.totalMs);
  return rows;
}

export function printRenderReport(label = 'RenderReport'): RenderReportRow[] {
  const rows = getRenderReport();
  if (__DEV__) {
    console.log(`[${label}] (${rows.length} probes)`);
    if (typeof console.table === 'function') {
      console.table(rows);
    } else {
      console.log(JSON.stringify(rows, null, 2));
    }
  }
  return rows;
}

export function resetRenderReport() {
  probeMap.clear();
}
