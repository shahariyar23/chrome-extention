import type { FormFieldDescriptor, SelectOptionDescriptor } from "../detection/types";
import type { PersonalProfile } from "../profile/schema";
import { getProfileValueCandidates, type ProfileValueCandidate } from "./profile-fields.ts";
import {
  createFieldSignature,
  createOptionSignature,
} from "./field-signatures.ts";
import {
  DEFAULT_MATCHING_PREFERENCES,
  type ApprovedFieldMapping,
  type FillInstruction,
  type FormFieldGroup,
  type MatchCandidate,
  type MatchProposal,
  type MatchingPreferences,
  type MatchingRuleOverrides,
  type ProfileValueKind,
  type ReviewChoice,
} from "./types.ts";

const MAX_MATCH_CANDIDATES = 5;
const MAX_MANUAL_CANDIDATES = 100;
const AMBIGUITY_MARGIN = 0.06;
const FORBIDDEN_FIELD_PATTERN =
  /captcha|password|passphrase|otp|one.?time|verification|authentication|auth|token|secret|mfa|payment|credit.?card|debit.?card|card.?number|cvv|cvc|bank.?account|routing.?number|security.?code|login|user.?name|submit|declaration|consent|terms.?and.?conditions|ক্যাপচা|ওটিপি/i;

interface ScoredCandidate {
  candidate: ProfileValueCandidate;
  confidence: number;
  reason: string;
  exact: boolean;
}

export function matchProfileToFields(
  fields: FormFieldDescriptor[],
  profile: PersonalProfile,
  preferences: MatchingPreferences = DEFAULT_MATCHING_PREFERENCES,
  rules: MatchingRuleOverrides = {},
): MatchProposal[] {
  const candidates = [
    ...getProfileValueCandidates(profile, { includeEmptyValues: rules.includeEmptyValues }),
    ...(rules.extraCandidates ?? []),
  ].filter(
    (candidate) =>
      !(rules.excludeProfileFields ?? []).some((pattern) =>
        profileFieldMatches(pattern, candidate.profileKey),
      ),
  );
  return groupFormFields(fields).map((group) =>
    matchFieldGroup(group, candidates, preferences, rules),
  );
}

export function buildFillInstructions(
  proposals: MatchProposal[],
  reviewChoices: Record<string, ReviewChoice>,
): FillInstruction[] {
  const instructions: FillInstruction[] = [];

  for (const proposal of proposals) {
    let profileKey: string | undefined;
    let optionValue: string | undefined;
    let optionLabel: string | undefined;
    let optionFieldKey: string | undefined;

    if (proposal.status === "high") {
      profileKey = proposal.selectedProfileKey;
    } else if (proposal.status === "review" || proposal.status === "unknown") {
      const choice = reviewChoices[proposal.id];
      if (!choice?.approved) {
        continue;
      }
      profileKey = choice.profileKey;
      optionValue = choice.optionValue;
      optionFieldKey = choice.optionFieldKey;
    } else {
      continue;
    }

    const candidate = proposal.candidates.find((item) => item.profileKey === profileKey);
    if (!candidate) {
      continue;
    }

    if (candidate.optionMatchStatus === "unavailable") {
      const manuallySelectedOption = proposal.matchingOptions.find(
        (option) =>
          option.value === optionValue &&
          (option.fieldKey ?? "") === (optionFieldKey ?? ""),
      );
      if (!manuallySelectedOption) {
        continue;
      }
      optionValue = manuallySelectedOption.value;
      optionFieldKey = manuallySelectedOption.fieldKey;
    } else if (candidate.optionMatchStatus === "ambiguous") {
      const selectedOption = candidate.matchingOptions.find(
        (option) =>
          option.value === optionValue &&
          (option.fieldKey ?? "") === (optionFieldKey ?? ""),
      );
      if (!selectedOption) {
        continue;
      }
      optionValue = selectedOption.value;
      optionFieldKey = selectedOption.fieldKey;
    } else if (candidate.optionMatchStatus === "matched") {
      optionValue = candidate.optionValue;
      optionLabel = candidate.optionLabel;
      optionFieldKey = candidate.optionFieldKey;
    }

    instructions.push({
      proposalId: proposal.id,
      fieldKeys: proposal.fieldKeys,
      profileKey: candidate.profileKey,
      value: candidate.value,
      valueKind: candidate.valueKind,
      confidence: candidate.confidence,
      ...(optionValue !== undefined ? { optionValue } : {}),
      ...(optionLabel !== undefined ? { optionLabel } : {}),
      ...(optionFieldKey ? { optionFieldKey } : {}),
      ...(proposal.dependentOptionTimeoutMs !== undefined
        ? { dependentOptionTimeoutMs: proposal.dependentOptionTimeoutMs }
        : {}),
      ...(proposal.dependentOnFieldKey
        ? { dependentOnFieldKey: proposal.dependentOnFieldKey }
        : {}),
    });
  }

  const dependentFieldKeysByParent = new Map<string, string[]>();
  for (const instruction of instructions) {
    if (!instruction.dependentOnFieldKey) {
      continue;
    }
    const dependentFieldKeys =
      dependentFieldKeysByParent.get(instruction.dependentOnFieldKey) ?? [];
    dependentFieldKeys.push(...instruction.fieldKeys);
    dependentFieldKeysByParent.set(instruction.dependentOnFieldKey, dependentFieldKeys);
  }
  for (const instruction of instructions) {
    const dependentFieldKeys = instruction.fieldKeys.flatMap(
      (key) => dependentFieldKeysByParent.get(key) ?? [],
    );
    if (dependentFieldKeys.length > 0) {
      instruction.dependentFieldKeys = [...new Set(dependentFieldKeys)];
    }
  }

  return instructions;
}

