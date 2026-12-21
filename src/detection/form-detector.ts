import type {
  DetectionError,
  FieldDomContext,
  FormDetectionResult,
  FormFieldDescriptor,
  NormalizedFieldMetadata,
  RepeatedSectionDescriptor,
  SelectOptionDescriptor,
} from "./types";

const CONTROL_SELECTOR = "input, textarea, select";
const FIELD_LIMIT = 500;
const OPTION_LIMIT = 100;
const TEXT_LIMIT = 180;
const OBSERVER_MAX_DURATION_MS = 30_000;
const OBSERVER_DEBOUNCE_MS = 300;
const RELEVANT_ATTRIBUTES = [
  "aria-label",
  "aria-describedby",
  "aria-labelledby",
  "aria-hidden",
  "aria-required",
  "autocomplete",
  "class",
  "data-cascade-from",
  "data-dependent",
  "data-dependent-on",
  "data-parent",
  "data-target",
  "disabled",
  "hidden",
  "id",
  "name",
  "placeholder",
  "readonly",
  "required",
  "role",
  "style",
  "type",
  "title",
];
const EXCLUDED_INPUT_TYPES = new Set([
  "hidden",
  "submit",
  "button",
  "reset",
  "image",
  "password",
  "search",
]);
const SUPPORTED_INPUT_TYPES = new Set([
  "text",
  "email",
  "tel",
  "number",
  "date",
  "radio",
  "checkbox",
]);
const SENSITIVE_HINT_PATTERN =
  /captcha|recaptcha|hcaptcha|turnstile|challenge.?response|security.?code|verification.?code|one.?time.?code|\botp\b|\bcsrf\b|\bxsrf\b|\btoken\b|auth(?:entication)?.?(?:token|code)|session.?(?:id|token)|\blogin\b|\bsign.?in\b|current.?password|new.?password|\busername\b|authorization|credential|api.?key|private.?key|ক্যাপচা|নিরাপত্তা\s*কોડ|যাচাইকরণ\s*কোড|ওটিপি/i;
const ADDITIONAL_SENSITIVE_HINT_PATTERN =
  /password|passphrase|token|credential|secret|sms.?code|mfa.?code|user.?name/i;
const AUTHENTICATION_AUTOCOMPLETE_VALUES = new Set([
  "current-password",
  "new-password",
  "one-time-code",
  "username",
  "webauthn",
]);
const NON_FIELD_CONTROLS = new Set(["button", "submit", "reset", "image"]);
const HEADING_SELECTOR = "h1, h2, h3, h4, h5, h6";

interface PendingDependentReference {
  descriptor: FormFieldDescriptor;
  parentReference: string;
  sourceReference: boolean;
}

export interface FormDetector {
  scan(): FormDetectionResult;
  getElement(key: string): HTMLElement | undefined;
  observe(
    onChange: (result: FormDetectionResult) => void,
    options?: { maxDurationMs?: number; debounceMs?: number },
  ): () => void;
}

export interface FormDetectorOptions {
  includeConditionallyHiddenControl?: (element: HTMLElement) => boolean;
}

