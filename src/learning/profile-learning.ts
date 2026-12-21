import type { FormFieldDescriptor } from "../detection/types";
import {
  DEFAULT_MATCHING_PREFERENCES,
  type MatchingRuleOverrides,
  type MatchCandidate,
} from "../matching/types.ts";
import { matchProfileToFields } from "../matching/match-fields.ts";
import { createFieldSignature } from "../matching/field-signatures.ts";
import { z } from "zod";
import {
  createEducationRecord,
  createEmploymentRecord,
  createQualificationRecord,
  profileSchema,
  type PersonalProfile,
} from "../profile/schema.ts";

const EXACT_MATCH_REASONS = new Set([
  "Website adapter field alias match.",
  "Exact field key or alias match.",
  "Previously approved mapping for this form.",
]);
const SENSITIVE_PROFILE_KEY =
  /^personal\.(?:dateOfBirth|nidNumber|birthRegistrationNumber|passportNumber)$/u;
const emailSchema = z.email();

export interface LearningFieldInput {
  id: string;
  fields: FormFieldDescriptor[];
  value?: string;
}

export type LearningItemStatus =
  | "new"
  | "update"
  | "conflict"
  | "same"
  | "awaiting-value"
  | "needs-sensitive-opt-in"
  | "unmapped"
  | "invalid";

export interface LearningPreviewItem {
  id: string;
  sourceLabel: string;
  profileLabel: string;
  status: LearningItemStatus;
  sensitive: boolean;
  groupLabel?: string;
  currentValuePreview?: string;
  incomingValuePreview?: string;
  reason?: string;
}

export interface LearningPreview {
  items: LearningPreviewItem[];
  ignoredFieldCount: number;
  newRecordCount: number;
  updateCount: number;
  conflictCount: number;
}

export interface LearningSaveOptions {
  includeSensitiveIds: readonly string[];
  replaceConflictIds: readonly string[];
}

export interface LearningSaveResult {
  savedFieldCount: number;
  addedRecordCount: number;
  skippedFieldCount: number;
}

export function getActionableLearningItems(
  preview: LearningPreview,
): LearningPreviewItem[] {
  return preview.items.filter((item) =>
    ["new", "update", "conflict", "needs-sensitive-opt-in"].includes(item.status),
  );
}

interface NewRecordTarget {
  collection: "education" | "employment" | "otherQualifications";
  label: string;
}

interface PlannedItem {
  preview: LearningPreviewItem;
  profileKey: string;
  value?: string;
  newRecord?: NewRecordTarget;
}

interface MatchingProfile {
  profile: PersonalProfile;
  newRecords: Map<string, NewRecordTarget>;
}

export function createLearningPreview(
  profile: PersonalProfile,
  inputs: LearningFieldInput[],
  rules: MatchingRuleOverrides = {},
  includeSensitiveIds: ReadonlySet<string> = new Set(),
): LearningPreview {
  const plan = createPlan(profile, inputs, rules, includeSensitiveIds);
  const items = plan.items.map((item) => item.preview);
  return {
    items,
    ignoredFieldCount: plan.ignoredFieldCount,
    newRecordCount: new Set(
      plan.items
        .filter((item) => item.newRecord && item.preview.status === "new")
        .map((item) => item.profileKey.split(".")[1]),
    ).size,
    updateCount: items.filter((item) => item.status === "update").length,
    conflictCount: items.filter((item) => item.status === "conflict").length,
  };
}

