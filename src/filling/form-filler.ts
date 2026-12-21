import type { FormFieldDescriptor } from "../detection/types";
import type { FormDetector } from "../detection/form-detector";
import type {
  FillFormResponse,
  FillInstruction,
} from "../matching/types";

const DEPENDENT_OPTION_TIMEOUT_MS = 5_000;
const PROTECTED_FIELD_PATTERN =
  /captcha|password|passphrase|otp|one.?time|verification|auth|token|secret|payment|credit.?card|debit.?card|card.?number|cvv|cvc|bank.?account|routing.?number|security.?code|submit|declaration|consent|terms.?and.?conditions|ক্যাপচা|ওটিপি/i;

type FillableElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

type ControlSnapshot =
  | { element: HTMLInputElement; property: "checked"; value: boolean; disabled: boolean }
  | {
      element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      property: "value";
      value: string;
      disabled: boolean;
    };

interface UndoSnapshot {
  scanId: string;
  controls: ControlSnapshot[];
}

export function createFormFiller(
  document: Document,
  detector: FormDetector,
  dependentOptionTimeoutMs = DEPENDENT_OPTION_TIMEOUT_MS,
) {
  let undoSnapshot: UndoSnapshot | null = null;

  async function fill(scanId: string, instructions: FillInstruction[]): Promise<FillFormResponse> {
    const currentScan = detector.scan();
    if (scanId !== currentScan.scanId) {
      return operationFailure("The page changed after scanning. Scan it again before filling.", undoSnapshot !== null);
    }
    if (instructions.length === 0) {
      return operationFailure("There are no approved fields to fill.", undoSnapshot !== null);
    }
    if (instructions.length > 500) {
      return operationFailure("The fill operation exceeded the safe field limit.", undoSnapshot !== null);
    }

    const descriptors = new Map(currentScan.fields.map((field) => [field.key, field]));
    const nextUndoSnapshot: UndoSnapshot = { scanId, controls: [] };
    const capturedElements = new Set<FillableElement>();
    for (const field of currentScan.fields) {
      const element = detector.getElement(field.key);
      if (
        !element ||
        !isFillableElement(element) ||
        (!isCurrentlySafe(element) && !isSafeForSnapshot(element))
      ) {
        continue;
      }
      nextUndoSnapshot.controls.push(snapshotControl(element));
      capturedElements.add(element);
    }
    const errors: string[] = [];
    let skippedFieldCount = 0;
    let filledFieldCount = 0;
    const completedFieldKeys = new Set<string>();

    for (const instruction of sortByDependencies(instructions)) {
      const capturedForInstruction: ControlSnapshot[] = [];
      try {
        const fields = instruction.fieldKeys
          .map((key) => descriptors.get(key))
          .filter((field): field is FormFieldDescriptor => field !== undefined);
        const elements = instruction.fieldKeys
          .map((key) => detector.getElement(key))
          .filter((element): element is HTMLElement => element !== undefined);

        if (
          fields.length !== instruction.fieldKeys.length ||
          elements.length !== instruction.fieldKeys.length ||
          fields.some((field) => field.matchStatus === "unsupported" || isProtectedField(field)) ||
          (instruction.dependentOnFieldKey !== undefined &&
            !descriptors.has(instruction.dependentOnFieldKey)) ||
          elements.some((element, index) => {
            const field = fields[index];
            return (
              !isFillableElement(element) ||
              (!isCurrentlySafe(element) &&
                !canWaitForDependentSelect(
                  element,
                  field,
                  instruction,
                  instructions,
                  completedFieldKeys,
                ))
            );
          })
        ) {
          skippedFieldCount += 1;
          errors.push("A field was no longer available or eligible and was skipped.");
          continue;
        }

        const controls = elements as FillableElement[];
        if (wouldOverwriteExistingValue(fields, controls, instruction)) {
          skippedFieldCount += 1;
          errors.push("A field already has a different value and was left unchanged.");
          continue;
        }

        const dependentFieldsHaveValues = hasDependentFieldValue(instruction, detector);
        if (
          dependentFieldsHaveValues &&
          instruction.dependentFieldKeys?.length &&
          controls[0] instanceof getWindow(document).HTMLSelectElement &&
          instruction.optionValue !== undefined &&
          controls[0].value !== instruction.optionValue
        ) {
          skippedFieldCount += 1;
          errors.push("A parent field was left unchanged to preserve a dependent field value.");
          continue;
        }

        if (
          instruction.dependentOnFieldKey &&
          !completedFieldKeys.has(instruction.dependentOnFieldKey)
        ) {
          const dependencyInstruction = instructions.find((candidate) =>
            candidate.fieldKeys.includes(instruction.dependentOnFieldKey ?? ""),
          );
          if (dependencyInstruction) {
            skippedFieldCount += 1;
            errors.push("A dependent field was skipped because its parent field was not filled.");
            continue;
          }
        }

        for (const control of controls) {
          if (!capturedElements.has(control)) {
            const snapshot = snapshotControl(control);
            nextUndoSnapshot.controls.push(snapshot);
            capturedForInstruction.push(snapshot);
            capturedElements.add(control);
          }
        }

        const applied = await applyInstruction({
          document,
          fields,
          controls,
          instruction,
          dependentOptionTimeoutMs,
          preserveDependentValues: dependentFieldsHaveValues,
        });
        if (applied === "existing-value") {
          discardSnapshots(
            controls,
            nextUndoSnapshot.controls,
            capturedElements,
          );
          skippedFieldCount += 1;
          errors.push("A field already has a different value and was left unchanged.");
          continue;
        }
        if (!applied) {
          discardUnchangedSnapshots(
            capturedForInstruction,
            nextUndoSnapshot.controls,
            capturedElements,
          );
          skippedFieldCount += 1;
          errors.push("A target value or select option was unavailable; the field was skipped.");
          continue;
        }

        discardUnchangedSnapshots(
          capturedForInstruction,
          nextUndoSnapshot.controls,
          capturedElements,
        );
        filledFieldCount += 1;
        for (const key of instruction.fieldKeys) {
          completedFieldKeys.add(key);
        }
      } catch {
        discardUnchangedSnapshots(
          capturedForInstruction,
          nextUndoSnapshot.controls,
          capturedElements,
        );
        skippedFieldCount += 1;
        errors.push("A field could not be updated and was skipped.");
      }
    }

    if (nextUndoSnapshot.controls.length > 0) {
      discardUnchangedSnapshots(
        [...nextUndoSnapshot.controls],
        nextUndoSnapshot.controls,
        capturedElements,
      );
    }
    if (nextUndoSnapshot.controls.length > 0) {
      undoSnapshot = nextUndoSnapshot;
    }
    return {
      success: filledFieldCount > 0,
      filledFieldCount,
      skippedFieldCount,
      errors: unique(errors),
      undoAvailable: undoSnapshot !== null,
    };
  }

  function undo(scanId: string): FillFormResponse {
    if (!undoSnapshot || undoSnapshot.scanId !== scanId) {
      return operationFailure("There is no undo snapshot for this page.", false);
    }

    const snapshot = undoSnapshot;
    undoSnapshot = null;
    const errors: string[] = [];
    let restoredCount = 0;
    let skippedFieldCount = 0;

    const checkedControls = snapshot.controls.filter(
      (controlSnapshot) => controlSnapshot.property === "checked",
    );
    const valueControls = snapshot.controls.filter(
      (controlSnapshot) => controlSnapshot.property === "value",
    );
    for (const controlSnapshot of [...checkedControls, ...valueControls]) {
      if (
        !controlSnapshot.element.isConnected ||
        !isVisibleAndUnprotected(controlSnapshot.element)
      ) {
        skippedFieldCount += 1;
        errors.push("An original control was removed or is no longer safe to restore.");
        continue;
      }
      try {
        restoreControl(controlSnapshot, document);
        restoredCount += 1;
      } catch {
        skippedFieldCount += 1;
        errors.push("An original value could not be restored.");
      }
    }

    return {
      success: restoredCount > 0,
      filledFieldCount: restoredCount,
      skippedFieldCount,
      errors: unique(errors),
      undoAvailable: false,
    };
  }

  return {
    fill,
    undo,
    hasUndo: (scanId: string) => undoSnapshot?.scanId === scanId,
  };
}

