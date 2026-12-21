import type { FormFieldDescriptor, SelectOptionDescriptor } from "../detection/types";

export interface MatchingPreferences {
  highConfidenceThreshold: number;
  reviewConfidenceThreshold: number;
}

export const DEFAULT_MATCHING_PREFERENCES: MatchingPreferences = {
  highConfidenceThreshold: 0.9,
  reviewConfidenceThreshold: 0.65,
};

export type MatchProposalStatus = "high" | "review" | "unknown" | "unsupported";
export type ProfileValueKind = "text" | "email" | "telephone" | "date" | "number" | "boolean";
export type OptionMatchStatus = "not-required" | "matched" | "ambiguous" | "unavailable";

export interface MatchCandidate {
  profileKey: string;
  profileLabel: string;
  value: string;
  confidence: number;
  reason: string;
  optionMatchStatus: OptionMatchStatus;
  optionValue?: string;
  optionLabel?: string;
  optionFieldKey?: string;
  matchingOptions: Array<SelectOptionDescriptor & { fieldKey?: string }>;
  valueKind: ProfileValueKind;
}

export interface ProfileValueCandidateData {
  profileKey: string;
  profileLabel: string;
  value: string;
  valueKind: ProfileValueKind;
  aliases: string[];
  genericAliases: string[];
  contextTerms: string[];
  scope: string;
}

export interface ProfileFieldAliasRule {
  profileField: string;
  aliases?: readonly string[];
  fieldNamePattern?: RegExp;
  requiredContextTerms?: readonly string[];
  requiredCandidateContextTerms?: readonly string[];
  repeatedRecordIndex?: boolean;
}

export interface ProfileOptionAliasRule {
  profileField: string;
  optionAliases?: readonly string[];
  valueAliases?: Readonly<Record<string, readonly string[]>>;
  requiredContextTerms?: readonly string[];
}

export interface ApprovedFieldMapping {
  fieldSignature: string;
  profileKey: string;
  optionSignature?: string;
}

export interface MatchingRuleOverrides {
  fieldAliases?: readonly ProfileFieldAliasRule[];
  optionAliases?: readonly ProfileOptionAliasRule[];
  approvedMappings?: readonly ApprovedFieldMapping[];
  approvedMappingsRequireReview?: boolean;
  includeEmptyValues?: boolean;
  reviewProfileFields?: readonly string[];
  extraCandidates?: readonly ProfileValueCandidateData[];
  excludeProfileFields?: readonly string[];
}

export interface MatchProposal {
  id: string;
  fieldSignature: string;
  fieldKeys: string[];
  fieldLabel: string;
  fieldType: string;
  status: MatchProposalStatus;
  confidence: number;
  reason: string;
  candidates: MatchCandidate[];
  selectedProfileKey?: string;
  matchingOptions: Array<SelectOptionDescriptor & { fieldKey?: string }>;
  dependentOnFieldKey?: string;
  dependentOptionTimeoutMs?: number;
}

export interface FillInstruction {
  proposalId: string;
  fieldKeys: string[];
  profileKey: string;
  value: string;
  valueKind: ProfileValueKind;
  confidence: number;
  optionValue?: string;
  optionLabel?: string;
  optionFieldKey?: string;
  dependentOnFieldKey?: string;
  dependentOptionTimeoutMs?: number;
  dependentFieldKeys?: string[];
}

export interface ReviewChoice {
  profileKey: string;
  approved: boolean;
  optionValue?: string;
  optionFieldKey?: string;
}

export interface FillOperationResult {
  success: boolean;
  filledFieldCount: number;
  skippedFieldCount: number;
  errors: string[];
  undoAvailable: boolean;
}

export interface FillFormMessage {
  type: "FILL_FORM";
  scanId: string;
  instructions: FillInstruction[];
}

export interface UndoFillMessage {
  type: "UNDO_FILL";
  scanId: string;
}

export interface FillActiveTabMessage {
  type: "FILL_ACTIVE_TAB";
  tabId: number;
  scanId: string;
  instructions: FillInstruction[];
}

export interface UndoActiveTabMessage {
  type: "UNDO_ACTIVE_TAB";
  tabId: number;
  scanId: string;
}

export interface FillFormResponse extends FillOperationResult {}

export type FillActiveTabResponse =
  | { success: true; result: FillOperationResult }
  | { success: false; error: string };

export interface FillFormUpdateMessage {
  type: "FILL_FORM_UPDATE";
  scanId: string;
  result: FillOperationResult;
}

export interface FormFieldGroup {
  id: string;
  fieldSignature: string;
  fields: FormFieldDescriptor[];
  label: string;
  fieldType: string;
  matchingText: string;
  contextText: string;
  repeatedSectionIndex?: number;
  dependentOnFieldKey?: string;
  dependentOptionTimeoutMs?: number;
  options: Array<SelectOptionDescriptor & { fieldKey?: string }>;
}