export function buildApprovedFieldMappings(
  proposals: MatchProposal[],
  reviewChoices: Record<string, ReviewChoice>,
): ApprovedFieldMapping[] {
  const instructions = new Map(
    buildFillInstructions(proposals, reviewChoices).map((instruction) => [
      instruction.proposalId,
      instruction,
    ]),
  );

  return proposals.flatMap((proposal) => {
    if (proposal.status !== "review" && proposal.status !== "unknown") {
      return [];
    }

    const instruction = instructions.get(proposal.id);
    if (!instruction) {
      return [];
    }

    const selectedOption =
      instruction.optionValue === undefined
        ? undefined
        : proposal.matchingOptions.find(
            (option) =>
              option.value === instruction.optionValue &&
              (option.fieldKey ?? "") === (instruction.optionFieldKey ?? ""),
          );
    return [
      {
        fieldSignature: proposal.fieldSignature,
        profileKey: instruction.profileKey,
        ...(selectedOption
          ? {
              optionSignature: createOptionSignature(
                selectedOption.label,
                selectedOption.value,
              ),
            }
          : {}),
      },
    ];
  });
}

function groupFormFields(fields: FormFieldDescriptor[]): FormFieldGroup[] {
  const groups = new Map<string, FormFieldDescriptor[]>();
  const order: string[] = [];

  for (const field of fields) {
    const groupId =
      field.inputType === "radio" && field.name
        ? `radio:${field.formIdentifier}:${field.name}`
        : `field:${field.key}`;
    const group = groups.get(groupId);
    if (group) {
      group.push(field);
    } else {
      groups.set(groupId, [field]);
      order.push(groupId);
    }
  }

  return order.flatMap((id) => {
    const group = groups.get(id);
    if (!group?.length) {
      return [];
    }
    const first = group[0]!;
    const isRadioGroup = first.inputType === "radio" && group.length > 1;
    const options = isRadioGroup
      ? group.map((field) => ({
          label: field.associatedLabel || field.ariaLabel || field.choiceValue || field.id,
          value: field.choiceValue ?? "",
          fieldKey: field.key,
        }))
      : first.elementTag === "select"
        ? first.selectOptions
        : [];
    const fieldLabel = isRadioGroup
      ? `${first.name || first.parentSectionHeading}: ${options.map((option) => option.label).filter(Boolean).join(" / ")}`
      : fieldDisplayLabel(first);

    return [
      {
        id: isRadioGroup ? id : first.key,
        fieldSignature: createFieldSignature(group),
        fields: group,
        label: fieldLabel,
        fieldType: isRadioGroup ? "radio-group" : first.inputType,
        matchingText: group
          .map((field) => field.normalized.combinedText)
          .join(" "),
        contextText: group
          .map(
            (field) =>
              `${field.parentSectionHeading} ${field.normalized.nearbyText} ${field.formIdentifier}`,
          )
          .join(" "),
        ...(first.repeatedSection ? { repeatedSectionIndex: first.repeatedSection.index } : {}),
        ...(first.dependentOnFieldKey
          ? { dependentOnFieldKey: first.dependentOnFieldKey }
          : {}),
        ...(first.dependentOptionTimeoutMs !== undefined
          ? { dependentOptionTimeoutMs: first.dependentOptionTimeoutMs }
          : {}),
        options,
      },
    ];
  });
}