async function applyInstruction({
  document,
  fields,
  controls,
  instruction,
  dependentOptionTimeoutMs,
  preserveDependentValues,
}: {
  document: Document;
  fields: FormFieldDescriptor[];
  controls: FillableElement[];
  instruction: FillInstruction;
  dependentOptionTimeoutMs: number;
  preserveDependentValues: boolean;
}): Promise<boolean | "existing-value"> {
  const firstField = fields[0];
  if (!firstField) {
    return false;
  }

  if (firstField.inputType === "radio") {
    if (!instruction.optionFieldKey) {
      return false;
    }
    const selected = instruction.fieldKeys.indexOf(instruction.optionFieldKey);
    if (selected < 0 || !(controls[selected] instanceof getWindow(document).HTMLInputElement)) {
      return false;
    }
    const radio = controls[selected] as HTMLInputElement;
    if (
      radio.type !== "radio" ||
      !instruction.optionValue ||
      radio.value !== instruction.optionValue
    ) {
      return false;
    }
    const radioGroup = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      .filter(
        (candidate) =>
          candidate.name === radio.name &&
          candidate.form === radio.form &&
          candidate.getRootNode() === radio.getRootNode(),
      );
    if (
      radioGroup.length !== controls.length ||
      radioGroup.some(
        (candidate) => !controls.includes(candidate) || !isCurrentlySafe(candidate),
      )
    ) {
      return false;
    }
    if (radio.checked) {
      return true;
    }
    setChecked(radio, true, document);
    return radio.checked;
  }

  const control = controls[0];
  if (!control) {
    return false;
  }

  if (control instanceof getWindow(document).HTMLInputElement) {
    if (control.type === "checkbox") {
      if (instruction.valueKind !== "boolean" || !["true", "false"].includes(instruction.value)) {
        return false;
      }
      const desired = instruction.value === "true";
      if (control.checked === desired) {
        return true;
      }
      setChecked(control, desired, document);
      return control.checked === (instruction.value === "true");
    }
  }

  if (control instanceof getWindow(document).HTMLSelectElement) {
    if (
      (instruction.optionValue === undefined || instruction.optionValue.trim() === "") &&
      !instruction.optionLabel?.trim()
    ) {
      return false;
    }
    const isDependent =
      firstField.dependentDropdown || instruction.dependentOnFieldKey !== undefined;
    const option = isDependent
      ? await waitForSelectOption(
          control,
          instruction.optionValue,
          instruction.optionLabel,
          instruction.dependentOptionTimeoutMs ?? dependentOptionTimeoutMs,
          document,
        )
      : findEnabledOption(control, instruction.optionValue, undefined);
    if (!option) {
      return false;
    }
    if (!isCurrentlySafe(control)) {
      return false;
    }
    if (wouldOverwriteExistingValue(fields, controls, instruction)) {
      return "existing-value";
    }
    if (control.value === option.value) {
      if (
        instruction.dependentFieldKeys?.length &&
        !preserveDependentValues
      ) {
        dispatchInputEvents(control, document);
      }
      return true;
    }
    setNativeValue(control, option.value, document);
    return control.value === option.value;
  }

  if (control instanceof getWindow(document).HTMLInputElement) {
    if (!["text", "email", "tel", "number", "date"].includes(control.type)) {
      return false;
    }
    if (
      control.type === "number" &&
      (instruction.value.trim() === "" || !Number.isFinite(Number(instruction.value)))
    ) {
      return false;
    }
    if (
      control.type === "date" &&
      instruction.value !== "" &&
      !isValidDateValue(instruction.value)
    ) {
      return false;
    }
  }

  if (instruction.valueKind === "boolean") {
    return false;
  }
  if (control.value === instruction.value) {
    return true;
  }
  setNativeValue(control, instruction.value, document);
  return control.value === instruction.value;
}

