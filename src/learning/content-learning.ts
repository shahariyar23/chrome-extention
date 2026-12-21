import type { FormDetectionResult, FormFieldDescriptor } from "../detection/types";
import type { FormDetector } from "../detection/form-detector";
import { createFieldSignature } from "../matching/field-signatures.ts";
import {
  createDebouncedNotifier,
  createLearningChangeTracker,
  isTrustedUserChange,
  type TrackedLearningChange,
} from "./change-tracker.ts";
import {
  isProfileLearningResponse,
  type ProfileLearningPreviewMessage,
  type ProfileLearningSaveMessage,
} from "../shared/messages.ts";
import {
  getActionableLearningItems,
  type LearningFieldInput,
  type LearningPreview,
} from "./profile-learning";

const CONTROL_SELECTOR = "input, textarea, select";
const INPUT_INTENT_TIMEOUT_MS = 5_000;
const NOTIFICATION_DEBOUNCE_MS = 900;
const MAX_LEARNING_VALUE_LENGTH = 5_000;
const RESTRICTED_FIELD_PATTERN =
  /captcha|recaptcha|hcaptcha|turnstile|challenge.?response|password|passphrase|otp|one.?time|verification|authentication|auth|token|secret|mfa|payment|credit.?card|debit.?card|card.?number|cvv|cvc|bank.?account|routing.?number|security.?code|csrf|xsrf|session|login|user.?name|submit|declaration|consent|terms.?and.?conditions|api.?key|private.?key|credential|ক্যাপচা|ওটিপি/iu;
const SENSITIVE_FIELD_PATTERN =
  /\b(?:nid|national[\s_-]*(?:id|identity|identification)|identity[\s_-]*(?:no|number|id)|identification[\s_-]*(?:no|number)|birth[\s_-]*(?:registration|certificate)|passport(?:[\s_-]*(?:no|number))?|date[\s_-]*of[\s_-]*birth|birth[\s_-]*date|dob)\b|জাতীয় পরিচয়|জাতীয় পরিচয়|জন্ম নিবন্ধন|পাসপোর্ট|জন্ম তারিখ/iu;

interface UserIntent {
  timestamp: number;
}

interface CaptureOptions {
  document: Document;
  detector: FormDetector;
  initialResult: FormDetectionResult;
}