export async function saveLearnedProfileValues(
  store: {
    updateExistingProfile(
      update: (current: PersonalProfile) => PersonalProfile,
    ): Promise<PersonalProfile>;
  },
  inputs: LearningFieldInput[],
  rules: MatchingRuleOverrides = {},
  options: LearningSaveOptions,
): Promise<LearningSaveResult> {
  let result: LearningSaveResult = {
    savedFieldCount: 0,
    addedRecordCount: 0,
    skippedFieldCount: inputs.length,
  };
  const includeSensitiveIds = new Set(options.includeSensitiveIds);
  const replaceConflictIds = new Set(options.replaceConflictIds);

  await store.updateExistingProfile((current) => {
    const plan = createPlan(current, inputs, rules, includeSensitiveIds);
    const accepted = plan.items.filter((item) => {
      if (item.preview.status === "new" || item.preview.status === "update") {
        return true;
      }
      return item.preview.status === "conflict" && replaceConflictIds.has(item.preview.id);
    });
    const next = structuredClone(current);
    const recordIds = new Map<string, string>();
    let addedRecordCount = 0;

    for (const item of accepted) {
      const parts = item.profileKey.split(".");
      if (item.newRecord) {
        const syntheticId = parts[1];
        if (!syntheticId) {
          continue;
        }
        let recordId = recordIds.get(syntheticId);
        if (!recordId) {
          if (item.newRecord.collection === "education") {
            const record = createEducationRecord();
            recordId = record.id;
            next.education.push(record);
          } else if (item.newRecord.collection === "employment") {
            const record = createEmploymentRecord();
            recordId = record.id;
            next.employment.push(record);
          } else {
            const record = createQualificationRecord();
            recordId = record.id;
            next.otherQualifications.push(record);
          }
          recordIds.set(syntheticId, recordId);
          addedRecordCount += 1;
        }
        parts[1] = recordId;
      }

      if (item.value === undefined) {
        continue;
      }
      setProfileValue(next, parts, item.value);
    }

    const parsed = profileSchema.parse(next);
    result = {
      savedFieldCount: accepted.filter((item) => item.value !== undefined).length,
      addedRecordCount,
      skippedFieldCount: Math.max(0, inputs.length - accepted.length),
    };
    return parsed;
  });

  return result;
}