async function waitForSelectOption(
  select: HTMLSelectElement,
  value: string | undefined,
  label: string | undefined,
  timeoutMs: number,
  document: Document,
): Promise<HTMLOptionElement | null> {
  const existingOption = findEnabledOption(select, value, label);
  if (existingOption) {
    return existingOption;
  }
  const MutationObserverConstructor = document.defaultView?.MutationObserver;
  const view = document.defaultView;
  if (!MutationObserverConstructor || !view || timeoutMs <= 0) {
    return null;
  }
  const safeView = view;

  return new Promise((resolve) => {
    let settled = false;
    const observer = new MutationObserverConstructor(() => {
      const option = findEnabledOption(select, value, label);
      if (option) {
        settle(option);
      }
    });
    const timeout = safeView.setTimeout(() => settle(null), timeoutMs);

    function settle(result: HTMLOptionElement | null) {
      if (settled) {
        return;
      }
      settled = true;
      observer.disconnect();
      safeView.clearTimeout(timeout);
      resolve(result);
    }

    observer.observe(select, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["disabled", "value"],
    });
  });
}

function findEnabledOption(
  select: HTMLSelectElement,
  value: string | undefined,
  label: string | undefined,
): HTMLOptionElement | undefined {
  if (select.disabled) {
    return undefined;
  }
  const normalizedLabel = label === undefined ? undefined : normalizeOptionText(label);
  return Array.from(select.options).find(
    (option) =>
      !option.disabled &&
      !option.parentElement?.matches("optgroup:disabled") &&
      (value !== undefined
        ? option.value === value
        : normalizedLabel !== undefined &&
          normalizeOptionText(option.label || option.textContent || "") === normalizedLabel),
  );
}

