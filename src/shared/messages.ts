import type { FormDetectionResult } from "../detection/types";
import type { SiteMappingContext } from "../adapters/website-context";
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
}

export interface ScanFormMessage {
  type: "SCAN_FORM";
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
    (value.optionFieldKey === undefined || typeof value.optionFieldKey === "string") &&
    (value.dependentOnFieldKey === undefined || typeof value.dependentOnFieldKey === "string") &&
    (value.dependentOptionTimeoutMs === undefined ||
      (isNonNegativeInteger(value.dependentOptionTimeoutMs) &&
        value.dependentOptionTimeoutMs <= 30_000))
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