export function startProfileLearningCapture({
  document,
  detector,
  initialResult,
}: CaptureOptions): { updateFields(result: FormDetectionResult): void; dispose(): void } {
  const view = document.defaultView;
  if (!view) {
    return { updateFields: () => undefined, dispose: () => undefined };
  }
  const pageWindow = view;

  const intents = new WeakMap<Element, UserIntent>();
  const tracker = createLearningChangeTracker();
  const selectedSensitive = new Set<string>();
  const selectedConflicts = new Set<string>();
  let elementsByKey = new WeakMap<Element, FormFieldDescriptor>();
  let latestFormFields: FormFieldDescriptor[] = [];
  let panel: PanelController | undefined;
  let panelState: "hidden" | "notice" | "preview" | "saving" = "hidden";
  let preview: LearningPreview | undefined;
  let disposed = false;
  const notifier = createDebouncedNotifier(
    () => {
      void prepareNotification();
    },
    NOTIFICATION_DEBOUNCE_MS,
    {
      setTimeout: (handler, delayMs) => pageWindow.setTimeout(handler, delayMs),
      clearTimeout: (timerId) => pageWindow.clearTimeout(timerId),
    },
  );

  function updateFields(result: FormDetectionResult): void {
    latestFormFields = result.fields.map(sanitizeDescriptor);
    elementsByKey = new WeakMap<Element, FormFieldDescriptor>();
    for (const field of result.fields) {
      const element = detector.getElement(field.key);
      if (element && isCaptureEligible(field)) {
        elementsByKey.set(element, sanitizeDescriptor(field));
      }
    }
  }

  function markIntent(event: Event): void {
    if (!event.isTrusted) {
      return;
    }
    const target = getControlTarget(event, document);
    const descriptor = target ? elementsByKey.get(target) : undefined;
    if (
      !target ||
      !descriptor ||
      ((event.type === "pointerdown" || event.type === "keydown") &&
        !isUserInitiatedControl(descriptor))
    ) {
      return;
    }
    intents.set(target, { timestamp: Date.now() });
  }

  function captureChange(event: Event): void {
    if (!event.isTrusted || disposed) {
      return;
    }
    const target = event.target;
    if (!(target instanceof pageWindow.HTMLElement) || !isCaptureEligibleNow(target)) {
      return;
    }
    const descriptor = elementsByKey.get(target);
    if (!descriptor || !isCaptureEligible(descriptor)) {
      return;
    }
    const expectedEvent = isChoiceControl(descriptor) ? "change" : "input";
    if (event.type !== expectedEvent) {
      return;
    }
    const intent = intents.get(target);
    if (
      !isTrustedUserChange(
        event.isTrusted,
        intent?.timestamp,
        Date.now(),
        INPUT_INTENT_TIMEOUT_MS,
      )
    ) {
      return;
    }

    const fieldGroup = getFieldGroup(descriptor, latestFormFields);
    const id = createFieldSignature(fieldGroup);
    const sensitive = isSensitiveField(fieldGroup);
    if (panelState === "preview") {
      preview = undefined;
      selectedSensitive.clear();
      selectedConflicts.clear();
      panelState = "notice";
    }
    if (sensitive) {
      if (event instanceof pageWindow.InputEvent && event.inputType.startsWith("delete")) {
        return;
      }
      tracker.record({ id, fields: fieldGroup, sensitive });
    } else {
      tracker.record({ id, fields: fieldGroup, sensitive: false });
    }

    scheduleNotice();
  }

  function scheduleNotice(): void {
    notifier.schedule();
  }

  async function onReview(): Promise<void> {
    if (tracker.size === 0 || panelState === "saving") {
      return;
    }
    panelState = "preview";
    panel?.showLoading("Reviewing changed fields...");
    try {
      if (!preview) {
        preview = await preparePreview();
      }
      if (preview && panelState === "preview") {
        renderPreview();
      }
    } catch (error) {
      panelState = "notice";
      panel?.showError(getSafeError(error), tracker.size, onReview, onDismiss);
    }
  }

  async function prepareNotification(): Promise<void> {
    if (tracker.size === 0 || disposed || panelState === "saving") {
      return;
    }
    const snapshot = tracker.getPendingChanges().map((entry) => [entry.id, entry.version] as const);
    try {
      const prepared = await preparePreview();
      if (!isCurrentSnapshot(snapshot) || !prepared || disposed) {
        return;
      }
      preview = prepared;
      const actionableItems = getActionableLearningItems(prepared);
      if (actionableItems.length === 0) {
        discardPending();
        panelState = "hidden";
        panel?.hide();
        return;
      }
      panelState = "notice";
      ensurePanel();
      panel?.showNotice(actionableItems.length, onReview, onDismiss);
    } catch (error) {
      panelState = "notice";
      ensurePanel();
      panel?.showError(
        getSafeError(error),
        tracker.size,
        onReview,
        onDismiss,
      );
    }
  }

  async function preparePreview(): Promise<LearningPreview | undefined> {
    const metadataInputs = createCurrentInputs(new Set());
    if (metadataInputs.length === 0) {
      return undefined;
    }
    let prepared = await requestPreview(metadataInputs, []);
    const valueIds = getValueIds(prepared);
    if (valueIds.size === 0) {
      return prepared;
    }

    const versionById = new Map(
      tracker.getPendingChanges().map((entry) => [entry.id, entry.version]),
    );
    const valuesInputs = createCurrentInputs(valueIds);
    const retainedInputs = valuesInputs.filter((input) => {
      if (input.value === undefined || tracker.isSuppressed(input.id, digestValue(input.value))) {
        const version = versionById.get(input.id);
        if (version !== undefined) {
          tracker.removeIfVersionMatches(input.id, version);
        }
        return false;
      }
      return true;
    });
    const retainedIds = new Set(retainedInputs.map((input) => input.id));
    const finalInputs = metadataInputs
      .filter((input) => tracker.getPendingChanges().some((entry) => entry.id === input.id))
      .map((input) =>
        retainedIds.has(input.id)
          ? retainedInputs.find((candidate) => candidate.id === input.id) ?? input
          : input,
      );
    if (finalInputs.length === 0) {
      return undefined;
    }
    prepared = await requestPreview(finalInputs, []);
    return prepared;
  }

  function isCurrentSnapshot(snapshot: ReadonlyArray<readonly [string, number]>): boolean {
    return snapshot.every(([id, version]) =>
      tracker.getPendingChanges().some((entry) => entry.id === id && entry.version === version),
    );
  }

  async function toggleSensitive(itemId: string, checked: boolean): Promise<void> {
    if (checked) {
      selectedSensitive.add(itemId);
    } else {
      selectedSensitive.delete(itemId);
    }
    panel?.showLoading("Updating review...");
    try {
      const valueIds = getValueIds(preview);
      for (const id of selectedSensitive) {
        valueIds.add(id);
      }
      const inputs = createCurrentInputs(valueIds);
      preview = await requestPreview(inputs, [...selectedSensitive]);
      panelState = "preview";
      renderPreview();
    } catch (error) {
      panelState = "preview";
      panel?.showError(getSafeError(error), tracker.size, () => renderPreview(), onDismiss);
    }
  }

  async function onSave(replaceConflictIds: string[]): Promise<void> {
    if (panelState !== "preview") {
      return;
    }
    const saveSnapshot = new Map(
      tracker.getPendingChanges().map((entry) => [entry.id, entry.version]),
    );
    panelState = "saving";
    panel?.showLoading("Saving to your local profile...");
    try {
      const valueIds = getValueIds(preview);
      for (const id of selectedSensitive) {
        valueIds.add(id);
      }
      const inputs = createCurrentInputs(valueIds);
      const message: ProfileLearningSaveMessage = {
        type: "SAVE_LEARNED_PROFILE_VALUES",
        formFields: latestFormFields,
        fields: inputs,
        includeSensitiveIds: [...selectedSensitive],
        replaceConflictIds,
      };
      const response = await chrome.runtime.sendMessage(message);
      if (!isProfileLearningResponse(response) || !response.success || !("result" in response)) {
        throw new Error(
          isProfileLearningResponse(response) && !response.success
            ? response.error
            : "The local profile did not return valid save results.",
        );
      }
      for (const [id, version] of saveSnapshot) {
        const entry = tracker.getPendingChanges().find((candidate) => candidate.id === id);
        if (!entry || entry.version !== version) {
          continue;
        }
        rememberHandled(entry, inputs.find((input) => input.id === id)?.value);
      }
      selectedSensitive.clear();
      selectedConflicts.clear();
      preview = undefined;
      panelState = tracker.size > 0 ? "notice" : "hidden";
      panel?.showStatus(
        response.result.savedFieldCount > 0
          ? `Saved ${response.result.savedFieldCount} profile field${response.result.savedFieldCount === 1 ? "" : "s"} locally.`
          : "No profile values needed updating.",
        tracker.size > 0 ? () => scheduleNotice() : undefined,
      );
      if (tracker.size > 0) {
        scheduleNotice();
      } else {
        pageWindow.setTimeout(() => panel?.hide(), 4_000);
      }
    } catch (error) {
      panelState = "preview";
      panel?.showError(getSafeError(error), tracker.size, renderPreview, onDismiss);
    }
  }

  function onDismiss(): void {
    const valuesById = new Map(
      createCurrentInputs(getValueIds(preview)).map((input) => [input.id, input.value]),
    );
    for (const entry of tracker.getPendingChanges()) {
      const value = valuesById.get(entry.id);
      if (value) {
        tracker.dismiss(entry, digestValue(value));
      } else {
        tracker.dismiss(entry);
      }
    }
    selectedSensitive.clear();
    selectedConflicts.clear();
    preview = undefined;
    panelState = "hidden";
    notifier.cancel();
    panel?.hide();
  }

  function discardPending(): void {
    tracker.clear();
    selectedSensitive.clear();
    selectedConflicts.clear();
    preview = undefined;
  }

  function createCurrentInputs(valueIds: ReadonlySet<string>): LearningFieldInput[] {
    const inputs: LearningFieldInput[] = [];
    for (const entry of tracker.getPendingChanges()) {
      const isSensitive =
        entry.sensitive || preview?.items.find((item) => item.id === entry.id)?.sensitive === true;
      if (
        (isSensitive && !selectedSensitive.has(entry.id)) ||
        !valueIds.has(entry.id)
      ) {
        inputs.push({ id: entry.id, fields: entry.fields });
        continue;
      }
      const firstField = entry.fields[0];
      const element = firstField ? detector.getElement(firstField.key) : undefined;
      if (!element || !isCaptureEligibleNow(element)) {
        continue;
      }
      const value = readCurrentValue(element, firstField, entry.fields, detector);
      if (value) {
        inputs.push({ id: entry.id, fields: entry.fields, value });
      } else {
        inputs.push({ id: entry.id, fields: entry.fields, value: "" });
      }
    }
    return inputs;
  }

  function getValueIds(currentPreview: LearningPreview | undefined): Set<string> {
    return new Set(
      currentPreview?.items
        .filter(
          (item) =>
            item.status !== "unmapped" &&
            item.status !== "needs-sensitive-opt-in",
        )
        .map((item) => item.id) ?? [],
    );
  }

  async function requestPreview(
    inputs: LearningFieldInput[],
    includeSensitiveIds: string[],
  ): Promise<LearningPreview> {
    const message: ProfileLearningPreviewMessage = {
      type: "PROFILE_LEARNING_PREVIEW",
      formFields: latestFormFields,
      fields: inputs,
      includeSensitiveIds,
    };
    const response = await chrome.runtime.sendMessage(message);
    if (!isProfileLearningResponse(response) || !response.success || !("preview" in response)) {
      throw new Error(
        isProfileLearningResponse(response) && !response.success
          ? response.error
          : "The local profile did not return a valid review.",
      );
    }
    return response.preview;
  }

  function renderPreview(): void {
    if (!preview) {
      return;
    }
    panelState = "preview";
    panel?.showPreview(preview, {
      onSave,
      onDismiss,
      onToggleSensitive: toggleSensitive,
      selectedSensitive,
      selectedConflicts,
    });
  }

  function ensurePanel(): void {
    panel ??= createPanel(document);
  }

  function dispose(): void {
    disposed = true;
    notifier.cancel();
    document.removeEventListener("beforeinput", markIntent, true);
    document.removeEventListener("pointerdown", markIntent, true);
    document.removeEventListener("keydown", markIntent, true);
    document.removeEventListener("input", captureChange, true);
    document.removeEventListener("change", captureChange, true);
    panel?.hide();
  }

  updateFields(initialResult);
  document.addEventListener("beforeinput", markIntent, true);
  document.addEventListener("pointerdown", markIntent, true);
  document.addEventListener("keydown", markIntent, true);
  document.addEventListener("input", captureChange, true);
  document.addEventListener("change", captureChange, true);

  return { updateFields, dispose };

  function rememberHandled(entry: TrackedLearningChange, value?: string): void {
    const digest = value ? digestValue(value) : entry.valueDigest;
    tracker.markHandled(entry, digest);
  }
}