function createPlan(
  profile: PersonalProfile,
  inputs: LearningFieldInput[],
  rules: MatchingRuleOverrides,
  includeSensitiveIds: ReadonlySet<string>,
): { items: PlannedItem[]; ignoredFieldCount: number } {
  const matchingProfile = createMatchingProfile(profile, inputs);
  const fields = inputs.flatMap((input) => input.fields);
  const proposals = matchProfileToFields(
    fields,
    matchingProfile.profile,
    DEFAULT_MATCHING_PREFERENCES,
    {
      ...rules,
      includeEmptyValues: true,
      approvedMappingsRequireReview: false,
    },
  );
  const planned: PlannedItem[] = [];
  let ignoredFieldCount = 0;

  for (const input of inputs) {
    if (input.id !== createFieldSignature(input.fields)) {
      ignoredFieldCount += 1;
      planned.push(
        unmappedItem(input, input.fields[0]?.associatedLabel ?? "Form field", "Field metadata changed."),
      );
      continue;
    }
    const proposal = proposals.find((candidate) =>
      candidate.fieldKeys.some((key) => input.fields.some((field) => field.key === key)),
    );
    const match = getExactCandidate(proposal?.candidates ?? []);
    if (!proposal || !match || isDerivedProfileKey(match.profileKey)) {
      ignoredFieldCount += 1;
      planned.push(
        unmappedItem(
          input,
          proposal?.fieldLabel ?? input.fields[0]?.associatedLabel ?? "Form field",
          "No unique high-confidence profile mapping was found.",
        ),
      );
      continue;
    }

    const generatedRecord = matchingProfile.newRecords.get(getRecordId(match.profileKey));
    const sensitive = SENSITIVE_PROFILE_KEY.test(match.profileKey);
    const sourceLabel = proposal.fieldLabel || input.fields[0]?.associatedLabel || "Form field";
    if (
      sensitive &&
      ["select-one", "select-multiple", "radio-group", "radio", "checkbox"].includes(
        proposal.fieldType,
      )
    ) {
      ignoredFieldCount += 1;
      planned.push(
        unmappedItem(input, sourceLabel, "Sensitive identifiers are not learned from choice controls."),
      );
      continue;
    }
    if (sensitive && !includeSensitiveIds.has(input.id)) {
      planned.push({
        preview: {
          id: input.id,
          sourceLabel,
          profileLabel: match.profileLabel,
          status: "needs-sensitive-opt-in",
          sensitive: true,
          ...(generatedRecord ? { groupLabel: generatedRecord.label } : {}),
        },
        profileKey: match.profileKey,
        newRecord: generatedRecord,
      });
      continue;
    }

    if (input.value === undefined) {
      planned.push({
        preview: {
          id: input.id,
          sourceLabel,
          profileLabel: match.profileLabel,
          status: "awaiting-value",
          sensitive,
          ...(generatedRecord ? { groupLabel: generatedRecord.label } : {}),
        },
        profileKey: match.profileKey,
        newRecord: generatedRecord,
      });
      continue;
    }

    const value = input.value?.trim();
    if (value === undefined || value === "") {
      ignoredFieldCount += 1;
      planned.push(
        unmappedItem(input, sourceLabel, "The changed field is empty."),
      );
      continue;
    }

    const normalized = normalizeLearnedValue(match.profileKey, value);
    if (normalized === undefined) {
      ignoredFieldCount += 1;
      planned.push(
        unmappedItem(input, sourceLabel, "The value does not match the profile field format."),
      );
      continue;
    }

    const currentValue = getProfileValue(profile, match.profileKey, matchingProfile.newRecords);
    const currentText = currentValue === undefined ? "" : String(currentValue);
    const status: LearningItemStatus =
      currentText === ""
        ? generatedRecord
          ? "new"
          : "update"
        : valuesEqual(currentText, String(normalized))
          ? "same"
          : "conflict";
    planned.push({
      preview: {
        id: input.id,
        sourceLabel,
        profileLabel: match.profileLabel,
        status,
        sensitive,
        ...(generatedRecord ? { groupLabel: generatedRecord.label } : {}),
        ...(status === "conflict"
          ? {
              currentValuePreview: maskValue(currentText),
              incomingValuePreview: maskValue(String(normalized)),
            }
          : {}),
      },
      profileKey: match.profileKey,
      value: String(normalized),
      newRecord: generatedRecord,
    });
  }

  const recordDuplicates = deduplicateRecordGroups(planned, profile);
  const deduplicated = deduplicateMappedValues(recordDuplicates.items);
  return {
    items: deduplicated.items,
    ignoredFieldCount: ignoredFieldCount + recordDuplicates.ignored + deduplicated.ignored,
  };
}