function matchFieldGroup(
  group: FormFieldGroup,
  candidates: ProfileValueCandidate[],
  preferences: MatchingPreferences,
  rules: MatchingRuleOverrides,
): MatchProposal {
  if (
    group.fields.some((field) => field.matchStatus === "unsupported") ||
    group.fields.some(isProhibitedField)
  ) {
    return {
      id: group.id,
      fieldSignature: group.fieldSignature,
      fieldKeys: group.fields.map((field) => field.key),
      fieldLabel: group.label,
      fieldType: group.fieldType,
      status: "unsupported",
      confidence: 0,
      reason: "This control is unsupported or protected and will not be filled.",
      candidates: [],
      matchingOptions: group.options,
    };
  }

  const allScored = candidates
    .map((candidate) => scoreCandidate(group, candidate, rules))
    .filter((result): result is ScoredCandidate => result !== null)
    .sort((left, right) => right.confidence - left.confidence);
  const adapterSpecific = allScored.filter((candidate) =>
    candidate.reason.startsWith("Website adapter field alias match."),
  );
  const approvedMapping =
    adapterSpecific.length === 0
      ? rules.approvedMappings?.find(
          (mapping) => mapping.fieldSignature === group.fieldSignature,
        )
      : undefined;
  if (approvedMapping) {
    const mappedCandidate = candidates.find(
      (candidate) => candidate.profileKey === approvedMapping.profileKey,
    );
    if (!mappedCandidate || !isTypeCompatible(group.fieldType, mappedCandidate.valueKind)) {
      return {
        id: group.id,
        fieldSignature: group.fieldSignature,
        fieldKeys: group.fields.map((field) => field.key),
        fieldLabel: group.label,
        fieldType: group.fieldType,
        status: "unknown",
        confidence: 0,
        reason: "The saved profile field is unavailable or incompatible; review a new mapping.",
        candidates: candidates
          .filter((candidate) => isTypeCompatible(group.fieldType, candidate.valueKind))
          .slice(0, MAX_MANUAL_CANDIDATES)
          .map((candidate) =>
            toMatchCandidate(
              {
                candidate,
                confidence: 0,
                reason: "Manual mapping required.",
                exact: false,
              },
              group,
              rules,
            ),
          ),
        matchingOptions: group.options,
        ...(group.dependentOnFieldKey
          ? { dependentOnFieldKey: group.dependentOnFieldKey }
          : {}),
        ...(group.dependentOptionTimeoutMs !== undefined
          ? { dependentOptionTimeoutMs: group.dependentOptionTimeoutMs }
          : {}),
      };
    }
    if (mappedCandidate) {
      const mapped = toMatchCandidate(
        {
          candidate: mappedCandidate,
          confidence: 0.99,
          reason: "Previously approved mapping for this form.",
          exact: true,
        },
        group,
        rules,
      );
      if (approvedMapping.optionSignature) {
        const approvedOption = group.options.find(
          (option) =>
            createOptionSignature(option.label, option.value) ===
            approvedMapping.optionSignature,
        );
        if (approvedOption) {
          mapped.optionMatchStatus = "matched";
          mapped.optionValue = approvedOption.value;
          mapped.optionFieldKey = approvedOption.fieldKey;
          mapped.matchingOptions = [approvedOption];
        } else {
          mapped.optionMatchStatus = "unavailable";
          delete mapped.optionValue;
          delete mapped.optionFieldKey;
          mapped.matchingOptions = [];
        }
      }
      const currentWorkNeedsReview = (rules.reviewProfileFields ?? []).some((pattern) =>
        profileFieldMatches(pattern, mapped.profileKey),
      );
      const needsReview =
        rules.approvedMappingsRequireReview === true ||
        currentWorkNeedsReview ||
        mapped.optionMatchStatus === "ambiguous" ||
        mapped.optionMatchStatus === "unavailable";
      return {
        id: group.id,
        fieldSignature: group.fieldSignature,
        fieldKeys: group.fields.map((field) => field.key),
        fieldLabel: group.label,
        fieldType: group.fieldType,
        status: needsReview ? "review" : "high",
        confidence: mapped.confidence,
        reason: needsReview
          ? rules.approvedMappingsRequireReview
            ? "A saved mapping needs your review because this page does not match the registered adapter."
            : currentWorkNeedsReview
              ? "The currently-working choice may cause the portal to set an end date. Review before filling."
              : "The saved profile mapping needs review because the current option is not unique."
          : mapped.reason,
        candidates: [mapped],
        ...(!needsReview ? { selectedProfileKey: mapped.profileKey } : {}),
        matchingOptions: group.options,
        ...(group.dependentOnFieldKey
          ? { dependentOnFieldKey: group.dependentOnFieldKey }
          : {}),
        ...(group.dependentOptionTimeoutMs !== undefined
          ? { dependentOptionTimeoutMs: group.dependentOptionTimeoutMs }
          : {}),
      };
    }
  }

  const scored = adapterSpecific.length > 0 ? adapterSpecific : allScored;

  const top = scored[0];
  if (!top || top.confidence < preferences.reviewConfidenceThreshold) {
    return {
      id: group.id,
      fieldSignature: group.fieldSignature,
      fieldKeys: group.fields.map((field) => field.key),
      fieldLabel: group.label,
      fieldType: group.fieldType,
      status: "unknown",
      confidence: top?.confidence ?? 0,
      reason: "No reliable profile match was found; this field will be left empty.",
      candidates: candidates
        .filter((candidate) => isTypeCompatible(group.fieldType, candidate.valueKind))
        .slice(0, MAX_MANUAL_CANDIDATES)
        .map((candidate) =>
          toMatchCandidate(
            {
              candidate,
              confidence: 0,
              reason: "Manual mapping required.",
              exact: false,
            },
            group,
            rules,
          ),
        ),
      matchingOptions: group.options,
      ...(group.dependentOnFieldKey
        ? { dependentOnFieldKey: group.dependentOnFieldKey }
        : {}),
      ...(group.dependentOptionTimeoutMs !== undefined
        ? { dependentOptionTimeoutMs: group.dependentOptionTimeoutMs }
        : {}),
    };
  }

  const nearbyCandidates = scored
    .filter((item) => item.confidence >= preferences.reviewConfidenceThreshold)
    .filter((item) => top.confidence - item.confidence <= 0.2)
    .slice(0, MAX_MATCH_CANDIDATES);
  const ambiguous =
    nearbyCandidates.filter((item) => top.confidence - item.confidence <= AMBIGUITY_MARGIN).length > 1;
  const selectedCandidate = nearbyCandidates[0]!;
  const selectedMatchCandidate = toMatchCandidate(selectedCandidate, group, rules);
  const hasExactOption = selectedMatchCandidate.optionMatchStatus === "matched";
  const requiresExplicitReview = (rules.reviewProfileFields ?? []).some((pattern) =>
    profileFieldMatches(pattern, selectedMatchCandidate.profileKey),
  );
  const isHighConfidence =
    top.confidence >= preferences.highConfidenceThreshold &&
    top.exact &&
    !ambiguous &&
    !requiresExplicitReview &&
    (selectedMatchCandidate.optionMatchStatus === "not-required" || hasExactOption);
  const status = isHighConfidence ? "high" : "review";
  const proposalCandidates = nearbyCandidates.map((item) => toMatchCandidate(item, group, rules));

  return {
    id: group.id,
    fieldSignature: group.fieldSignature,
    fieldKeys: group.fields.map((field) => field.key),
    fieldLabel: group.label,
    fieldType: group.fieldType,
    status,
    confidence: selectedCandidate.confidence,
    reason: ambiguous
      ? "Multiple profile fields are plausible; review the mapping before filling."
      : status === "high"
        ? selectedCandidate.reason
        : requiresExplicitReview
          ? "The currently-working choice may cause the portal to set an end date. Review before filling."
          : `${selectedCandidate.reason} Review is required before filling.`,
    candidates: proposalCandidates,
    ...(status === "high" ? { selectedProfileKey: selectedMatchCandidate.profileKey } : {}),
    matchingOptions: group.options,
    ...(group.dependentOnFieldKey
      ? { dependentOnFieldKey: group.dependentOnFieldKey }
      : {}),
    ...(group.dependentOptionTimeoutMs !== undefined
      ? { dependentOptionTimeoutMs: group.dependentOptionTimeoutMs }
      : {}),
  };
}