function isCaptureEligible(field: FormFieldDescriptor): boolean {
  const fieldHints = [
    field.inputType,
    field.name,
    field.id,
    field.placeholder,
    field.associatedLabel,
    field.ariaLabel,
    field.parentSectionHeading,
    field.formIdentifier,
  ].join(" ");
  return (
    field.matchStatus !== "unsupported" &&
    !field.inputType.startsWith("select-multiple") &&
    !RESTRICTED_FIELD_PATTERN.test(fieldHints) &&
    !["password", "hidden", "file", "submit", "button", "reset", "image"].includes(
      field.inputType,
    )
  );
}

function isCaptureEligibleNow(element: HTMLElement): boolean {
  const document = element.ownerDocument;
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (
      !ancestor.isConnected ||
      ancestor.hidden ||
      ancestor.getAttribute("aria-hidden") === "true" ||
      ("disabled" in ancestor && ancestor.disabled) ||
      ("readOnly" in ancestor && ancestor.readOnly)
    ) {
      return false;
    }
    const style = document.defaultView?.getComputedStyle(ancestor);
    if (style?.display === "none" || style?.visibility === "hidden") {
      return false;
    }
  }
  return true;
}

function isChoiceControl(field: FormFieldDescriptor): boolean {
  return field.inputType === "checkbox" || field.inputType === "radio" || field.elementTag === "select";
}

