import type { FormFieldDescriptor } from "../detection/types";

export interface LearningChangeMetadata {
  id: string;
  fields: FormFieldDescriptor[];
  sensitive: boolean;
  valueDigest?: string;
}

export interface TrackedLearningChange extends LearningChangeMetadata {
  version: number;
}

export interface LearningTimerHost {
  setTimeout(handler: () => void, delayMs: number): number;
  clearTimeout(timerId: number): void;
}

export function isTrustedUserChange(
  isTrusted: boolean,
  intentTimestamp: number | undefined,
  now: number,
  maximumAgeMs: number,
): boolean {
  return (
    isTrusted &&
    intentTimestamp !== undefined &&
    now >= intentTimestamp &&
    now - intentTimestamp <= maximumAgeMs
  );
}

export function createDebouncedNotifier(
  callback: () => void,
  delayMs: number,
  timers: LearningTimerHost,
): { schedule(): void; cancel(): void } {
  let timerId: number | undefined;
  return {
    schedule() {
      if (timerId !== undefined) {
        timers.clearTimeout(timerId);
      }
      timerId = timers.setTimeout(() => {
        timerId = undefined;
        callback();
      }, delayMs);
    },
    cancel() {
      if (timerId !== undefined) {
        timers.clearTimeout(timerId);
        timerId = undefined;
      }
    },
  };
}

export function createLearningChangeTracker() {
  const pending = new Map<string, TrackedLearningChange>();
  const versions = new Map<string, number>();
  const dismissedDigests = new Set<string>();
  const handledDigests = new Set<string>();

  function record(change: LearningChangeMetadata): TrackedLearningChange | undefined {
    const version = (versions.get(change.id) ?? 0) + 1;
    versions.set(change.id, version);
    const digestKey =
      !change.sensitive && change.valueDigest
        ? `${change.id}:${change.valueDigest}`
        : undefined;
    if (digestKey && (dismissedDigests.has(digestKey) || handledDigests.has(digestKey))) {
      pending.delete(change.id);
      return undefined;
    }

    const tracked = { ...change, version };
    pending.set(change.id, tracked);
    return tracked;
  }

  function dismiss(change: TrackedLearningChange, reviewedValueDigest?: string): void {
    pending.delete(change.id);
    const digest = reviewedValueDigest ?? change.valueDigest;
    if (digest) {
      dismissedDigests.add(`${change.id}:${digest}`);
    }
  }

  function markHandled(change: TrackedLearningChange, reviewedValueDigest?: string): void {
    pending.delete(change.id);
    const digest = reviewedValueDigest ?? change.valueDigest;
    if (digest) {
      handledDigests.add(`${change.id}:${digest}`);
    }
  }

  function removeIfVersionMatches(id: string, version: number): boolean {
    if (pending.get(id)?.version !== version) {
      return false;
    }
    pending.delete(id);
    return true;
  }

  function isSuppressed(id: string, valueDigest: string): boolean {
    const key = `${id}:${valueDigest}`;
    return dismissedDigests.has(key) || handledDigests.has(key);
  }

  return {
    record,
    dismiss,
    markHandled,
    removeIfVersionMatches,
    isSuppressed,
    getPendingChanges: () => [...pending.values()],
    clear: () => pending.clear(),
    get size() {
      return pending.size;
    },
  };
}
