import assert from "node:assert/strict";
import test from "node:test";
import {
  createDebouncedNotifier,
  createLearningChangeTracker,
  isTrustedUserChange,
} from "../src/learning/change-tracker.ts";

function fakeTimers() {
  let nextId = 0;
  const callbacks = new Map();
  return {
    timers: {
      setTimeout(callback) {
        const id = ++nextId;
        callbacks.set(id, callback);
        return id;
      },
      clearTimeout(id) {
        callbacks.delete(id);
      },
    },
    runAll() {
      const current = [...callbacks.values()];
      callbacks.clear();
      current.forEach((callback) => callback());
    },
    get size() {
      return callbacks.size;
    },
  };
}

function change(id, valueDigest, sensitive = false) {
  return {
    id,
    fields: [{ key: id }],
    sensitive,
    ...(valueDigest === undefined ? {} : { valueDigest }),
  };
}

test("only trusted, recent user interactions qualify as form changes", () => {
  assert.equal(isTrustedUserChange(false, 100, 200, 500), false);
  assert.equal(isTrustedUserChange(true, undefined, 200, 500), false);
  assert.equal(isTrustedUserChange(true, 100, 601, 500), false);
  assert.equal(isTrustedUserChange(true, 200, 201, 500), true);
});

test("groups repeated edits by field and debounces the notification", () => {
  const tracker = createLearningChangeTracker();
  const timers = fakeTimers();
  let notifications = 0;
  const notifier = createDebouncedNotifier(
    () => {
      notifications += 1;
    },
    900,
    timers.timers,
  );

  tracker.record(change("field-a", "one"));
  tracker.record(change("field-a", "two"));
  tracker.record(change("field-b", "three"));
  notifier.schedule();
  notifier.schedule();

  assert.equal(tracker.size, 2);
  assert.equal(tracker.getPendingChanges().find((item) => item.id === "field-a")?.valueDigest, "two");
  assert.equal(timers.size, 1);
  timers.runAll();
  assert.equal(notifications, 1);
});

test("dismissed values are not prompted again, while a changed value can be reviewed", () => {
  const tracker = createLearningChangeTracker();
  const first = tracker.record(change("field-a", "same-value"));
  tracker.dismiss(first);

  assert.equal(tracker.size, 0);
  assert.equal(tracker.record(change("field-a", "same-value")), undefined);
  assert.equal(tracker.size, 0);
  assert.ok(tracker.record(change("field-a", "new-value")));
  assert.equal(tracker.size, 1);
});

test("sensitive changes retain metadata only and are grouped until a new user edit", () => {
  const tracker = createLearningChangeTracker();
  const entry = tracker.record(change("sensitive-field", undefined, true));

  assert.ok(entry);
  assert.equal(Object.hasOwn(entry, "value"), false);
  tracker.dismiss(entry);
  assert.equal(tracker.size, 0);
  assert.equal(tracker.getPendingChanges().length, 0);

  const nextEdit = tracker.record(change("sensitive-field", undefined, true));
  assert.ok(nextEdit);
  assert.equal(nextEdit.version, entry.version + 1);
});