function normalizeOptionText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase();
}

function isValidDateValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
  document: Document,
): void {
  const prototype = Object.getPrototypeOf(element) as object;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) {
    throw new Error("The control does not support a native value setter.");
  }
  setter.call(element, value);
  dispatchInputEvents(element, document);
}

function setChecked(element: HTMLInputElement, checked: boolean, document: Document): void {
  if (element.type === "checkbox" && element.checked !== checked) {
    element.click();
    if (element.checked !== checked) {
      throw new Error("The checkbox did not accept the requested state.");
    }
    return;
  }
  if (element.type === "radio" && checked && !element.checked) {
    element.click();
    if (!element.checked) {
      throw new Error("The radio control did not accept the requested state.");
    }
    return;
  }
  const setter = Object.getOwnPropertyDescriptor(
    getWindow(document).HTMLInputElement.prototype,
    "checked",
  )?.set;
  if (!setter) {
    throw new Error("The control does not support a native checked setter.");
  }
  setter.call(element, checked);
  dispatchInputEvents(element, document);
}

function dispatchInputEvents(element: HTMLElement, document: Document): void {
  const EventConstructor = getWindow(document).Event;
  element.dispatchEvent(new EventConstructor("input", { bubbles: true, composed: true }));
  element.dispatchEvent(new EventConstructor("change", { bubbles: true, composed: true }));
}

function snapshotControl(control: FillableElement): ControlSnapshot {
  if (
    control instanceof control.ownerDocument.defaultView!.HTMLInputElement &&
    (control.type === "checkbox" || control.type === "radio")
  ) {
    return {
      element: control,
      property: "checked",
      value: control.checked,
      disabled: control.disabled,
    };
  }
  return {
    element: control,
    property: "value",
    value: control.value,
    disabled: control.disabled,
  };
}

function restoreControl(snapshot: ControlSnapshot, document: Document): void {
  if (snapshot.property === "checked") {
    setChecked(snapshot.element, snapshot.value, document);
  } else {
    setNativeValue(snapshot.element, snapshot.value, document);
  }
  snapshot.element.disabled = snapshot.disabled;
}