export function createFormDetector(
  document: Document,
  options: FormDetectorOptions = {},
): FormDetector {
  const fieldKeys = new WeakMap<Element, string>();
  const elementsByKey = new Map<string, HTMLElement>();
  const repeatedGroupIds = new WeakMap<Element, Map<string, string>>();
  const scanId = createScanId(document);
  let nextFieldKey = 1;
  let nextRepeatedGroupId = 1;

  function getFieldKey(element: Element): string {
    let key = fieldKeys.get(element);
    if (!key) {
      key = `field-${nextFieldKey}`;
      nextFieldKey += 1;
      fieldKeys.set(element, key);
      elementsByKey.set(key, element as HTMLElement);
    }
    return key;
  }

  function scan(): FormDetectionResult {
    const errors: DetectionError[] = [];
    const elements = Array.from(document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR));
    const forms = Array.from(document.querySelectorAll<HTMLFormElement>("form"));
    const formIdentifiers = new Map<HTMLFormElement, string>();
    const ignoredForms = new Set<HTMLFormElement>();
    const standaloneIdentifiers = new Map<Element, string>();

    forms.forEach((form, index) => {
      formIdentifiers.set(
        form,
        truncateText(form.id || form.getAttribute("name") || `form-${index + 1}`),
      );
      if (isIgnoredForm(form)) {
        ignoredForms.add(form);
      }
    });

    const candidates = elements.filter((element) =>
      isEligibleControl(element, document, ignoredForms, options),
    );
    const limitedCandidates = candidates.slice(0, FIELD_LIMIT);
    if (candidates.length > FIELD_LIMIT) {
      errors.push({
        code: "FIELD_LIMIT_REACHED",
        message: `Detection is limited to the first ${FIELD_LIMIT} eligible controls.`,
      });
    }

    const candidateSet = new Set<Element>(limitedCandidates);
    const fields: FormFieldDescriptor[] = [];
    const dependentReferences: PendingDependentReference[] = [];

    for (const element of limitedCandidates) {
      try {
        const form = element.closest("form");
        const formIdentifier = form
          ? (formIdentifiers.get(form) ?? `form-${forms.indexOf(form) + 1}`)
          : getStandaloneIdentifier(element, standaloneIdentifiers);
        const parentSectionHeading = getParentSectionHeading(element, document);
        const descriptor = describeField({
          element,
          document,
          formIdentifier,
          parentSectionHeading,
          fieldKey: getFieldKey(element),
          repeatedSection: getRepeatedSection(
            element,
            form,
            formIdentifier,
            candidateSet,
            repeatedGroupIds,
            () => {
              const id = `repeat-${nextRepeatedGroupId}`;
              nextRepeatedGroupId += 1;
              return id;
            },
          ),
        });

        fields.push(descriptor);
        if (descriptor.elementTag === "select") {
          dependentReferences.push(
            ...getDependentReferences(element, descriptor),
          );
        }
      } catch {
        errors.push({
          code: "FIELD_INSPECTION_FAILED",
          message: "Some eligible controls could not be inspected.",
        });
      }
    }

    connectDependentDropdowns(fields, dependentReferences);

    const unsupportedFields = fields.filter((field) => field.matchStatus === "unsupported").length;
    const unknownFields = fields.filter((field) => field.matchStatus === "unknown").length;

    return {
      scanId,
      fields,
      totalDetectedFields: fields.length,
      requiredFields: fields.filter((field) => field.required).length,
      matchedCandidateFields: 0,
      unknownFields,
      unsupportedFields,
      matchingAvailable: false,
      detectionErrors: uniqueErrors(errors),
    };
  }

  function observe(
    onChange: (result: FormDetectionResult) => void,
    options: { maxDurationMs?: number; debounceMs?: number } = {},
  ): () => void {
    const Observer = document.defaultView?.MutationObserver;
    const view = document.defaultView;
    const root = document.documentElement;
    if (!Observer || !view || !root) {
      return () => undefined;
    }

    const maxDurationMs = options.maxDurationMs ?? OBSERVER_MAX_DURATION_MS;
    const debounceMs = options.debounceMs ?? OBSERVER_DEBOUNCE_MS;
    let scheduledScan: number | undefined;
    let stopped = false;

    const stop = () => {
      if (stopped) {
        return;
      }
      stopped = true;
      observer.disconnect();
      if (scheduledScan !== undefined) {
        view.clearTimeout(scheduledScan);
      }
      view.clearTimeout(stopTimer);
    };

    const observer = new Observer((records) => {
      if (stopped || !records.some(isRelevantMutation)) {
        return;
      }
      if (scheduledScan !== undefined) {
        return;
      }
      scheduledScan = view.setTimeout(() => {
        scheduledScan = undefined;
        if (!stopped) {
          onChange(scan());
        }
      }, debounceMs);
    });

    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: RELEVANT_ATTRIBUTES,
      characterData: true,
    });
    const stopTimer = view.setTimeout(stop, maxDurationMs);
    return stop;
  }

  function getElement(key: string): HTMLElement | undefined {
    return elementsByKey.get(key);
  }

  return { scan, getElement, observe };
}