function createMatchingProfile(
  profile: PersonalProfile,
  inputs: LearningFieldInput[],
): MatchingProfile {
  const matchingProfile = structuredClone(profile);
  const newRecords = new Map<string, NewRecordTarget>();
  const fields = inputs.flatMap((input) => input.fields);
  const sources = fields.map(getFieldContext).join(" ");

  const educationLevels = [
    { key: "ssc", label: "SSC", examination: "SSC" },
    { key: "hsc", label: "HSC", examination: "HSC" },
    { key: "graduation", label: "Graduation", examination: "Graduation" },
    { key: "masters", label: "Masters", examination: "Masters" },
  ].filter((level) => containsEducationLevel(sources, level.key));

  for (const level of educationLevels) {
    const alreadyPresent = matchingProfile.education.some((record) =>
      containsEducationLevel(`${record.educationLevel} ${record.examination}`, level.key),
    );
    if (alreadyPresent) {
      continue;
    }

    const record = createEducationRecord();
    const id = `__learning_education_${level.key}`;
    matchingProfile.education.push({
      ...record,
      id,
      educationLevel: level.label,
      examination: level.examination,
    });
    newRecords.set(id, { collection: "education", label: `New education record (${level.label})` });
  }

  if (
    educationLevels.length === 0 &&
    matchingProfile.education.length === 0 &&
    /\b(?:education|academic|examination|institution|board|result|passing year)\b|শিক্ষা|পরীক্ষা|প্রতিষ্ঠান/u.test(
      sources,
    )
  ) {
    const record = createEducationRecord();
    const id = "__learning_education_general";
    matchingProfile.education.push({ ...record, id, educationLevel: "Education" });
    newRecords.set(id, { collection: "education", label: "New education record" });
  }

  const employmentIndexes = new Set(
    fields
      .filter((field) =>
        /\b(?:employment|experience|work|job|organization|designation)\b|চাকরি|অভিজ্ঞতা/iu.test(
          getFieldContext(field),
        ),
      )
      .map(getRepeatedIndex)
      .filter((index): index is number => index !== undefined),
  );
  if (
    employmentIndexes.size === 0 &&
    matchingProfile.employment.length === 0 &&
    /\b(?:employment|experience|work|job|organization|designation)\b|চাকরি|অভিজ্ঞতা/iu.test(
      sources,
    )
  ) {
    employmentIndexes.add(0);
  }
  const maximumEmploymentIndex = Math.max(-1, ...employmentIndexes);
  for (
    let index = matchingProfile.employment.length;
    index <= maximumEmploymentIndex && index <= 19;
    index += 1
  ) {
    const record = createEmploymentRecord();
    const id = `__learning_employment_${index}`;
    matchingProfile.employment.push({ ...record, id });
    newRecords.set(id, { collection: "employment", label: `New employment record ${index + 1}` });
  }

  const qualificationIndexes = new Set(
    fields
      .filter((field) =>
        /\b(?:qualification|certificate|training|other qualification)\b|সনদ|প্রশিক্ষণ/u.test(
          getFieldContext(field),
        ),
      )
      .map(getRepeatedIndex)
      .filter((index): index is number => index !== undefined),
  );
  if (
    qualificationIndexes.size === 0 &&
    matchingProfile.otherQualifications.length === 0 &&
    /\b(?:qualification|certificate|training|other qualification)\b|সনদ|প্রশিক্ষণ/u.test(
      sources,
    )
  ) {
    qualificationIndexes.add(0);
  }
  const maximumQualificationIndex = Math.max(-1, ...qualificationIndexes);
  for (
    let index = matchingProfile.otherQualifications.length;
    index <= maximumQualificationIndex && index <= 19;
    index += 1
  ) {
    const record = createQualificationRecord();
    const id = `__learning_qualification_${index}`;
    matchingProfile.otherQualifications.push({ ...record, id });
    newRecords.set(id, {
      collection: "otherQualifications",
      label: `New qualification record ${index + 1}`,
    });
  }

  return { profile: matchingProfile, newRecords };
}

function getExactCandidate(candidates: MatchCandidate[]): MatchCandidate | undefined {
  const exact = candidates.filter(
    (candidate) =>
      candidate.confidence >= 0.9 &&
      EXACT_MATCH_REASONS.has(candidate.reason) &&
      !isDerivedProfileKey(candidate.profileKey),
  );
  const unique = new Map(exact.map((candidate) => [candidate.profileKey, candidate]));
  return unique.size === 1 ? [...unique.values()][0] : undefined;
}

function isDerivedProfileKey(profileKey: string): boolean {
  return profileKey === "employment.hasExperience" || profileKey === "education.mastersApplicable";
}

function deduplicateMappedValues(items: PlannedItem[]): {
  items: PlannedItem[];
  ignored: number;
} {
  const byTarget = new Map<string, PlannedItem[]>();
  for (const item of items) {
    if (item.value === undefined || item.preview.status === "needs-sensitive-opt-in") {
      continue;
    }
    const list = byTarget.get(item.profileKey) ?? [];
    list.push(item);
    byTarget.set(item.profileKey, list);
  }

  let ignored = 0;
  const hidden = new Set<PlannedItem>();
  for (const group of byTarget.values()) {
    if (group.length < 2) {
      continue;
    }
    const values = new Set(group.map((item) => normalizeComparable(String(item.value))));
    if (values.size !== 1) {
      for (const item of group) {
        item.preview.status = "unmapped";
        item.preview.reason = "Multiple changed fields map to this profile property with different values.";
        item.value = undefined;
        ignored += 1;
      }
      continue;
    }
    for (const duplicate of group.slice(1)) {
      duplicate.preview.status = "same";
      duplicate.preview.reason = "Another changed field contains the same value.";
      duplicate.value = undefined;
      hidden.add(duplicate);
    }
  }

  return { items: items.filter((item) => !hidden.has(item)), ignored };
}