function scoreCandidate(
  group: FormFieldGroup,
  candidate: ProfileValueCandidate,
  rules: MatchingRuleOverrides,
): ScoredCandidate | null {
  if (!isTypeCompatible(group.fieldType, candidate.valueKind)) {
    return null;
  }

  const fields = group.fields;
  const exactSources = getExactFieldSources(fields);
  const aliases = candidate.aliases.map(normalizeMatchingText).filter(Boolean);
  const genericAliases = candidate.genericAliases.map(normalizeMatchingText).filter(Boolean);
  const context = normalizeMatchingText(group.contextText);
  const fullContext = normalizeMatchingText(`${group.matchingText} ${group.contextText}`);
  const repeatedRecordIndexMismatch = (rules.fieldAliases ?? []).some(
    (rule) =>
      rule.repeatedRecordIndex &&
      fieldAliasRuleApplies(rule, group, candidate, fullContext, false) &&
      fieldAliasRuleMatchesField(rule, group, exactSources) &&
      (group.repeatedSectionIndex === undefined ||
        candidate.recordIndex !== group.repeatedSectionIndex - 1),
  );
  if (repeatedRecordIndexMismatch) {
    return null;
  }
  const contextHit = candidate.contextTerms.some((term) =>
    containsPhrase(context, normalizeMatchingText(term)),
  );
  const adapterAliasRules = (rules.fieldAliases ?? []).filter((rule) =>
    fieldAliasRuleApplies(rule, group, candidate, fullContext),
  );
  const adapterExactMatch = adapterAliasRules.some((rule) =>
    fieldAliasRuleMatchesField(rule, group, exactSources),
  );
  const sectionPenalty = getScopePenalty(candidate.scope, context);
  const typeBonus = candidate.valueKind === "text" ? 0 : 0.03;

  if (adapterExactMatch) {
    return {
      candidate,
      confidence: 0.99,
      reason: "Website adapter field alias match.",
      exact: true,
    };
  }

  if (exactSources.some((source) => aliases.includes(source))) {
    let confidence = 0.96 + typeBonus + (contextHit ? 0.01 : 0);
    if (sectionPenalty > 0) {
      confidence -= sectionPenalty;
    }
    confidence += getRepeatedRecordAdjustment(group, candidate);
    confidence = clampConfidence(confidence);
    return {
      candidate,
      confidence,
      reason: "Exact field key or alias match.",
      exact: true,
    };
  }

  if (exactSources.some((source) => genericAliases.includes(source))) {
    let confidence = 0.72 + typeBonus + (contextHit ? 0.1 : 0);
    if (sectionPenalty > 0) {
      confidence -= sectionPenalty;
    }
    confidence += getRepeatedRecordAdjustment(group, candidate);
    confidence = clampConfidence(confidence);
    return {
      candidate,
      confidence,
      reason: "Generic alias match; confirm the field meaning.",
      exact: false,
    };
  }

  const fieldTokens = new Set(tokenize(group.matchingText));
  const bestAliasOverlap = aliases.reduce((best, alias) => {
    const aliasTokens = tokenize(alias);
    if (aliasTokens.length === 0) {
      return best;
    }
    const overlap = aliasTokens.filter((token) => fieldTokens.has(token)).length / aliasTokens.length;
    return Math.max(best, overlap);
  }, 0);
  if (bestAliasOverlap < 0.6) {
    return null;
  }

  let confidence =
    0.58 + bestAliasOverlap * 0.18 + (contextHit ? 0.12 : 0) + typeBonus - sectionPenalty;
  confidence += getRepeatedRecordAdjustment(group, candidate);
  confidence = Math.min(0.89, clampConfidence(confidence));

  return {
    candidate,
    confidence,
    reason: contextHit
      ? "Contextual label and section match; review is required."
      : "Partial label match; review is required.",
    exact: false,
  };
}