function isEligibleControl(
  element: HTMLElement,
  document: Document,
  ignoredForms: ReadonlySet<HTMLFormElement>,
  options: FormDetectorOptions,
): boolean {
  const tagName = element.tagName.toLowerCase();
  if (tagName !== "input" && tagName !== "textarea" && tagName !== "select") {
    return false;
  }

  const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const inputType = tagName === "input" ? (control as HTMLInputElement).type.toLowerCase() : "";
  if (EXCLUDED_INPUT_TYPES.has(inputType) || NON_FIELD_CONTROLS.has(inputType)) {
    return false;
  }
  if (
    (control.disabled && !isPotentialDependentSelect(element, document)) ||
    ("readOnly" in control && control.readOnly)
  ) {
    return false;
  }
  if (
    (!isVisible(element, document) &&
      !isConditionallyVisible(element, document, options.includeConditionallyHiddenControl)) ||
    isInExcludedLandmark(element)
  ) {
    return false;
  }

  const form = element.closest("form");
  if (form && ignoredForms.has(form)) {
    return false;
  }

  const accessibleLabel = getAccessibleLabel(element);
  const sectionHeading = getParentSectionHeading(element, document);
  const autocomplete = (element.getAttribute("autocomplete") ?? "").toLowerCase();
  if (autocomplete.split(/\s+/).some((value) => AUTHENTICATION_AUTOCOMPLETE_VALUES.has(value))) {
    return false;
  }

  const sensitiveHints = [
    inputType,
    element.getAttribute("name") ?? "",
    element.id,
    element.getAttribute("placeholder") ?? "",
    element.getAttribute("aria-label") ?? "",
    accessibleLabel,
    getAriaLabelledByText(element, document),
    element.getAttribute("aria-describedby")
      ? getReferencedText(element.getAttribute("aria-describedby") ?? "", document)
      : "",
    sectionHeading,
    getSecurityContextHints(element),
  ].join(" ");

  if (
    SENSITIVE_HINT_PATTERN.test(sensitiveHints) ||
    ADDITIONAL_SENSITIVE_HINT_PATTERN.test(sensitiveHints)
  ) {
    return false;
  }
  return true;
}

function isPotentialDependentSelect(element: HTMLElement, document: Document): boolean {
  const view = document.defaultView;
  if (!view || !(element instanceof view.HTMLSelectElement)) {
    return false;
  }
  if (
    element.hasAttribute("data-dependent") ||
    element.hasAttribute("data-dependent-on") ||
    element.hasAttribute("data-parent") ||
    element.hasAttribute("data-cascade-from")
  ) {
    return true;
  }
  return [element.name, element.id].some((identifier) =>
    /^(?:(?:present|permanent)_upazila|(?:ssc|hsc)_group|(?:gra|mas)_subject)$/iu.test(
      identifier,
    ),
  );
}

function getSecurityContextHints(element: Element): string {
  const hints: string[] = [];
  let ancestor: Element | null = element;
  let depth = 0;
  while (ancestor && depth < 5) {
    hints.push(
      ancestor.id,
      ancestor.getAttribute("name") ?? "",
      ancestor.getAttribute("class") ?? "",
      ancestor.getAttribute("role") ?? "",
      ancestor.getAttribute("aria-label") ?? "",
      ancestor.getAttribute("title") ?? "",
      ancestor.getAttribute("alt") ?? "",
    );

    if (
      depth > 0 &&
      !ancestor.matches("form, fieldset, section, main, [role='main'], [role='group']") &&
      ancestor.querySelectorAll(CONTROL_SELECTOR).length <= 2
    ) {
      for (const image of Array.from(
        ancestor.querySelectorAll("img[alt], iframe[title], [role='img'][aria-label]"),
      ).slice(0, 5)) {
        hints.push(
          image.getAttribute("alt") ?? "",
          image.getAttribute("title") ?? "",
          image.getAttribute("aria-label") ?? "",
        );
      }
    }

    if (ancestor.matches("form")) {
      break;
    }
    ancestor = ancestor.parentElement;
    depth += 1;
  }
  return hints.join(" ");
}