function discardUnchangedSnapshots(
  candidates: ControlSnapshot[],
  snapshots: ControlSnapshot[],
  capturedElements: Set<FillableElement>,
): void {
  for (const candidate of candidates) {
    const unchanged =
      candidate.property === "checked"
      ? candidate.element.checked === candidate.value
      : candidate.element.value === candidate.value;
    const disabledUnchanged = candidate.element.disabled === candidate.disabled;
    if (!unchanged || !disabledUnchanged) {
      continue;
    }

    const index = snapshots.indexOf(candidate);
    if (index >= 0) {
      snapshots.splice(index, 1);
    }
    capturedElements.delete(candidate.element);
  }
}

function discardSnapshots(
  elements: FillableElement[],
  snapshots: ControlSnapshot[],
  capturedElements: Set<FillableElement>,
): void {
  for (const element of elements) {
    const index = snapshots.findIndex((candidate) => candidate.element === element);
    if (index >= 0) {
      snapshots.splice(index, 1);
    }
    capturedElements.delete(element);
  }
}

function isFillableElement(element: HTMLElement): element is FillableElement {
  const view = element.ownerDocument.defaultView;
  return Boolean(
    view &&
      (element instanceof view.HTMLInputElement ||
        element instanceof view.HTMLTextAreaElement ||
        element instanceof view.HTMLSelectElement),
  );
}

function isCurrentlySafe(element: FillableElement): boolean {
  return (
    !element.disabled &&
    !("readOnly" in element && element.readOnly) &&
    isVisibleAndUnprotected(element)
  );
}

function isSafeForSnapshot(element: FillableElement): boolean {
  return (
    !("readOnly" in element && element.readOnly) &&
    isVisibleAndUnprotected(element)
  );
}

function canWaitForDependentSelect(
  element: HTMLElement,
  field: FormFieldDescriptor | undefined,
  instruction: FillInstruction,
  instructions: FillInstruction[],
  completedFieldKeys: ReadonlySet<string>,
): boolean {
  if (
    !field ||
    !(element instanceof element.ownerDocument.defaultView!.HTMLSelectElement) ||
    !element.disabled ||
    !isVisibleAndUnprotected(element) ||
    instruction.dependentOnFieldKey === undefined
  ) {
    return false;
  }
  const parentInstruction = instructions.find((candidate) =>
    candidate.fieldKeys.includes(instruction.dependentOnFieldKey ?? ""),
  );
  return parentInstruction !== undefined && completedFieldKeys.has(instruction.dependentOnFieldKey);
}

function hasDependentFieldValue(
  instruction: FillInstruction,
  detector: FormDetector,
): boolean {
  return (instruction.dependentFieldKeys ?? []).some((key) => {
    const element = detector.getElement(key);
    const view = element?.ownerDocument.defaultView;
    return (
      element !== undefined &&
      view !== null &&
      view !== undefined &&
      element instanceof view.HTMLSelectElement &&
      element.value.trim() !== ""
    );
  });
}

function wouldOverwriteExistingValue(
  fields: FormFieldDescriptor[],
  controls: FillableElement[],
  instruction: FillInstruction,
): boolean {
  const firstField = fields[0];
  const view = controls[0]?.ownerDocument.defaultView;
  if (!firstField || !view) {
    return false;
  }

  if (firstField.inputType === "radio") {
    const checkedIndex = controls.findIndex(
      (control) =>
        control instanceof view.HTMLInputElement &&
        control.type === "radio" &&
        control.checked,
    );
    if (checkedIndex < 0) {
      return false;
    }
    return checkedIndex !== instruction.fieldKeys.indexOf(instruction.optionFieldKey ?? "");
  }

  const control = controls[0];
  if (!control) {
    return false;
  }
  if (control instanceof view.HTMLInputElement && control.type === "checkbox") {
    return control.checked && instruction.value !== "true";
  }
  if (control instanceof view.HTMLSelectElement) {
    if (control.value.trim() === "" || control.value === instruction.optionValue) {
      return false;
    }
    return !canReplaceDefaultDocumentAvailability(control, instruction);
  }
  if (
    (control instanceof view.HTMLInputElement ||
      control instanceof view.HTMLTextAreaElement) &&
    control.value.trim() !== ""
  ) {
    return control.value !== instruction.value;
  }
  return false;
}

