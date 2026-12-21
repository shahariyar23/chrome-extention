import type { FormFieldDescriptor } from "../../detection/types";
import type { ProfileFieldAliasRule } from "../../matching/types";
import type { WebsiteAdapter } from "../types";

const educationLevels: Array<{ aliases: ProfileFieldAliasRule[] }> = [
  {
    aliases: [
      { profileField: "education.*.examination", aliases: ["ssc_exam"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.rollNumber", aliases: ["ssc_roll"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.registrationNumber", aliases: ["ssc_reg"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.boardOrUniversity", aliases: ["ssc_board"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.groupOrSubject", aliases: ["ssc_group"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.resultType", aliases: ["ssc_result_type"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.resultValue", aliases: ["ssc_result"], requiredCandidateContextTerms: ["ssc"] },
      { profileField: "education.*.passingYear", aliases: ["ssc_year"], requiredCandidateContextTerms: ["ssc"] },
    ],
  },
  {
    aliases: [
      { profileField: "education.*.examination", aliases: ["hsc_exam"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.rollNumber", aliases: ["hsc_roll"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.registrationNumber", aliases: ["hsc_reg"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.boardOrUniversity", aliases: ["hsc_board"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.groupOrSubject", aliases: ["hsc_group"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.resultType", aliases: ["hsc_result_type"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.resultValue", aliases: ["hsc_result"], requiredCandidateContextTerms: ["hsc"] },
      { profileField: "education.*.passingYear", aliases: ["hsc_year"], requiredCandidateContextTerms: ["hsc"] },
    ],
  },
  {
    aliases: [
      { profileField: "education.*.examination", aliases: ["gra_exam"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.institution", aliases: ["gra_institute"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.groupOrSubject", aliases: ["gra_subject"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.resultType", aliases: ["gra_result_type"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.resultValue", aliases: ["gra_result"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.passingYear", aliases: ["gra_year"], requiredCandidateContextTerms: ["graduation", "graduate"] },
      { profileField: "education.*.courseDuration", aliases: ["gra_duration"], requiredCandidateContextTerms: ["graduation", "graduate"] },
    ],
  },
  {
    aliases: [
      { profileField: "education.*.examination", aliases: ["mas_exam"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.institution", aliases: ["mas_institute"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.groupOrSubject", aliases: ["mas_subject"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.resultType", aliases: ["mas_result_type"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.resultValue", aliases: ["mas_result"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.passingYear", aliases: ["mas_year"], requiredCandidateContextTerms: ["masters", "master"] },
      { profileField: "education.*.courseDuration", aliases: ["mas_duration"], requiredCandidateContextTerms: ["masters", "master"] },
    ],
  },
] as const;

const personalAliases = [
  { profileField: "personal.fullNameEnglish", aliases: ["name"] },
  { profileField: "personal.fullNameBengali", aliases: ["name_bn"] },
  { profileField: "personal.fatherNameEnglish", aliases: ["father"] },
  { profileField: "personal.fatherNameBengali", aliases: ["father_bn"] },
  { profileField: "personal.motherNameEnglish", aliases: ["mother"] },
  { profileField: "personal.motherNameBengali", aliases: ["mother_bn"] },
  { profileField: "personal.dateOfBirth", aliases: ["dob"] },
  { profileField: "personal.gender", aliases: ["gender"] },
  { profileField: "personal.religion", aliases: ["religion"] },
  { profileField: "personal.nationality", aliases: ["nationality"] },
  { profileField: "personal.maritalStatus", aliases: ["marital_status"] },
  {
    profileField: "personal.nidNumber",
    aliases: ["nid_no", "nid_number"],
    requiredContextTerms: ["nid", "national id", "national identification"],
  },
  {
    profileField: "personal.birthRegistrationNumber",
    aliases: ["breg_no", "birth_registration_no", "birth_registration_number"],
    requiredContextTerms: ["birth registration", "birth certificate"],
  },
  {
    profileField: "personal.passportNumber",
    aliases: ["passport_no", "passport_number"],
    requiredContextTerms: ["passport"],
  },
  {
    profileField: "personal.hasNidNumber",
    aliases: ["nid", "has_nid", "national_id_present"],
    requiredContextTerms: ["nid", "national id", "national identification"],
  },
  {
    profileField: "personal.hasBirthRegistrationNumber",
    aliases: ["breg", "birth_registration_present", "has_birth_registration"],
    requiredContextTerms: ["birth registration", "birth certificate"],
  },
  {
    profileField: "personal.hasPassportNumber",
    aliases: ["passport", "passport_id", "has_passport"],
    requiredContextTerms: ["passport"],
  },
  { profileField: "contact.mobileNumber", aliases: ["mobile", "confirm_mobile"] },
  { profileField: "contact.emailAddress", aliases: ["email"] },
] as const;

const addressAliases = [
  { profileField: "addresses.present.careOf", aliases: ["present_careof", "present_care_of"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.present.streetAddress", aliases: ["present_village", "present_village_road"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.present.district", aliases: ["present_district"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.present.upazilaOrPoliceStation", aliases: ["present_upazila", "present_police_station"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.present.postOffice", aliases: ["present_postoffice", "present_post_office"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.present.postCode", aliases: ["present_postcode", "present_post_code"], requiredContextTerms: ["present address"] },
  { profileField: "addresses.permanent.careOf", aliases: ["permanent_careof", "permanent_care_of"], requiredContextTerms: ["permanent address"] },
  { profileField: "addresses.permanent.streetAddress", aliases: ["permanent_village", "permanent_village_road"], requiredContextTerms: ["permanent address"] },
  { profileField: "addresses.permanent.district", aliases: ["permanent_district"], requiredContextTerms: ["permanent address"] },
  { profileField: "addresses.permanent.upazilaOrPoliceStation", aliases: ["permanent_upazila", "permanent_police_station"], requiredContextTerms: ["permanent address"] },
  { profileField: "addresses.permanent.postOffice", aliases: ["permanent_postoffice", "permanent_post_office"], requiredContextTerms: ["permanent address"] },
  { profileField: "addresses.permanent.postCode", aliases: ["permanent_postcode", "permanent_post_code"], requiredContextTerms: ["permanent address"] },
  {
    profileField: "addresses.permanentSameAsPresent",
    aliases: ["same_as_present", "same_as_present_address"],
    requiredContextTerms: ["present address"],
  },
] as const;

const employmentAliases = [
  { property: "organization", pattern: /^job\[\d+\]\[(?:organization|organization_name|org_name)\]$/iu },
  { property: "designation", pattern: /^job\[\d+\]\[(?:designation|job_title)\]$/iu },
  { property: "employmentType", pattern: /^job\[\d+\]\[(?:employment_type|job_type)\]$/iu },
  { property: "startDate", pattern: /^job\[\d+\]\[(?:job_start_date|start_date)\]$/iu },
  { property: "endDate", pattern: /^job\[\d+\]\[(?:job_end_date|end_date)\]$/iu },
  { property: "currentlyWorking", pattern: /^job\[\d+\]\[(?:currently_working|currentlyWorking|current_working)\]$/iu },
  { property: "organizationAddress", pattern: /^job\[\d+\]\[(?:office_address|organization_address|org_address)\]$/iu },
  { property: "jobDescription", pattern: /^job\[\d+\]\[(?:job_description|responsibilities)\]$/iu },
] as const;

const aliases: ProfileFieldAliasRule[] = [
  ...personalAliases,
  ...addressAliases,
  ...educationLevels.flatMap((level) => level.aliases),
  ...employmentAliases.map((field) => ({
    profileField: `employment.*.${field.property}`,
    fieldNamePattern: field.pattern,
    requiredContextTerms: ["job experiences", "employment", "work experience"],
    requiredCandidateContextTerms: ["experience", "employment"],
    repeatedRecordIndex: true,
  })),
  {
    profileField: "employment.*.currentlyWorking",
    aliases: ["currentlyWorking", "currently_working"],
    requiredContextTerms: ["job experiences", "employment", "work experience"],
    requiredCandidateContextTerms: ["experience", "employment"],
  },
  {
    profileField: "employment.hasExperience",
    aliases: ["if_applicable_exp", "if_applicable_experience"],
  },
  {
    profileField: "education.mastersApplicable",
    aliases: ["if_applicable_mas", "if_applicable_masters"],
  },
] as const;

export const ndrAdapter: WebsiteAdapter = {
  id: "teletalk.ndr",
  version: 1,
  hostnames: ["ndr.teletalk.com.bd"],
  pathPatterns: [/^\/application\.php$/iu],
  fingerprint: {
    minimumFieldCount: 20,
    requiredNameGroups: [
      ["name"],
      ["name_bn"],
      ["father"],
      ["mother"],
      ["dob"],
      ["present_district"],
      ["ssc_exam"],
    ],
    formIdentifier: "applicationForm",
  },
  fieldAliases: aliases,
  reviewProfileFields: ["employment.*.currentlyWorking"],
  conditionallyHiddenFieldNames: [
    "ssc_result",
    "hsc_result",
    "gra_result",
    "mas_result",
  ],
  optionAliases: [
    {
      profileField: "personal.nidNumber",
      optionAliases: ["yes", "1"],
      requiredContextTerms: ["nid", "national id"],
    },
    {
      profileField: "personal.birthRegistrationNumber",
      optionAliases: ["yes", "1"],
      requiredContextTerms: ["birth registration", "birth certificate"],
    },
    {
      profileField: "personal.passportNumber",
      optionAliases: ["yes", "1"],
      requiredContextTerms: ["passport"],
    },
    {
      profileField: "education.*.courseDuration",
      valueAliases: {
        "3 years": ["03 years", "03"],
        "4 years": ["04 years", "04"],
        "5 years": ["05 years", "05"],
      },
    },
  ],
  dependentFields: [
    { parentNames: ["present_district"], childNames: ["present_upazila"], timeoutMs: 5_000 },
    { parentNames: ["permanent_district"], childNames: ["permanent_upazila"], timeoutMs: 5_000 },
    { parentNames: ["ssc_exam"], childNames: ["ssc_group"], timeoutMs: 5_000 },
    { parentNames: ["hsc_exam"], childNames: ["hsc_group"], timeoutMs: 5_000 },
    { parentNames: ["gra_exam"], childNames: ["gra_subject"], timeoutMs: 5_000 },
  ],
  repeatedSections: [
    {
      id: "employment",
      fieldNamePattern: /^job\[(\d+)\]\[[^\]]+\]$/iu,
      addMoreButtonText: "add more",
      maximumPreparedRows: 10,
    },
  ],
  optionalSections: [
    {
      id: "employment",
      controlName: "if_applicable_exp",
      requiredProfilePath: "employment.hasExperience",
    },
    {
      id: "masters",
      controlName: "if_applicable_mas",
      requiredProfilePath: "education.mastersApplicable",
    },
  ],
  applyFieldHints: applyNdrFieldHints,
  getExperienceRowCount(fields: FormFieldDescriptor[]) {
    const indexes = fields.flatMap((field) => {
      const index = getNdrJobRowIndex(field.name);
      return index === null ? [] : [index];
    });
    return indexes.length === 0 ? 0 : Math.max(...indexes) + 1;
  },
  prepareRepeatedRows(document, sectionId, additionalRows) {
    const repeatRule = ndrAdapter.repeatedSections.find((rule) => rule.id === sectionId);
    if (!repeatRule) {
      throw new Error("The requested NDR repeatable section is not supported.");
    }
    if (
      !Number.isSafeInteger(additionalRows) ||
      additionalRows < 1 ||
      additionalRows > repeatRule.maximumPreparedRows
    ) {
      throw new Error("The requested number of NDR experience rows is outside the safe limit.");
    }

    const form = document.getElementById("applicationForm");
    if (!form) {
      throw new Error("The supported NDR application form was not found.");
    }
    const firstJobControl = form.querySelector<HTMLElement>('[name^="job["]');
    const jobSection = firstJobControl?.closest("fieldset");
    if (!jobSection) {
      throw new Error("The NDR employment section could not be identified safely.");
    }

    const rowCount = () => {
      const indexes = Array.from(form.querySelectorAll<HTMLElement>("[name]"))
        .flatMap((element) => {
          const index = getNdrJobRowIndex(element.getAttribute("name") ?? "");
          return index === null ? [] : [index];
        });
      return indexes.length === 0 ? 0 : Math.max(...indexes) + 1;
    };

    let rowsAdded = 0;
    for (let index = 0; index < additionalRows; index += 1) {
      const before = rowCount();
      const addButton = Array.from(
        jobSection.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
          'button[type="button"], input[type="button"]',
        ),
      ).find((button) => {
        const label =
          button instanceof document.defaultView!.HTMLInputElement
            ? button.value
            : button.textContent ?? "";
        return normalizeButtonText(label).includes(
          normalizeButtonText(repeatRule.addMoreButtonText),
        );
      });
      if (!addButton || addButton.disabled || addButton.closest("fieldset:disabled")) {
        throw new Error("The NDR Add More experience-row control is unavailable.");
      }

      addButton.click();
      if (rowCount() <= before) {
        throw new Error("NDR did not add an experience row after the Add More action.");
      }
      rowsAdded += 1;
    }
    return rowsAdded;
  },
};

export function applyNdrFieldHints(fields: FormFieldDescriptor[]): FormFieldDescriptor[] {
  const hinted = fields.map((field) => ({ ...field }));
  const fieldByName = new Map(
    hinted.flatMap((field) => [
      [field.name, field] as const,
      [field.id, field] as const,
    ]),
  );

  for (const rule of ndrAdapter.dependentFields) {
    const parent = rule.parentNames.map((name) => fieldByName.get(name)).find(Boolean);
    if (parent) {
      parent.controlsDependentDropdowns = true;
    }
    for (const childName of rule.childNames) {
      const child = fieldByName.get(childName);
      if (parent && child) {
        child.dependentDropdown = true;
        child.dependentOnFieldKey = parent.key;
        child.dependentOptionTimeoutMs = rule.timeoutMs;
      }
    }
  }

  const rowIndexes = hinted.flatMap((field) => {
    const index = getNdrJobRowIndex(field.name);
    return index === null ? [] : [index];
  });
  const count = rowIndexes.length === 0 ? 0 : Math.max(...rowIndexes) + 1;
  for (const field of hinted) {
    const index = getNdrJobRowIndex(field.name);
    if (index !== null) {
      field.repeatedSection = {
        groupId: "ndr-employment",
        index: index + 1,
        count,
      };
    }
  }
  return hinted;
}

function getNdrJobRowIndex(name: string): number | null {
  const rule = ndrAdapter.repeatedSections.find((candidate) => candidate.id === "employment");
  const match = rule?.fieldNamePattern.exec(name);
  return match?.[1] === undefined ? null : Number(match[1]);
}

function normalizeButtonText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}