function isVisible(element: HTMLElement, document: Document): boolean {
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (
      ancestor.hidden ||
      ancestor.getAttribute("aria-hidden")?.toLowerCase() === "true"
    ) {
      return false;
    }

    const style = document.defaultView?.getComputedStyle(ancestor);
    if (
      style?.display === "none" ||
      style?.visibility === "hidden" ||
      style?.visibility === "collapse" ||
      style?.contentVisibility === "hidden"
    ) {
      return false;
    }
  }

  return true;
}

function isConditionallyVisible(
  element: HTMLElement,
  document: Document,
  includeConditionallyHiddenControl: FormDetectorOptions["includeConditionallyHiddenControl"],
): boolean {
  if (!includeConditionallyHiddenControl?.(element)) {
    return false;
  }

  const view = document.defaultView;
  if (!view || element.hidden || element.getAttribute("aria-hidden")?.toLowerCase() === "true") {
    return false;
  }
  const ownStyle = view.getComputedStyle(element);
  if (
    ownStyle.display !== "none" ||
    ownStyle.visibility === "hidden" ||
    ownStyle.visibility === "collapse" ||
    ownStyle.contentVisibility === "hidden"
  ) {
    return false;
  }

  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (
      ancestor.hidden ||
      ancestor.getAttribute("aria-hidden")?.toLowerCase() === "true"
    ) {
      return false;
    }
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

  return true;
}

function isInExcludedLandmark(element: Element): boolean {
  if (element.closest("nav, header, footer, [role='navigation'], [role='search']")) {
    return true;
  }

  const form = element.closest("form");
  if (!form) {
    const input = element as HTMLInputElement;
    const hints = [input.type, input.name, input.id].join(" ");
    return /\bsearch\b|\bquery\b|^q$/i.test(hints);
  }

  return false;
}

function isIgnoredForm(form: HTMLFormElement): boolean {
  const formHints = [
    form.id,
    form.getAttribute("name") ?? "",
    form.getAttribute("role") ?? "",
    form.getAttribute("autocomplete") ?? "",
  ].join(" ");
  if (/\bsearch\b|\blogin\b|\bsign.?in\b|\bauth(?:entication)?\b/i.test(formHints)) {
    return true;
  }
  return Boolean(form.querySelector("input[type='search'], input[name='q'], input[name='query']"));
}

function getAccessibleLabel(element: Element): string {
  const labels: string[] = [];
  const labelElements = "labels" in element
    ? Array.from((element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).labels ?? [])
    : [];
  for (const label of labelElements) {
    const text = label.textContent ?? "";
    if (text.trim()) {
      labels.push(text);
    }
  }

  if (labels.length === 0) {
    const wrappingLabel = element.closest("label");
    if (wrappingLabel?.textContent?.trim()) {
      labels.push(wrappingLabel.textContent);
    }
  }

  return truncateText(uniqueStrings(labels.map(normalizeText)).join(" "));
}

function getAriaLabelledByText(element: Element, document: Document): string {
  const reference = element.getAttribute("aria-labelledby") ?? "";
  return truncateText(getReferencedText(reference, document));
}

function getReferencedText(reference: string, document: Document): string {
  return reference
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .map(normalizeText)
    .filter(Boolean)
    .join(" ");
}

function getParentSectionHeading(element: Element, document: Document): string {
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor.matches("fieldset")) {
      const legend = ancestor.querySelector(":scope > legend");
      if (legend?.textContent?.trim()) {
        return truncateText(normalizeText(legend.textContent));
      }
    }

    if (ancestor.matches("section, [role='group'], form, main, [role='main']")) {
      const headings = Array.from(ancestor.querySelectorAll<HTMLElement>(HEADING_SELECTOR));
      const heading = headings
        .filter((candidate) => {
          const position = candidate.compareDocumentPosition(element);
          const following =
            document.defaultView?.Node.DOCUMENT_POSITION_FOLLOWING ?? 4;
          return Boolean(position & following);
        })
        .at(-1);
      if (heading?.textContent?.trim()) {
        return truncateText(normalizeText(heading.textContent));
      }
    }
  }
  return "";
}