function isUserInitiatedControl(field: FormFieldDescriptor): boolean {
  return (
    isChoiceControl(field) ||
    (field.elementTag === "input" && ["date", "number"].includes(field.inputType))
  );
}

function getControlTarget(event: Event, document: Document): Element | undefined {
  const target = event.target;
  if (!(target instanceof document.defaultView!.Element)) {
    return undefined;
  }
  const control = target.closest(CONTROL_SELECTOR);
  if (control) {
    return control;
  }
  const label = target.closest("label") as HTMLLabelElement | null;
  return label?.control ?? undefined;
}

function getFieldGroup(
  descriptor: FormFieldDescriptor,
  fields: FormFieldDescriptor[],
): FormFieldDescriptor[] {
  if (descriptor.inputType !== "radio" || !descriptor.name) {
    return [descriptor];
  }
  return fields.filter((field) => {
    return (
      field.inputType === "radio" &&
      field.name === descriptor.name &&
      field.formIdentifier === descriptor.formIdentifier
    );
  });
}

function readCurrentValue(
  element: Element,
  descriptor: FormFieldDescriptor,
  group: FormFieldDescriptor[],
  detector: FormDetector,
): string | undefined {
  if (descriptor.inputType === "radio") {
    const selected = group
      .map((field) => ({ field, control: detector.getElement(field.key) as HTMLInputElement | undefined }))
      .find(({ control }) => control?.checked);
    return selected?.field.associatedLabel.trim() || selected?.field.choiceValue?.trim() || undefined;
  }
  if (descriptor.elementTag === "select") {
    const select = element as HTMLSelectElement;
    const option = select.selectedOptions.item(0);
    const value = option?.textContent?.trim() || select.value.trim();
    return value || undefined;
  }
  if (descriptor.inputType === "checkbox") {
    return String((element as HTMLInputElement).checked);
  }
  const value = (element as HTMLInputElement | HTMLTextAreaElement).value.trim();
  if (
    !value ||
    value.length > MAX_LEARNING_VALUE_LENGTH ||
    (descriptor.placeholder.trim() && value === descriptor.placeholder.trim())
  ) {
    return undefined;
  }
  return value;
}