function deduplicateRecordGroups(
  items: PlannedItem[],
  profile: PersonalProfile,
): { items: PlannedItem[]; ignored: number } {
  const groups = new Map<string, PlannedItem[]>();
  for (const item of items) {
    if (!item.newRecord || item.value === undefined || item.preview.status !== "new") {
      continue;
    }
    const recordId = getRecordId(item.profileKey);
    const group = groups.get(recordId) ?? [];
    group.push(item);
    groups.set(recordId, group);
  }

  const canonicalRecords = new Map<string, PlannedItem[]>();
  let ignored = 0;
  for (const [syntheticId, group] of groups) {
    const target = group[0]?.newRecord;
    if (!target) {
      continue;
    }
    const matchingExisting = profile[target.collection].find((record) =>
      isDuplicateRecord(target.collection, record, group),
    );
    if (matchingExisting) {
      for (const item of group) {
        item.profileKey = item.profileKey.replace(
          `${target.collection}.${syntheticId}.`,
          `${target.collection}.${matchingExisting.id}.`,
        );
        item.newRecord = undefined;
        item.preview.status = "same";
        item.preview.groupLabel = undefined;
        item.value = undefined;
      }
      continue;
    }

    const duplicateGroup = [...canonicalRecords.entries()].find(([, candidate]) =>
      sameIncomingRecord(target.collection, group, candidate),
    );
    if (duplicateGroup) {
      const canonicalId = getRecordId(duplicateGroup[1][0]?.profileKey ?? "");
      for (const item of group) {
        item.profileKey = item.profileKey.replace(
          `${target.collection}.${syntheticId}.`,
          `${target.collection}.${canonicalId}.`,
        );
        item.newRecord = duplicateGroup[1][0]?.newRecord;
      }
      continue;
    }
    canonicalRecords.set(syntheticId, group);
  }

  return { items, ignored };
}

function isDuplicateRecord(
  collection: NewRecordTarget["collection"],
  record: object,
  incoming: PlannedItem[],
): boolean {
  const values = incoming.filter((item) => item.value !== undefined);
  if (values.length < 2 || !hasRecordAnchor(collection, values)) {
    return false;
  }
  return values.every((item) => {
    const property = item.profileKey.split(".")[2];
    if (!property) {
      return false;
    }
    const existing = Object.entries(record).find(([key]) => key === property)?.[1];
    return existing !== undefined && valuesEqual(String(existing), String(item.value));
  });
}

function sameIncomingRecord(
  collection: NewRecordTarget["collection"],
  left: PlannedItem[],
  right: PlannedItem[],
): boolean {
  const leftValues = left.filter((item) => item.value !== undefined);
  const rightValues = right.filter((item) => item.value !== undefined);
  if (
    leftValues.length < 2 ||
    leftValues.length !== rightValues.length ||
    !hasRecordAnchor(collection, leftValues)
  ) {
    return false;
  }
  const rightByProperty = new Map(
    rightValues.map((item) => [item.profileKey.split(".")[2], item.value]),
  );
  return leftValues.every((item) => {
    const property = item.profileKey.split(".")[2];
    const otherValue = rightByProperty.get(property);
    return (
      property !== undefined &&
      otherValue !== undefined &&
      valuesEqual(String(item.value), String(otherValue))
    );
  });
}