function canReplaceDefaultDocumentAvailability(
  select: HTMLSelectElement,
  instruction: FillInstruction,
): boolean {
  if (
    instruction.value !== "false" ||
    ![
      "personal.hasNidNumber",
      "personal.hasBirthRegistrationNumber",
      "personal.hasPassportNumber",
    ].includes(instruction.profileKey)
  ) {
    return false;
  }
  const selectedOption = select.selectedOptions[0];
  if (!selectedOption?.defaultSelected) {
    return false;
  }
  return ["yes", "y", "true", "1"].some(
    (affirmative) =>
      normalizeOptionText(selectedOption.value) === affirmative ||
      normalizeOptionText(selectedOption.label) === affirmative,
  );
}

function isVisibleAndUnprotected(element: FillableElement): boolean {
  const view = element.ownerDocument.defaultView;
  if (
    !view ||
    !element.isConnected ||
    element.hidden ||
    element.getAttribute("aria-hidden")?.toLowerCase() === "true"
  ) {
    return false;
  }

  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    const style = view.getComputedStyle(ancestor);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.contentVisibility === "hidden"
    ) {
      return false;
    }
  }
  if (element.closest("nav, header, footer, [role='navigation'], [role='search']")) {
    return false;
  }
  if (
    !element.closest("form") &&
    element instanceof view.HTMLInputElement &&
    /\bsearch\b|\bquery\b|^q$/i.test([element.type, element.name, element.id].join(" "))
  ) {
    return false;
  }

  if (
    element instanceof view.HTMLInputElement &&
    ["hidden", "password", "submit", "button", "reset", "image", "file", "search"].includes(
      element.type.toLowerCase(),
    )
  ) {
    return false;
  }
  return !PROTECTED_FIELD_PATTERN.test(
    [
      element.getAttribute("name") ?? "",
      element.id,
      element.getAttribute("aria-label") ?? "",
      element.getAttribute("placeholder") ?? "",
      element.closest("form")?.id ?? "",
    ].join(" "),
  );
}

function isProtectedField(field: FormFieldDescriptor): boolean {
  return PROTECTED_FIELD_PATTERN.test(
    [
      field.inputType,
      field.name,
      field.id,
      field.associatedLabel,
      field.ariaLabel,
      field.placeholder,
      field.parentSectionHeading,
    ].join(" "),
  );
}

function sortByDependencies(instructions: FillInstruction[]): FillInstruction[] {
  const instructionByField = new Map<string, FillInstruction>();
  for (const instruction of instructions) {
    for (const key of instruction.fieldKeys) {
      instructionByField.set(key, instruction);
    }
  }

  const ordered: FillInstruction[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function visit(instruction: FillInstruction) {
    if (visited.has(instruction.proposalId) || visiting.has(instruction.proposalId)) {
      return;
    }
    visiting.add(instruction.proposalId);
    if (instruction.dependentOnFieldKey) {
      const parent = instructionByField.get(instruction.dependentOnFieldKey);
      if (parent) {
        visit(parent);
      }
    }
    visiting.delete(instruction.proposalId);
    visited.add(instruction.proposalId);
    ordered.push(instruction);
  }

  for (const instruction of instructions) {
    visit(instruction);
  }
  return ordered;
}

function operationFailure(message: string, undoAvailable: boolean): FillFormResponse {
  return {
    success: false,
    filledFieldCount: 0,
    skippedFieldCount: 0,
    errors: [message],
    undoAvailable,
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function getWindow(document: Document): Window & typeof globalThis {
  const view = document.defaultView;
  if (!view) {
    throw new Error("The page window is not available.");
  }
  return view as Window & typeof globalThis;
}