function getStandaloneIdentifier(element: Element, identifiers: Map<Element, string>): string {
  const region = element.closest("main, section, [role='main'], [role='group']") ?? element.ownerDocument.body;
  if (!region) {
    return "standalone";
  }
  let identifier = identifiers.get(region);
  if (!identifier) {
    identifier = `standalone-${identifiers.size + 1}`;
    identifiers.set(region, identifier);
  }
  return identifier;
}

function describeField({
  element,
  document,
  formIdentifier,
  parentSectionHeading,
  fieldKey,
  repeatedSection,
}: {
  element: HTMLElement;
  document: Document;
  formIdentifier: string;
  parentSectionHeading: string;
  fieldKey: string;
  repeatedSection?: RepeatedSectionDescriptor;
}): FormFieldDescriptor {
  const tag = element.tagName.toLowerCase() as FormFieldDescriptor["elementTag"];
  const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const inputType =
    tag === "input"
      ? (control as HTMLInputElement).type.toLowerCase()
      : tag === "select"
        ? (control as HTMLSelectElement).multiple
          ? "select-multiple"
          : "select-one"
        : "textarea";
  const name = truncateText(element.getAttribute("name") ?? "");
  const id = truncateText(element.id);
  const placeholder = truncateText(element.getAttribute("placeholder") ?? "");
  const associatedLabel = getAccessibleLabel(element);
  const ariaLabel = truncateText(
    normalizeText(
      element.getAttribute("aria-label") ?? getAriaLabelledByText(element, document),
    ),
  );
  const nearbyText = getNearbyContextText(element, document);
  const selectOptions = tag === "select" ? getSelectOptions(control as HTMLSelectElement) : [];
  const supported = tag !== "input" || SUPPORTED_INPUT_TYPES.has(inputType);
  const currentValueStatus = getCurrentValueStatus(tag, control, inputType);
  const normalized = normalizeFieldMetadata({
    associatedLabel,
    name,
    id,
    placeholder,
    ariaLabel,
    parentSectionHeading,
    nearbyText,
  });

  return {
    key: fieldKey,
    elementTag: tag,
    inputType,
    name,
    id,
    placeholder,
    associatedLabel,
    ariaLabel,
    nearbyText,
    ...(tag === "input" && ["radio", "checkbox"].includes(inputType)
      ? { choiceValue: truncateText((control as HTMLInputElement).value) }
      : {}),
    required:
      ("required" in control && control.required) ||
      element.getAttribute("aria-required")?.toLowerCase() === "true",
    currentValueStatus,
    selectOptions,
    selectOptionsTruncated:
      tag === "select" && (control as HTMLSelectElement).options.length > OPTION_LIMIT,
    parentSectionHeading,
    formIdentifier,
    domContext: getDomContext(element),
    normalized,
    matchStatus: supported ? "unknown" : "unsupported",
    ...(!supported
      ? {
          unsupportedReason:
            inputType === "file"
              ? "File inputs are listed as unsupported; file contents are never inspected."
              : `Input type "${inputType}" is not supported for future matching.`,
        }
      : {}),
    ...(repeatedSection ? { repeatedSection } : {}),
    dependentDropdown: false,
    controlsDependentDropdowns: false,
  };
}

function getNearbyContextText(element: Element, document: Document): string {
  const describedBy = getReferencedText(element.getAttribute("aria-describedby") ?? "", document);
  const textParts = describedBy ? [describedBy] : [];
  let container = element.parentElement;

  for (let depth = 0; container && depth < 2; depth += 1) {
    const helpElements = Array.from(
      container.querySelectorAll(
        "small, [role='note'], [class*='help'], [class*='hint'], [class*='description']",
      ),
    ).filter((candidate) => candidate !== element);
    for (const helpElement of helpElements.slice(0, 3)) {
      if (helpElement.contains(element)) {
        continue;
      }
      const text = normalizeText(helpElement.textContent ?? "");
      if (text) {
        textParts.push(text);
      }
    }
    container = container.parentElement;
  }

  return truncateText(uniqueStrings(textParts.map(normalizeText)).join(" "));
}