function hasRecordAnchor(
  collection: NewRecordTarget["collection"],
  items: PlannedItem[],
): boolean {
  const properties = new Set(items.map((item) => item.profileKey.split(".")[2]));
  if (collection === "education") {
    return ["examination", "institution", "rollNumber", "registrationNumber"].some((key) =>
      properties.has(key),
    );
  }
  if (collection === "employment") {
    return ["organization", "designation"].some((key) => properties.has(key));
  }
  return ["title", "issuer"].some((key) => properties.has(key));
}

function unmappedItem(
  input: LearningFieldInput,
  sourceLabel: string,
  reason: string,
): PlannedItem {
  return {
    preview: {
      id: input.id,
      sourceLabel,
      profileLabel: "",
      status: "unmapped",
      sensitive: false,
      reason,
    },
    profileKey: "",
  };
}

function getProfileValue(
  profile: PersonalProfile,
  profileKey: string,
  newRecords: Map<string, NewRecordTarget>,
): unknown {
  const parts = profileKey.split(".");
  if (parts[0] === "personal" && parts.length === 2) {
    return profile.personal[parts[1] as keyof typeof profile.personal];
  }
  if (parts[0] === "contact" && parts.length === 2) {
    return profile.contact[parts[1] as keyof typeof profile.contact];
  }
  if (parts[0] === "addresses" && parts[1] === "permanentSameAsPresent") {
    return profile.addresses.permanentSameAsPresent;
  }
  if (parts[0] === "addresses" && (parts[1] === "present" || parts[1] === "permanent")) {
    return profile.addresses[parts[1]][parts[2] as keyof (typeof profile.addresses)["present"]];
  }
  const collection = parts[0];
  const id = parts[1];
  const property = parts[2];
  if (!id || !property || !isRecordCollection(collection)) {
    return undefined;
  }
  if (newRecords.has(id)) {
    return undefined;
  }
  const record = profile[collection].find((candidate) => candidate.id === id);
  return record?.[property as keyof typeof record];
}

function setProfileValue(profile: PersonalProfile, parts: string[], value: string): void {
  if (parts[0] === "personal" && parts.length === 2) {
    profile.personal[parts[1] as keyof typeof profile.personal] = value;
    return;
  }
  if (parts[0] === "contact" && parts.length === 2) {
    profile.contact[parts[1] as keyof typeof profile.contact] = value;
    return;
  }
  if (parts[0] === "addresses" && parts[1] === "permanentSameAsPresent") {
    profile.addresses.permanentSameAsPresent = value === "true";
    return;
  }
  if (parts[0] === "addresses" && (parts[1] === "present" || parts[1] === "permanent")) {
    profile.addresses[parts[1]][parts[2] as keyof (typeof profile.addresses)["present"]] = value;
    return;
  }
  const collection = parts[0];
  const id = parts[1];
  const property = parts[2];
  if (!id || !property || !isRecordCollection(collection)) {
    return;
  }
  if (collection === "education") {
    const record = profile.education.find((candidate) => candidate.id === id);
    if (!record) {
      return;
    }
    if (property === "passingYear") {
      record.passingYear = Number(value);
      return;
    }
    switch (property) {
      case "educationLevel":
        record.educationLevel = value;
        break;
      case "examination":
        record.examination = value;
        break;
      case "institution":
        record.institution = value;
        break;
      case "boardOrUniversity":
        record.boardOrUniversity = value;
        break;
      case "groupOrSubject":
        record.groupOrSubject = value;
        break;
      case "rollNumber":
        record.rollNumber = value;
        break;
      case "registrationNumber":
        record.registrationNumber = value;
        break;
      case "resultType":
        record.resultType = value;
        break;
      case "resultValue":
        record.resultValue = value;
        break;
      case "courseDuration":
        record.courseDuration = value;
        break;
    }
    return;
  }
  if (collection === "employment") {
    const record = profile.employment.find((candidate) => candidate.id === id);
    if (!record) {
      return;
    }
    if (property === "currentlyWorking") {
      record.currentlyWorking = value === "true";
      return;
    }
    switch (property) {
      case "organization":
        record.organization = value;
        break;
      case "designation":
        record.designation = value;
        break;
      case "employmentType":
        record.employmentType = value;
        break;
      case "startDate":
        record.startDate = value;
        break;
      case "endDate":
        record.endDate = value;
        break;
      case "organizationAddress":
        record.organizationAddress = value;
        break;
      case "jobDescription":
        record.jobDescription = value;
        break;
    }
    return;
  }
  const record = profile.otherQualifications.find((candidate) => candidate.id === id);
  if (record) {
    switch (property) {
      case "title":
        record.title = value;
        break;
      case "issuer":
        record.issuer = value;
        break;
      case "date":
        record.date = value;
        break;
      case "details":
        record.details = value;
        break;
    }
  }
}