function toMatchCandidate(
  scored: ScoredCandidate,
  group: FormFieldGroup,
  rules: MatchingRuleOverrides,
): MatchCandidate {
  const optionMatches = findOptionMatches(group, scored.candidate, rules);
  const fullContext = normalizeMatchingText(`${group.matchingText} ${group.contextText}`);
  const exactSources = getExactFieldSources(group.fields);
  const exactAdapterAlias = (rules.fieldAliases ?? []).some(
    (rule) =>
      fieldAliasRuleApplies(rule, group, scored.candidate, fullContext) &&
      fieldAliasRuleMatchesField(rule, group, exactSources),
  );
  const canResolveDependentOptionLater =
    group.fieldType === "select-one" &&
    group.dependentOnFieldKey !== undefined &&
    group.fields.some((field) => field.dependentDropdown) &&
    exactAdapterAlias &&
    optionMatches.length === 0;
  const optionMatchStatus =
    group.fieldType === "select-multiple"
      ? "unavailable"
      : group.fieldType === "select-one" || group.fieldType === "radio-group"
        ? canResolveDependentOptionLater
          ? "matched"
          : optionMatches.length === 1
          ? "matched"
          : optionMatches.length > 1
            ? "ambiguous"
            : "unavailable"
        : "not-required";

  const singleMatch = optionMatches.length === 1 ? optionMatches[0] : undefined;
  return {
    profileKey: scored.candidate.profileKey,
    profileLabel: scored.candidate.profileLabel,
    value: scored.candidate.value,
    confidence: scored.confidence,
    reason: scored.reason,
    optionMatchStatus,
    ...(singleMatch ? { optionValue: singleMatch.value } : {}),
    ...(canResolveDependentOptionLater ? { optionLabel: scored.candidate.value } : {}),
    ...(singleMatch?.fieldKey ? { optionFieldKey: singleMatch.fieldKey } : {}),
    matchingOptions: optionMatches,
    valueKind: scored.candidate.valueKind,
  };
}

