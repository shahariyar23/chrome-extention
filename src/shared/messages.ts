import type { FormDetectionResult } from "../detection/types";
import type { SiteMappingContext } from "../adapters/website-context";
import type { FormFieldDescriptor } from "../detection/types";
import type {
  LearningPreview,
  LearningSaveResult,
} from "../learning/profile-learning";
import type {
  FillActiveTabMessage,
  FillActiveTabResponse,
  FillFormMessage,
  FillFormResponse,
  FillInstruction,
  UndoActiveTabMessage,
  UndoFillMessage,
} from "../matching/types";

export interface ScanActiveTabMessage {
  type: "SCAN_ACTIVE_TAB";
  force?: boolean;
}

export interface ScanFormMessage {
  type: "SCAN_FORM";
  force?: boolean;
}

export interface ScanFormResponse {
  result: FormDetectionResult;
  undoAvailable: boolean;
}

export interface PrepareNdrExperienceRowsMessage {
  type: "PREPARE_NDR_EXPERIENCE_ROWS";
  tabId: number;
  sectionId: "employment";
  additionalRows: number;
}

export interface PrepareNdrExperienceRowsContentMessage {
  type: "PREPARE_NDR_EXPERIENCE_ROWS";
  sectionId: "employment";
  additionalRows: number;
}

export type PrepareNdrExperienceRowsResponse =
  | { success: true; rowsAdded: number }
  | { success: false; error: string };

export type ScanActiveTabResponse =
  | {
      success: true;
      result: FormDetectionResult;
      tabId: number;
      undoAvailable: boolean;
      siteContext: SiteMappingContext;
    }
  | { success: false; error: string };

export interface ScanFormUpdateMessage {
  type: "SCAN_FORM_UPDATE";
  result: FormDetectionResult;
  undoAvailable: boolean;
}

export interface ProfileLearningPreviewMessage {
  type: "PROFILE_LEARNING_PREVIEW";
  formFields: FormFieldDescriptor[];
  fields: Array<{
    id: string;
    fields: FormFieldDescriptor[];
    value?: string;
  }>;
  includeSensitiveIds: string[];
}

export interface ProfileLearningSaveMessage {
  type: "SAVE_LEARNED_PROFILE_VALUES";
  formFields: FormFieldDescriptor[];
  fields: Array<{
    id: string;
    fields: FormFieldDescriptor[];
    value?: string;
  }>;
  includeSensitiveIds: string[];
  replaceConflictIds: string[];
}

export type ProfileLearningResponse =
  | { success: true; preview: LearningPreview }
  | { success: true; result: LearningSaveResult }
  | { success: false; error: string };

export function isFormDetectionResult(value: unknown): value is FormDetectionResult {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.scanId === "string" &&
    Array.isArray(value.fields) &&
    value.fields.every(
      (field) =>
        isRecord(field) &&
        typeof field.key === "string" &&
        typeof field.elementTag === "string" &&
        typeof field.inputType === "string" &&
        (field.matchStatus === "unknown" || field.matchStatus === "unsupported"),
    ) &&
    isNonNegativeInteger(value.totalDetectedFields) &&
    isNonNegativeInteger(value.requiredFields) &&
    isNonNegativeInteger(value.matchedCandidateFields) &&
    isNonNegativeInteger(value.unknownFields) &&
    isNonNegativeInteger(value.unsupportedFields) &&
    value.matchingAvailable === false &&
    Array.isArray(value.detectionErrors)
  );
}

export function isScanFormUpdateMessage(value: unknown): value is ScanFormUpdateMessage {
  return (
    isRecord(value) &&
    value.type === "SCAN_FORM_UPDATE" &&
    isFormDetectionResult(value.result) &&
    typeof value.undoAvailable === "boolean"
  );
}

export function isProfileLearningPreviewMessage(
  value: unknown,
): value is ProfileLearningPreviewMessage {
  return (
    isRecord(value) &&
    value.type === "PROFILE_LEARNING_PREVIEW" &&
    isLearningFormFields(value.formFields) &&
    isLearningInputs(value.fields) &&
    isIdList(value.includeSensitiveIds)
  );
}

export function isProfileLearningSaveMessage(
  value: unknown,
): value is ProfileLearningSaveMessage {
  return (
    isRecord(value) &&
    value.type === "SAVE_LEARNED_PROFILE_VALUES" &&
    isLearningFormFields(value.formFields) &&
    isLearningInputs(value.fields) &&
    isIdList(value.includeSensitiveIds) &&
    isIdList(value.replaceConflictIds)
  );
}

