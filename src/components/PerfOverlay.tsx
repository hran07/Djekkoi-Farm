import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
} from 'react-native';
import { useFrameCallback, runOnJS } from 'react-native-reanimated';
import {
  getPerfSnapshot,
  markPerfBaseline,
  PerfSnapshot,
  recordUiFrame,
  resetPerfMonitor,
  setStressMultiplier,
  StressMultiplier,
  subscribePerf,
} from '@/lib/perfMonitor';
import { printRenderReport, resetRenderReport } from '@/lib/renderProfiler';

interface PerfOverlayProps {
  extraRows?: React.ReactNode;
}

const STRESS_OPTIONS: StressMultiplier[] = [1, 10, 30];

export const PerfOverlay: React.FC<PerfOverlayProps> = ({ extraRows }) => {
  const [snapshot, setSnapshot] = useState<PerfSnapshot>(() => getPerfSnapshot());
  const [hidden, setHidden] = useState(false);

  // Measure UI thread FPS via Reanimated frame callback
  const frameCallback = useFrameCallback((frameInfo) => {
    'worklet';
    runOnJS(recordUiFrame)(frameInfo.timeSincePreviousFrame);
  }, true);

  useEffect(() => {
    const unsub = subscribePerf(() => {
      setSnapshot(getPerfSnapshot());
    });
    return () => {
      unsub();
      frameCallback.setActive(false);
    };
  }, [frameCallback]);

  if (!__DEV__) return null;

  if (hidden) {
    return (
      <View style={styles.container} pointerEvents="box-none">
        <Pressable
          onLongPress={() => setHidden(false)}
          style={styles.hiddenPill}
        >
          <Text style={styles.hiddenText}>PERF (hold)</Text>
        </Pressable>
      </View>
    );
  }

  const cycleStress = () => {
    const idx = STRESS_OPTIONS.indexOf(snapshot.stressMultiplier);
    const next = STRESS_OPTIONS[(idx + 1) % STRESS_OPTIONS.length];
    setStressMultiplier(next);
  };

  const handleMarkBaseline = () => {
    markPerfBaseline(10);
  };

  const handleDumpReport = () => {
    printRenderReport('PerfOverlay');
  };

  const handleReset = () => {
    resetPerfMonitor();
    resetRenderReport();
  };

  return (
    <View style={styles.container} pointerEvents="box-none">
      <Pressable
        onLongPress={() => setHidden(true)}
        style={styles.panel}
      >
        <Text style={styles.title}>PERF MONITOR (hold to hide)</Text>
        <Text style={styles.row}>
          UI FPS: {snapshot.uiFps} | JS FPS: {snapshot.jsFps}
        </Text>
        <Text style={styles.row}>
          JS thread load (proxy CPU): {snapshot.jsBusyPct}%
        </Text>
        <Text style={styles.row}>
          JS Heap: {snapshot.jsHeapMb !== null ? `${snapshot.jsHeapMb} MB` : 'N/A'}
        </Text>
        {extraRows}
        {snapshot.baseline && (
          <Text style={styles.baseline}>
            Base UI {snapshot.baseline.uiFps.avg} | Busy {snapshot.baseline.jsBusyPct.avg}%
          </Text>
        )}
        <View style={styles.actions}>
          <TouchableOpacity style={styles.btn} onPress={handleMarkBaseline}>
            <Text style={styles.btnText}>Mark Baseline</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btn} onPress={handleDumpReport}>
            <Text style={styles.btnText}>Dump Report</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btn} onPress={handleReset}>
            <Text style={styles.btnText}>Reset</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.btn,
              snapshot.stressMultiplier > 1 && styles.btnActive,
            ]}
            onPress={cycleStress}
          >
            <Text style={styles.btnText}>x{snapshot.stressMultiplier}</Text>
          </TouchableOpacity>
        </View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 44,
    right: 8,
    zIndex: 9999,
    alignItems: 'flex-end',
  },
  panel: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
    minWidth: 215,
  },
  title: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  row: {
    color: '#F8FAFC',
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    marginBottom: 2,
  },
  baseline: {
    color: '#A3E635',
    fontSize: 10,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 6,
  },
  btn: {
    backgroundColor: 'rgba(51, 65, 85, 0.9)',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 6,
  },
  btnActive: {
    backgroundColor: '#B45309',
  },
  btnText: {
    color: '#F8FAFC',
    fontSize: 10,
    fontWeight: '600',
  },
  hiddenPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  hiddenText: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700',
  },
});