function findOptionMatches(
  group: FormFieldGroup,
  candidate: ProfileValueCandidate,
  rules: MatchingRuleOverrides,
): Array<SelectOptionDescriptor & { fieldKey?: string }> {
  if (group.fieldType !== "select-one" && group.fieldType !== "radio-group") {
    return [];
  }
  const equivalents = getProfileValueEquivalents(candidate).map(normalizeMatchingText);
  for (const rule of rules.optionAliases ?? []) {
    if (!profileFieldMatches(rule.profileField, candidate.profileKey)) {
      continue;
    }
    const fullContext = normalizeMatchingText(`${group.matchingText} ${group.contextText}`);
    if (
      rule.requiredContextTerms?.length &&
      !rule.requiredContextTerms.some((term) =>
        containsPhrase(fullContext, normalizeMatchingText(term)),
      )
    ) {
      continue;
    }
    equivalents.push(...(rule.optionAliases ?? []).map(normalizeMatchingText));
    const normalizedValue = normalizeMatchingText(candidate.value);
    for (const [source, aliases] of Object.entries(rule.valueAliases ?? {})) {
      if (normalizeMatchingText(source) === normalizedValue) {
        equivalents.push(...aliases.map(normalizeMatchingText));
      }
    }
  }
  const matchingOptions = group.options.filter((option) => {
    if (!option.value.trim() || !option.label.trim()) {
      return false;
    }
    return [option.label, option.value]
      .map(normalizeMatchingText)
      .some((value) => value && equivalents.includes(value));
  });
  return [
    ...new Map(
      matchingOptions.map((option) => [
        `${option.fieldKey ?? ""}\u0000${option.value}`,
        option,
      ]),
    ).values(),
  ];
}