export function isProfileLearningResponse(value: unknown): value is ProfileLearningResponse {
  if (!isRecord(value) || typeof value.success !== "boolean") {
    return false;
  }
  if (!value.success) {
    return typeof value.error === "string";
  }
  if (isRecord(value.preview)) {
    return (
      Array.isArray(value.preview.items) &&
      isNonNegativeInteger(value.preview.ignoredFieldCount) &&
      isNonNegativeInteger(value.preview.newRecordCount) &&
      isNonNegativeInteger(value.preview.updateCount) &&
      isNonNegativeInteger(value.preview.conflictCount)
    );
  }
  return (
    isRecord(value.result) &&
    isNonNegativeInteger(value.result.savedFieldCount) &&
    isNonNegativeInteger(value.result.addedRecordCount) &&
    isNonNegativeInteger(value.result.skippedFieldCount)
  );
}

export function isScanActiveTabResponse(value: unknown): value is ScanActiveTabResponse {
  if (!isRecord(value) || typeof value.success !== "boolean") {
    return false;
  }
  return value.success
    ? isFormDetectionResult(value.result) &&
        isNonNegativeInteger(value.tabId) &&
        typeof value.undoAvailable === "boolean" &&
        isSiteMappingContext(value.siteContext)
    : typeof value.error === "string";
}

export function isScanActiveTabMessage(value: unknown): value is ScanActiveTabMessage {
  return (
    isRecord(value) &&
    value.type === "SCAN_ACTIVE_TAB" &&
    (value.force === undefined || typeof value.force === "boolean")
  );
}

export function isPrepareNdrExperienceRowsMessage(
  value: unknown,
): value is PrepareNdrExperienceRowsMessage {
  return (
    isRecord(value) &&
    value.type === "PREPARE_NDR_EXPERIENCE_ROWS" &&
    isNonNegativeInteger(value.tabId) &&
    value.sectionId === "employment" &&
    isNonNegativeInteger(value.additionalRows) &&
    value.additionalRows > 0 &&
    value.additionalRows <= 10
  );
}

export function isPrepareNdrExperienceRowsContentMessage(
  value: unknown,
): value is PrepareNdrExperienceRowsContentMessage {
  return (
    isRecord(value) &&
    value.type === "PREPARE_NDR_EXPERIENCE_ROWS" &&
    value.sectionId === "employment" &&
    isNonNegativeInteger(value.additionalRows) &&
    value.additionalRows > 0 &&
    value.additionalRows <= 10
  );
}

export function isPrepareNdrExperienceRowsResponse(
  value: unknown,
): value is PrepareNdrExperienceRowsResponse {
  return (
    isRecord(value) &&
    typeof value.success === "boolean" &&
    (value.success
      ? isNonNegativeInteger(value.rowsAdded)
      : typeof value.error === "string")
  );
}

export function isFillActiveTabMessage(value: unknown): value is FillActiveTabMessage {
  return (
    isRecord(value) &&
    value.type === "FILL_ACTIVE_TAB" &&
    isNonNegativeInteger(value.tabId) &&
    typeof value.scanId === "string" &&
    Array.isArray(value.instructions) &&
    value.instructions.every(isFillInstruction)
  );
}

export function isUndoActiveTabMessage(value: unknown): value is UndoActiveTabMessage {
  return (
    isRecord(value) &&
    value.type === "UNDO_ACTIVE_TAB" &&
    isNonNegativeInteger(value.tabId) &&
    typeof value.scanId === "string"
  );
}

export function isFillFormMessage(value: unknown): value is FillFormMessage {
  return (
    isRecord(value) &&
    value.type === "FILL_FORM" &&
    typeof value.scanId === "string" &&
    Array.isArray(value.instructions) &&
    value.instructions.every(isFillInstruction)
  );
}

export function isFillFormResponse(value: unknown): value is FillFormResponse {
  return (
    isRecord(value) &&
    typeof value.success === "boolean" &&
    isNonNegativeInteger(value.filledFieldCount) &&
    isNonNegativeInteger(value.skippedFieldCount) &&
    Array.isArray(value.errors) &&
    value.errors.every((error) => typeof error === "string") &&
    typeof value.undoAvailable === "boolean"
  );
}

export function isUndoFillMessage(value: unknown): value is UndoFillMessage {
  return isRecord(value) && value.type === "UNDO_FILL" && typeof value.scanId === "string";
}

export function isFillActiveTabResponse(value: unknown): value is FillActiveTabResponse {
  if (!isRecord(value) || typeof value.success !== "boolean") {
    return false;
  }
  if (!value.success) {
    return typeof value.error === "string";
  }
  if (!isRecord(value.result)) {
    return false;
  }
  return (
    typeof value.result.success === "boolean" &&
    isNonNegativeInteger(value.result.filledFieldCount) &&
    isNonNegativeInteger(value.result.skippedFieldCount) &&
    Array.isArray(value.result.errors) &&
    value.result.errors.every((error) => typeof error === "string") &&
    typeof value.result.undoAvailable === "boolean"
  );
}