function getSelectOptions(select: HTMLSelectElement): SelectOptionDescriptor[] {
  return Array.from(select.options)
    .slice(0, OPTION_LIMIT)
    .map((option) => ({
      label: truncateText(normalizeText(option.label || option.textContent || "")),
      value: truncateText(option.value),
    }));
}

function getCurrentValueStatus(
  tag: FormFieldDescriptor["elementTag"],
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  inputType: string,
): FormFieldDescriptor["currentValueStatus"] {
  if (tag === "input" && inputType === "file") {
    return "not-applicable";
  }
  if (tag === "input" && (inputType === "radio" || inputType === "checkbox")) {
    return (control as HTMLInputElement).checked ? "set" : "empty";
  }
  if (tag === "select") {
    const select = control as HTMLSelectElement;
    return Array.from(select.selectedOptions).some((option) => option.value.trim().length > 0)
      ? "set"
      : "empty";
  }
  return control.value.trim().length > 0 ? "set" : "empty";
}

function getDomContext(element: Element): FieldDomContext {
  const form = element.closest("form");
  const region = element.closest("fieldset, section, [role='group'], main, [role='main']");
  const ancestorTags: string[] = [];
  for (
    let ancestor = element.parentElement;
    ancestor && ancestor !== form && ancestorTags.length < 5;
    ancestor = ancestor.parentElement
  ) {
    ancestorTags.push(ancestor.tagName.toLowerCase());
  }

  return {
    formRole: form?.getAttribute("role") ?? "",
    regionTag: region?.tagName.toLowerCase() ?? "body",
    regionRole: region?.getAttribute("role") ?? "",
    ancestorTags,
  };
}

function getRepeatedSection(
  element: Element,
  form: HTMLFormElement | null,
  formIdentifier: string,
  candidateSet: ReadonlySet<Element>,
  groupIds: WeakMap<Element, Map<string, string>>,
  createId: () => string,
): RepeatedSectionDescriptor | undefined {
  for (
    let ancestor = element.parentElement;
    ancestor && ancestor !== form;
    ancestor = ancestor.parentElement
  ) {
    if (!isRepeatContainer(ancestor)) {
      continue;
    }

    const parent = ancestor.parentElement;
    if (!parent) {
      continue;
    }
    const classSignature = Array.from(ancestor.classList).sort().join(".");
    const signature = `${ancestor.tagName.toLowerCase()}|${classSignature}|${ancestor.getAttribute("role") ?? ""}`;
    const siblings = Array.from(parent.children).filter((sibling) => {
      if (sibling.tagName !== ancestor.tagName) {
        return false;
      }
      return (
        Array.from(sibling.classList).sort().join(".") === classSignature &&
        (sibling.getAttribute("role") ?? "") === (ancestor.getAttribute("role") ?? "")
      );
    });
    const repeatedSiblings = siblings.filter((sibling) => countEligibleDescendants(sibling, candidateSet) >= 2);
    if (repeatedSiblings.length < 2) {
      continue;
    }

    let parentGroups = groupIds.get(parent);
    if (!parentGroups) {
      parentGroups = new Map();
      groupIds.set(parent, parentGroups);
    }
    let groupId = parentGroups.get(signature);
    if (!groupId) {
      groupId = `${formIdentifier}.${createId()}`;
      parentGroups.set(signature, groupId);
    }

    return {
      groupId,
      index: repeatedSiblings.indexOf(ancestor) + 1,
      count: repeatedSiblings.length,
    };
  }
  return undefined;
}

function isRepeatContainer(element: Element): boolean {
  if (element.matches("fieldset, section, [role='group']")) {
    return true;
  }
  return element.tagName.toLowerCase() === "div" && element.classList.length > 0;
}

function countEligibleDescendants(element: Element, candidates: ReadonlySet<Element>): number {
  let count = candidates.has(element) ? 1 : 0;
  for (const child of Array.from(element.querySelectorAll(CONTROL_SELECTOR))) {
    if (candidates.has(child)) {
      count += 1;
      if (count >= 2) {
        return count;
      }
    }
  }
  return count;
}