function fieldAliasRuleApplies(
  rule: NonNullable<MatchingRuleOverrides["fieldAliases"]>[number],
  group: FormFieldGroup,
  candidate: ProfileValueCandidate,
  fullContext: string,
  requireRepeatedRecordIndex = true,
): boolean {
  if (!profileFieldMatches(rule.profileField, candidate.profileKey)) {
    return false;
  }
  if (
    rule.requiredContextTerms?.length &&
    !rule.requiredContextTerms.some((term) =>
      containsPhrase(fullContext, normalizeMatchingText(term)),
    )
  ) {
    return false;
  }
  if (
    rule.requiredCandidateContextTerms?.length &&
    !rule.requiredCandidateContextTerms.some((term) =>
      candidate.contextTerms.some((contextTerm) =>
        containsPhrase(
          normalizeMatchingText(contextTerm),
          normalizeMatchingText(term),
        ),
      ),
    )
  ) {
    return false;
  }
  if (
    requireRepeatedRecordIndex &&
    rule.repeatedRecordIndex &&
    (group.repeatedSectionIndex === undefined ||
      candidate.recordIndex !== group.repeatedSectionIndex - 1)
  ) {
    return false;
  }
  return true;
}

function fieldAliasRuleMatchesField(
  rule: NonNullable<MatchingRuleOverrides["fieldAliases"]>[number],
  group: FormFieldGroup,
  exactSources: string[],
): boolean {
  return (
    (rule.aliases ?? [])
      .map(normalizeMatchingText)
      .some((alias) => exactSources.includes(alias)) ||
    (rule.fieldNamePattern !== undefined &&
      group.fields.some((field) =>
        rule.fieldNamePattern!.test(field.name) || rule.fieldNamePattern!.test(field.id),
      ))
  );
}

function getExactFieldSources(fields: FormFieldDescriptor[]): string[] {
  return fields
    .flatMap((field) => [
      field.name,
      field.id,
      field.associatedLabel,
      field.ariaLabel,
      field.placeholder,
    ])
    .map(normalizeMatchingText)
    .filter(Boolean);
}

function profileFieldMatches(pattern: string, profileKey: string): boolean {
  const patternParts = pattern.split(".");
  const keyParts = profileKey.split(".");
  return (
    patternParts.length === keyParts.length &&
    patternParts.every((part, index) => part === "*" || part === keyParts[index])
  );
}

function getRepeatedRecordAdjustment(
  group: FormFieldGroup,
  candidate: ProfileValueCandidate,
): number {
  if (group.repeatedSectionIndex === undefined || candidate.recordIndex === undefined) {
    return 0;
  }
  return candidate.recordIndex === group.repeatedSectionIndex - 1 ? 0.06 : -0.12;
}