function isFillInstruction(value: unknown): value is FillInstruction {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.proposalId === "string" &&
    Array.isArray(value.fieldKeys) &&
    value.fieldKeys.length > 0 &&
    value.fieldKeys.every((key) => typeof key === "string") &&
    typeof value.profileKey === "string" &&
    typeof value.value === "string" &&
    ["text", "email", "telephone", "date", "number", "boolean"].includes(String(value.valueKind)) &&
    typeof value.confidence === "number" &&
    value.confidence >= 0 &&
    value.confidence <= 1 &&
    (value.optionValue === undefined || typeof value.optionValue === "string") &&
    (value.optionLabel === undefined || typeof value.optionLabel === "string") &&
    (value.optionFieldKey === undefined || typeof value.optionFieldKey === "string") &&
    (value.dependentOnFieldKey === undefined || typeof value.dependentOnFieldKey === "string") &&
    (value.dependentFieldKeys === undefined ||
      (Array.isArray(value.dependentFieldKeys) &&
        value.dependentFieldKeys.length <= 500 &&
        value.dependentFieldKeys.every((key) => typeof key === "string"))) &&
    (value.dependentOptionTimeoutMs === undefined ||
      (isNonNegativeInteger(value.dependentOptionTimeoutMs) &&
        value.dependentOptionTimeoutMs <= 30_000))
  );
}

function isLearningInputs(value: unknown): value is ProfileLearningPreviewMessage["fields"] {
  return (
    Array.isArray(value) &&
    value.length <= 200 &&
    value.every((input) => {
      if (
        !isRecord(input) ||
        typeof input.id !== "string" ||
        !/^field-v1-[0-9a-f]{16}$/u.test(input.id) ||
        !Array.isArray(input.fields) ||
        input.fields.length === 0 ||
        input.fields.length > 30 ||
        (input.value !== undefined &&
          (typeof input.value !== "string" || input.value.length > 5000))
      ) {
        return false;
      }
      return input.fields.every(isLearningFieldDescriptor);
    })
  );
}

function isLearningFormFields(value: unknown): value is FormFieldDescriptor[] {
  return Array.isArray(value) && value.length <= 2000 && value.every(isLearningFieldDescriptor);
}

function isLearningFieldDescriptor(value: unknown): value is FormFieldDescriptor {
  if (
    !isRecord(value) ||
    typeof value.key !== "string" ||
    !["input", "textarea", "select"].includes(String(value.elementTag)) ||
    typeof value.inputType !== "string" ||
    typeof value.name !== "string" ||
    typeof value.id !== "string" ||
    typeof value.placeholder !== "string" ||
    typeof value.associatedLabel !== "string" ||
    typeof value.ariaLabel !== "string" ||
    typeof value.nearbyText !== "string" ||
    typeof value.required !== "boolean" ||
    !["empty", "set", "not-applicable"].includes(String(value.currentValueStatus)) ||
    !Array.isArray(value.selectOptions) ||
    typeof value.selectOptionsTruncated !== "boolean" ||
    typeof value.parentSectionHeading !== "string" ||
    typeof value.formIdentifier !== "string" ||
    !isRecord(value.domContext) ||
    !isRecord(value.normalized) ||
    (value.matchStatus !== "unknown" && value.matchStatus !== "unsupported") ||
    typeof value.dependentDropdown !== "boolean" ||
    typeof value.controlsDependentDropdowns !== "boolean"
  ) {
    return false;
  }
  return (
    value.selectOptions.length <= 100 &&
    value.selectOptions.every(
      (option) =>
        isRecord(option) &&
        typeof option.label === "string" &&
        typeof option.value === "string",
    ) &&
    typeof value.normalized.label === "string" &&
    typeof value.normalized.name === "string" &&
    typeof value.normalized.id === "string" &&
    typeof value.normalized.placeholder === "string" &&
    typeof value.normalized.ariaLabel === "string" &&
    typeof value.normalized.sectionHeading === "string" &&
    typeof value.normalized.nearbyText === "string" &&
    typeof value.normalized.combinedText === "string" &&
    Array.isArray(value.normalized.tokens) &&
    value.normalized.tokens.every((token) => typeof token === "string")
  );
}

function isIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= 200 &&
    value.every((id) => typeof id === "string" && /^field-v1-[0-9a-f]{16}$/u.test(id))
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSiteMappingContext(value: unknown): value is SiteMappingContext {
  return (
    isRecord(value) &&
    typeof value.hostname === "string" &&
    typeof value.pathname === "string" &&
    value.pathname.startsWith("/") &&
    !value.pathname.includes("?") &&
    !value.pathname.includes("#")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