function isRecordCollection(
  value: string | undefined,
): value is "education" | "employment" | "otherQualifications" {
  return value === "education" || value === "employment" || value === "otherQualifications";
}

function getRecordId(profileKey: string): string {
  return profileKey.split(".")[1] ?? "";
}

function getRepeatedIndex(field: FormFieldDescriptor): number | undefined {
  if (field.repeatedSection && field.repeatedSection.index > 0) {
    return field.repeatedSection.index - 1;
  }
  const match = /(?:job|experience|employment|qualification|education)\[(\d+)\]/iu.exec(
    `${field.name} ${field.id}`,
  );
  return match ? Number(match[1]) : undefined;
}

function containsEducationLevel(source: string, level: string): boolean {
  const normalized = source.toLocaleLowerCase();
  const compact = normalized.replace(/[^a-z0-9]/gu, "");
  switch (level) {
    case "ssc":
      return /ssc/u.test(compact) || /secondary school|এসএসসি|মাধ্যমিক/u.test(normalized);
    case "hsc":
      return /hsc/u.test(compact) || /higher secondary|intermediate|এইচএসসি/u.test(normalized);
    case "graduation":
      return /\b(?:graduation|graduate|bachelor|honou?rs|degree)\b|স্নাতক/u.test(normalized);
    case "masters":
      return /\b(?:masters?|postgraduate)\b|স্নাতকোত্তর/u.test(normalized);
    default:
      return false;
  }
}

function getFieldContext(field: FormFieldDescriptor): string {
  return [
    field.name,
    field.id,
    field.placeholder,
    field.associatedLabel,
    field.ariaLabel,
    field.parentSectionHeading,
    field.formIdentifier,
  ].join(" ");
}

function normalizeLearnedValue(profileKey: string, value: string): string | undefined {
  if (
    profileKey === "addresses.permanentSameAsPresent" ||
    /^employment\.[^.]+\.currentlyWorking$/u.test(profileKey)
  ) {
    const normalized = value.trim().toLocaleLowerCase();
    if (["true", "yes", "y", "1", "current", "currently working"].includes(normalized)) {
      return "true";
    }
    if (["false", "no", "n", "0", "not currently working"].includes(normalized)) {
      return "false";
    }
    return undefined;
  }
  if (profileKey === "contact.emailAddress" && value !== "" && !emailSchema.safeParse(value).success) {
    return undefined;
  }
  if (/^education\.[^.]+\.passingYear$/u.test(profileKey)) {
    const year = Number(value);
    return Number.isInteger(year) && year >= 1900 && year <= 2200 ? String(year) : undefined;
  }
  if (
    /^(?:personal\.dateOfBirth|employment\.[^.]+\.(?:startDate|endDate)|otherQualifications\.[^.]+\.date)$/u.test(
      profileKey,
    ) &&
    value !== "" &&
    !isCalendarDate(value)
  ) {
    return undefined;
  }
  return value;
}

function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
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

function valuesEqual(left: string, right: string): boolean {
  return normalizeComparable(left) === normalizeComparable(right);
}

function normalizeComparable(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}

function maskValue(value: string): string {
  return value.length <= 4 ? "Hidden" : `Hidden (${value.slice(-4)})`;
}