function getDependentReferences(
  element: Element,
  descriptor: FormFieldDescriptor,
): PendingDependentReference[] {
  const dependentReference =
    element.getAttribute("data-dependent-on") ??
    element.getAttribute("data-parent") ??
    element.getAttribute("data-cascade-from");
  const references: PendingDependentReference[] = [];

  if (dependentReference || element.hasAttribute("data-dependent")) {
    descriptor.dependentDropdown = true;
    if (dependentReference) {
      references.push({
        descriptor,
        parentReference: dependentReference.trim().replace(/^#/, ""),
        sourceReference: false,
      });
    }
  }

  const controls = element.getAttribute("aria-controls") ?? element.getAttribute("data-target") ?? "";
  for (const reference of controls.split(/[\s,]+/).filter(Boolean)) {
    references.push({
      descriptor,
      parentReference: reference.replace(/^#/, ""),
      sourceReference: true,
    });
  }
  return references;
}

function connectDependentDropdowns(
  fields: FormFieldDescriptor[],
  references: PendingDependentReference[],
): void {
  const selects = fields.filter((field) => field.elementTag === "select");
  for (const reference of references) {
    const target = selects.find(
      (field) =>
        field.key !== reference.descriptor.key &&
        (field.id === reference.parentReference || field.name === reference.parentReference),
    );
    if (!target) {
      continue;
    }

    if (reference.sourceReference) {
      target.dependentDropdown = true;
      target.dependentOnFieldKey = reference.descriptor.key;
      reference.descriptor.controlsDependentDropdowns = true;
    } else {
      reference.descriptor.dependentDropdown = true;
      reference.descriptor.dependentOnFieldKey = target.key;
    }
  }
}

function normalizeFieldMetadata({
  associatedLabel,
  name,
  id,
  placeholder,
  ariaLabel,
  parentSectionHeading,
  nearbyText,
}: {
  associatedLabel: string;
  name: string;
  id: string;
  placeholder: string;
  ariaLabel: string;
  parentSectionHeading: string;
  nearbyText: string;
}): NormalizedFieldMetadata {
  const combinedText = normalizeForMatching(
    [
      associatedLabel,
      name,
      id,
      placeholder,
      ariaLabel,
      parentSectionHeading,
      nearbyText,
    ].join(" "),
  );
  return {
    label: normalizeForMatching(associatedLabel),
    name: normalizeForMatching(name),
    id: normalizeForMatching(id),
    placeholder: normalizeForMatching(placeholder),
    ariaLabel: normalizeForMatching(ariaLabel),
    sectionHeading: normalizeForMatching(parentSectionHeading),
    nearbyText: normalizeForMatching(nearbyText),
    combinedText,
    tokens: uniqueStrings(combinedText.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []),
  };
}

function normalizeForMatching(value: string): string {
  return normalizeText(value).normalize("NFKC").toLocaleLowerCase();
}

function createScanId(document: Document): string {
  const cryptoApi = document.defaultView?.crypto;
  return cryptoApi?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function normalizeText(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function truncateText(value: string): string {
  return normalizeText(value).slice(0, TEXT_LIMIT);
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function uniqueErrors(errors: DetectionError[]): DetectionError[] {
  return [...new Map(errors.map((error) => [error.code, error])).values()];
}

function isRelevantMutation(record: MutationRecord): boolean {
  if (record.type === "characterData") {
    return Boolean(record.target.parentElement?.closest(`label, legend, ${HEADING_SELECTOR}`));
  }

  if (record.type === "attributes") {
    const target = record.target as Element;
    if (target.matches(CONTROL_SELECTOR) || target.matches(`label, legend, ${HEADING_SELECTOR}`)) {
      return true;
    }
    if (["class", "hidden", "aria-hidden", "style"].includes(record.attributeName ?? "")) {
      return Boolean(target.querySelector(CONTROL_SELECTOR));
    }
    return false;
  }

  return [...record.addedNodes, ...record.removedNodes].some((node) => {
    if (node.nodeType !== 1) {
      return false;
    }
    const element = node as Element;
    return (
      element.matches(`${CONTROL_SELECTOR}, label, legend, ${HEADING_SELECTOR}`) ||
      Boolean(element.querySelector(`${CONTROL_SELECTOR}, label, legend, ${HEADING_SELECTOR}`))
    );
  });
}
