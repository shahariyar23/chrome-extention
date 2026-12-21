import type {
  ProfileFieldAliasRule,
  ProfileOptionAliasRule,
} from "../matching/types";
import type { FormFieldDescriptor } from "../detection/types";
import type { SiteMappingContext } from "./website-context";

export interface FormFingerprintRule {
  minimumFieldCount: number;
  requiredNameGroups: string[][];
  formIdentifier?: string;
}

export interface DependentFieldRule {
  parentNames: string[];
  childNames: string[];
  timeoutMs: number;
}

export interface RepeatedSectionRule {
  id: string;
  fieldNamePattern: RegExp;
  addMoreButtonText: string;
  maximumPreparedRows: number;
}

export interface WebsiteAdapter {
  id: string;
  version: number;
  hostnames: readonly string[];
  pathPatterns: readonly RegExp[];
  fingerprint: FormFingerprintRule;
  fieldAliases: readonly ProfileFieldAliasRule[];
  optionAliases: readonly ProfileOptionAliasRule[];
  reviewProfileFields: readonly string[];
  conditionallyHiddenFieldNames?: readonly string[];
  dependentFields: readonly DependentFieldRule[];
  repeatedSections: readonly RepeatedSectionRule[];
  optionalSections: readonly {
    id: string;
    controlName: string;
    requiredProfilePath: string;
  }[];
  applyFieldHints(fields: FormFieldDescriptor[]): FormFieldDescriptor[];
  getExperienceRowCount(fields: FormFieldDescriptor[]): number;
  prepareRepeatedRows(
    document: Document,
    sectionId: string,
    additionalRows: number,
  ): number;
}

export type AdapterResolution =
  | {
      status: "matched";
      adapter: WebsiteAdapter;
      context: SiteMappingContext;
      fingerprint: string;
    }
  | {
      status: "mismatch";
      context: SiteMappingContext;
      fingerprint: string;
      reason: string;
    }
  | {
      status: "unregistered";
      context: SiteMappingContext;
      fingerprint: string;
      reason: string;
    };