function getProfileValueEquivalents(candidate: ProfileValueCandidate): string[] {
  const value = normalizeMatchingText(candidate.value);
  const equivalents = new Set([value]);
  const key = candidate.profileKey.toLowerCase();

  if (key.endsWith(".gender")) {
    if (["female", "woman", "নারী", "মহিলা"].includes(value)) {
      ["female", "woman", "নারী", "মহিলা"].forEach((item) => equivalents.add(item));
    }
    if (["male", "man", "পুরুষ"].includes(value)) {
      ["male", "man", "পুরুষ"].forEach((item) => equivalents.add(item));
    }
    if (["other", "অন্যান্য"].includes(value)) {
      ["other", "অন্যান্য"].forEach((item) => equivalents.add(item));
    }
  }

  if (candidate.valueKind === "boolean") {
    const isTrue = value === "true";
    ["yes", "no", "true", "false", "y", "n", "1", "0"].forEach((item) => {
      if ((isTrue && ["yes", "true", "y", "1"].includes(item)) || (!isTrue && ["no", "false", "n", "0"].includes(item))) {
        equivalents.add(item);
      }
    });
  }
  return [...equivalents];
}

function isTypeCompatible(fieldType: string, valueKind: ProfileValueKind): boolean {
  if (fieldType === "select-multiple") {
    return false;
  }
  if (fieldType === "checkbox") {
    return valueKind === "boolean";
  }
  if (fieldType === "radio-group" || fieldType === "select-one") {
    return true;
  }
  if (valueKind === "boolean") {
    return false;
  }
  if (fieldType === "email") {
    return valueKind === "email" || valueKind === "text";
  }
  if (fieldType === "tel") {
    return valueKind === "telephone" || valueKind === "number" || valueKind === "text";
  }
  if (fieldType === "date") {
    return valueKind === "date" || valueKind === "text";
  }
  if (fieldType === "number") {
    return valueKind === "number" || valueKind === "telephone" || valueKind === "text";
  }
  return fieldType === "text" || fieldType === "textarea";
}

function isProhibitedField(field: FormFieldDescriptor): boolean {
  return FORBIDDEN_FIELD_PATTERN.test(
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

function getSectionPenalty(scope: string, context: string): number {
  const scopePrefix = scope.startsWith("addresses.") ? "addresses" : scope;
  const sectionMarkers: Record<string, string[]> = {
    personal: ["personal", "applicant", "candidate"],
    contact: ["contact", "communication"],
    addresses: ["address", "present", "permanent", "current"],
    education: ["education", "academic", "school", "college", "university", "ssc", "hsc"],
    employment: ["employment", "experience", "work experience", "job history"],
    otherQualifications: ["qualification", "certificate", "training"],
  };
  const detectedScopes = Object.entries(sectionMarkers)
    .filter(([, terms]) => terms.some((term) => containsPhrase(context, term)))
    .map(([name]) => name);
  return detectedScopes.some((name) => name !== scopePrefix) ? 0.18 : 0;
}

function getScopePenalty(scope: string, context: string): number {
  const sectionPenalty = getSectionPenalty(scope, context);
  const presentContext = ["present address", "current address", "বর্তমান ঠিকানা"].some((term) =>
    containsPhrase(context, term),
  );
  const permanentContext = ["permanent address", "স্থায়ী ঠিকানা", "স্থায়ী ঠিকানা"].some((term) =>
    containsPhrase(context, term),
  );
  if (
    (scope === "addresses.present" && permanentContext) ||
    (scope === "addresses.permanent" && presentContext)
  ) {
    return sectionPenalty + 0.25;
  }
  return sectionPenalty;
}

function containsPhrase(text: string, phrase: string): boolean {
  const normalized = normalizeMatchingText(phrase);
  return normalized.length > 0 && ` ${text} `.includes(` ${normalized} `);
}

function tokenize(value: string): string[] {
  return normalizeMatchingText(value).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

export function normalizeMatchingText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLocaleLowerCase()
    .replace(/[_./-]+/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function clampConfidence(value: number): number {
  return Math.round(Math.max(0, Math.min(0.99, value)) * 100) / 100;
}

function fieldDisplayLabel(field: FormFieldDescriptor): string {
  return (
    field.associatedLabel ||
    field.ariaLabel ||
    field.name ||
    field.id ||
    `Unlabeled ${field.elementTag}`
  );
}