function isSensitiveField(fields: FormFieldDescriptor[]): boolean {
  return SENSITIVE_FIELD_PATTERN.test(
    fields
      .map((field) =>
        [
          field.name,
          field.id,
          field.placeholder,
          field.associatedLabel,
          field.ariaLabel,
          field.parentSectionHeading,
        ].join(" "),
      )
      .join(" "),
  );
}

function sanitizeDescriptor(field: FormFieldDescriptor): FormFieldDescriptor {
  const normalizedText = [
    field.associatedLabel,
    field.name,
    field.id,
    field.placeholder,
    field.ariaLabel,
    field.parentSectionHeading,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...field,
    nearbyText: "",
    currentValueStatus: "not-applicable",
    selectOptions: [],
    normalized: {
      ...field.normalized,
      nearbyText: "",
      combinedText: normalizedText,
      tokens: [],
    },
  };
}

function digestValue(value: string): string {
  let hash = 2166136261;
  for (const character of value.normalize("NFKC").trim()) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function getSafeError(error: unknown): string {
  return error instanceof Error ? error.message : "The profile learning operation failed.";
}

interface PanelActions {
  onSave(replaceConflictIds: string[]): void;
  onDismiss(): void;
  onToggleSensitive(itemId: string, checked: boolean): void;
  selectedSensitive: ReadonlySet<string>;
  selectedConflicts: Set<string>;
}

interface PanelController {
  showNotice(count: number, onReview: () => void, onDismiss: () => void): void;
  showLoading(message: string): void;
  showPreview(preview: LearningPreview, actions: PanelActions): void;
  showError(message: string, count: number, onReview: () => void, onDismiss: () => void): void;
  showStatus(message: string, onContinue?: () => void): void;
  hide(): void;
}

function createPanel(document: Document): PanelController {
  const host = document.createElement("div");
  host.id = "my-job-autofill-learning-panel";
  Object.assign(host.style, {
    position: "fixed",
    right: "16px",
    bottom: "16px",
    zIndex: "2147483647",
  });
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .card { width: min(390px, calc(100vw - 32px)); max-height: min(76vh, 620px); overflow: auto; padding: 18px; border: 1px solid #dbe3ee; border-radius: 16px; background: #fff; color: #172033; box-shadow: 0 16px 48px rgba(15, 23, 42, .22); font: 14px/1.45 system-ui, sans-serif; }
    h2 { margin: 0 0 7px; font-size: 15px; line-height: 1.3; }
    p { margin: 0 0 12px; color: #526078; }
    .summary, .item { padding: 10px 0; border-top: 1px solid #edf1f6; }
    .item-title { display: block; color: #172033; font-weight: 600; }
    .detail { display: block; margin-top: 3px; color: #526078; font-size: 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    button { min-height: 36px; border: 1px solid #cbd5e1; border-radius: 9px; padding: 7px 11px; background: #fff; color: #172033; font: 600 13px system-ui, sans-serif; cursor: pointer; }
    button.primary { border-color: #1d4ed8; background: #1d4ed8; color: #fff; }
    button:focus-visible, input:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
    label { display: flex; align-items: flex-start; gap: 8px; }
    input { margin-top: 3px; }
    .error { color: #b42318; }
    .muted { color: #667085; font-size: 12px; }
  `;
  shadow.append(style);
  document.documentElement.append(host);

  function render(title: string, description?: string): HTMLDivElement {
    host.hidden = false;
    const card = document.createElement("div");
    card.className = "card";
    const heading = document.createElement("h2");
    heading.textContent = title;
    card.append(heading);
    if (description) {
      const paragraph = document.createElement("p");
      paragraph.textContent = description;
      card.append(paragraph);
    }
    shadow.replaceChildren(style, card);
    return card;
  }

  function actionButton(
    label: string,
    onClick: () => void,
    primary = false,
  ): HTMLButtonElement {
    const button = document.createElement("button");
    button.textContent = label;
    if (primary) {
      button.className = "primary";
    }
    button.addEventListener("click", onClick);
    return button;
  }

  function showNotice(count: number, onReview: () => void, onDismiss: () => void): void {
    const card = render(
      "New information detected",
      `${count} changed field${count === 1 ? "" : "s"} may be added to your local profile.`,
    );
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      actionButton("Review changes", onReview, true),
      actionButton("No, Thanks", onDismiss),
    );
    card.append(actions);
  }

  function showLoading(message: string): void {
    render("My Job Autofill", message);
  }

  function showPreview(preview: LearningPreview, actions: PanelActions): void {
    const eligible = preview.items.filter((item) => item.status !== "unmapped");
    const card = render("Review profile changes");
    const summary = document.createElement("p");
    summary.className = "summary";
    summary.textContent =
      `${preview.newRecordCount} new record${preview.newRecordCount === 1 ? "" : "s"}, ` +
      `${preview.updateCount} field${preview.updateCount === 1 ? "" : "s"} to add or update, ` +
      `${preview.conflictCount} conflict${preview.conflictCount === 1 ? "" : "s"}. ` +
      `${preview.ignoredFieldCount} field${preview.ignoredFieldCount === 1 ? "" : "s"} ignored.`;
    card.append(summary);

    for (const item of eligible) {
      const row = document.createElement("div");
      row.className = "item";
      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = item.profileLabel || item.sourceLabel;
      row.append(title);
      const detail = document.createElement("span");
      detail.className = "detail";
      detail.textContent = `${item.sourceLabel}${item.groupLabel ? ` · ${item.groupLabel}` : ""}`;
      row.append(detail);

      if (item.sensitive) {
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = actions.selectedSensitive.has(item.id);
        check.addEventListener("change", () => {
          void actions.onToggleSensitive(item.id, check.checked);
        });
        const label = document.createElement("label");
        label.append(
          check,
          document.createTextNode(
            actions.selectedSensitive.has(item.id)
              ? "Sensitive value included"
              : "Review and include this sensitive field",
          ),
        );
        row.append(label);
      }

      if (item.status === "conflict") {
        const conflict = document.createElement("span");
        conflict.className = "detail";
        conflict.textContent =
          `Saved: ${item.currentValuePreview ?? "Hidden"} · ` +
          `Form: ${item.incomingValuePreview ?? "Hidden"}`;
        row.append(conflict);
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = actions.selectedConflicts.has(item.id);
        check.addEventListener("change", () => {
          if (check.checked) {
            actions.selectedConflicts.add(item.id);
          } else {
            actions.selectedConflicts.delete(item.id);
          }
        });
        const label = document.createElement("label");
        label.append(check, document.createTextNode("Replace saved value"));
        row.append(label);
      } else if (item.status === "needs-sensitive-opt-in") {
        const note = document.createElement("span");
        note.className = "detail";
        note.textContent = "Sensitive information is not read unless you choose to include it.";
        row.append(note);
      } else if (item.status === "same") {
        const note = document.createElement("span");
        note.className = "detail";
        note.textContent = item.reason ?? "This value already matches your profile.";
        row.append(note);
      } else {
        const note = document.createElement("span");
        note.className = "detail";
        note.textContent =
          item.status === "new"
            ? "New profile value"
            : item.status === "invalid"
              ? item.reason ?? "This value cannot be saved."
              : "Will update an empty profile field.";
        row.append(note);
      }
      card.append(row);
    }

    if (eligible.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "No confidently mapped profile values are available to save.";
      card.append(empty);
    }

    const actionsRow = document.createElement("div");
    actionsRow.className = "actions";
    if (
      eligible.some((item) =>
        ["new", "update", "conflict"].includes(item.status),
      )
    ) {
      actionsRow.append(
        actionButton(
          "Yes, Save",
          () => actions.onSave([...actions.selectedConflicts]),
          true,
        ),
      );
    }
    actionsRow.append(actionButton("No, Thanks", actions.onDismiss));
    card.append(actionsRow);
  }

  function showError(
    message: string,
    count: number,
    onReview: () => void,
    onDismiss: () => void,
  ): void {
    const card = render("Could not complete profile learning");
    const error = document.createElement("p");
    error.className = "error";
    error.textContent = message;
    card.append(error);
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      actionButton(`Review ${count} field${count === 1 ? "" : "s"}`, onReview, true),
      actionButton("No, Thanks", onDismiss),
    );
    card.append(actions);
  }

  function showStatus(message: string, onContinue?: () => void): void {
    const card = render("My Job Autofill", message);
    if (onContinue) {
      const actions = document.createElement("div");
      actions.className = "actions";
      actions.append(actionButton("Review new changes", onContinue, true));
      card.append(actions);
    }
  }

  return {
    showNotice,
    showLoading,
    showPreview,
    showError,
    showStatus,
    hide: () => {
      host.hidden = true;
    },
  };
}
