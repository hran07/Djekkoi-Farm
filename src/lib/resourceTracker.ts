export type ResourceKind = 'listener' | 'subscription' | 'timer' | 'request';

export interface ResourceSnapshot {
  total: number;
  byKind: Record<string, number>;
  byLabel: Record<string, number>;
}

type ResourceSubscriber = (snapshot: ResourceSnapshot) => void;

const EMPTY_SNAPSHOT: ResourceSnapshot = {
  total: 0,
  byKind: {},
  byLabel: {},
};

let total = 0;
const byKind: Record<string, number> = {};
const byLabel: Record<string, number> = {};
const subscribers = new Set<ResourceSubscriber>();

function buildSnapshot(): ResourceSnapshot {
  return {
    total,
    byKind: { ...byKind },
    byLabel: { ...byLabel },
  };
}

function notifySubscribers(): void {
  if (subscribers.size === 0) return;
  const snapshot = buildSnapshot();
  Array.from(subscribers).forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Ignore subscriber errors to keep resource tracking resilient
    }
  });
}

function decrementCount(map: Record<string, number>, key: string): void {
  const current = map[key];
  if (current === undefined) return;
  if (current <= 1) {
    delete map[key];
  } else {
    map[key] = current - 1;
  }
}

export function trackResource(kind: ResourceKind, label: string): () => void {
  if (!__DEV__) {
    return () => {};
  }

  total += 1;
  byKind[kind] = (byKind[kind] ?? 0) + 1;
  byLabel[label] = (byLabel[label] ?? 0) + 1;

  console.log(`[resource] + ${kind}:${label} active=${total}`);
  notifySubscribers();

  let released = false;
  return () => {
    if (released) return;
    released = true;

    total = Math.max(0, total - 1);
    decrementCount(byKind, kind);
    decrementCount(byLabel, label);

    console.log(`[resource] - ${kind}:${label} active=${total}`);
    notifySubscribers();
  };
}

export function getResourceSnapshot(): ResourceSnapshot {
  if (!__DEV__) {
    return {
      total: EMPTY_SNAPSHOT.total,
      byKind: {},
      byLabel: {},
    };
  }
  return buildSnapshot();
}

export function subscribeResourceSnapshot(cb: ResourceSubscriber): () => void {
  if (!__DEV__) {
    return () => {};
  }
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}
