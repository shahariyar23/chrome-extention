import type {
  Address,
  ContactInformation,
  EducationRecord,
  EmploymentRecord,
  PersonalInformation,
  PersonalProfile,
  QualificationRecord,
} from "../profile/schema.ts";
import type { ProfileValueCandidateData, ProfileValueKind } from "./types.ts";

export interface ProfileValueCandidate extends ProfileValueCandidateData {
  collection?: "education" | "employment" | "otherQualifications";
  recordIndex?: number;
}

interface FieldDefinition {
  property: string;
  label: string;
  aliases: string[];
  genericAliases?: string[];
  contextTerms: string[];
  valueKind?: ProfileValueKind;
}

const PERSONAL_FIELDS: FieldDefinition[] = [
  {
    property: "fullNameEnglish",
    label: "Full name (English)",
    aliases: [
      "applicant name",
      "applicant full name",
      "candidate name",
      "full name",
      "full name of applicant",
      "name of applicant",
      "applicant_name",
      "candidate_name",
      "full_name",
      "name_of_applicant",
      "আবেদনকারীর নাম",
      "প্রার্থীর নাম",
      "পূর্ণ নাম",
    ],
    genericAliases: ["name"],
    contextTerms: ["personal", "applicant", "candidate", "ব্যক্তিগত"],
  },
  {
    property: "fullNameBengali",
    label: "Full name (Bengali)",
    aliases: ["bengali name", "name in bengali", "বাংলা নাম", "নাম বাংলায়", "নাম বাংলায়"],
    genericAliases: [],
    contextTerms: ["personal", "applicant", "candidate", "ব্যক্তিগত"],
  },
  {
    property: "fatherNameEnglish",
    label: "Father's name (English)",
    aliases: ["father name", "father's name", "father name english", "পিতার নাম", "বাবার নাম"],
    genericAliases: [],
    contextTerms: ["personal", "family", "ব্যক্তিগত"],
  },
  {
    property: "fatherNameBengali",
    label: "Father's name (Bengali)",
    aliases: ["father name bengali", "father's name bengali", "পিতার নাম বাংলায়", "পিতার নাম বাংলায়"],
    genericAliases: [],
    contextTerms: ["personal", "family", "ব্যক্তিগত"],
  },
  {
    property: "motherNameEnglish",
    label: "Mother's name (English)",
    aliases: ["mother name", "mother's name", "mother name english", "মাতার নাম", "মায়ের নাম", "মায়ের নাম"],
    genericAliases: [],
    contextTerms: ["personal", "family", "ব্যক্তিগত"],
  },
  {
    property: "motherNameBengali",
    label: "Mother's name (Bengali)",
    aliases: ["mother name bengali", "mother's name bengali", "মাতার নাম বাংলায়", "মাতার নাম বাংলায়"],
    genericAliases: [],
    contextTerms: ["personal", "family", "ব্যক্তিগত"],
  },
  {
    property: "dateOfBirth",
    label: "Date of birth",
    aliases: ["date of birth", "birth date", "date_of_birth", "dob", "জন্ম তারিখ", "জন্মতারিখ"],
    genericAliases: ["date"],
    contextTerms: ["personal", "birth", "ব্যক্তিগত"],
    valueKind: "date",
  },
  {
    property: "gender",
    label: "Gender",
    aliases: ["gender", "sex", "লিঙ্গ"],
    genericAliases: [],
    contextTerms: ["personal", "ব্যক্তিগত"],
  },
  {
    property: "religion",
    label: "Religion",
    aliases: ["religion", "ধর্ম"],
    genericAliases: [],
    contextTerms: ["personal", "ব্যক্তিগত"],
  },
  {
    property: "nationality",
    label: "Nationality",
    aliases: ["nationality", "citizenship", "জাতীয়তা", "জাতীয়তা"],
    genericAliases: [],
    contextTerms: ["personal", "ব্যক্তিগত"],
  },
  {
    property: "maritalStatus",
    label: "Marital status",
    aliases: ["marital status", "marital_status", "বৈবাহিক অবস্থা"],
    genericAliases: ["married"],
    contextTerms: ["personal", "ব্যক্তিগত"],
  },
  {
    property: "nidNumber",
    label: "NID number",
    aliases: ["nid", "nid number", "national id", "national id number", "national identification number", "জাতীয় পরিচয়পত্র", "জাতীয় পরিচয়পত্র নম্বর", "জাতীয় পরিচয়পত্র নম্বর"],
    genericAliases: [],
    contextTerms: ["personal", "identification", "পরিচয়"],
  },
  {
    property: "birthRegistrationNumber",
    label: "Birth registration number",
    aliases: ["birth registration", "birth registration number", "birth certificate number", "জন্ম নিবন্ধন", "জন্ম নিবন্ধন নম্বর"],
    genericAliases: [],
    contextTerms: ["personal", "identification", "জন্ম"],
  },
  {
    property: "passportNumber",
    label: "Passport number",
    aliases: ["passport", "passport number", "পাসপোর্ট", "পাসপোর্ট নম্বর"],
    genericAliases: [],
    contextTerms: ["personal", "identification", "পরিচয়"],
  },
];

const CONTACT_FIELDS: FieldDefinition[] = [
  {
    property: "mobileNumber",
    label: "Mobile number",
    aliases: [
      "mobile",
      "mobile number",
      "mobile no",
      "cell phone",
      "contact number",
      "contact mobile",
      "applicant phone",
      "mobile_number",
      "contact_number",
      "মোবাইল",
      "মোবাইল নম্বর",
      "মুঠোফোন",
      "ফোন নম্বর",
    ],
    genericAliases: ["phone", "telephone"],
    contextTerms: ["contact", "যোগাযোগ"],
    valueKind: "telephone",
  },
  {
    property: "alternativeMobileNumber",
    label: "Alternative mobile number",
    aliases: [
      "alternative mobile",
      "alternative mobile number",
      "alternate mobile",
      "alternate mobile number",
      "secondary mobile",
      "secondary phone",
      "alternative phone",
      "বিকল্প মোবাইল নম্বর",
    ],
    genericAliases: ["phone"],
    contextTerms: ["contact", "alternative", "secondary", "যোগাযোগ"],
    valueKind: "telephone",
  },
  {
    property: "emailAddress",
    label: "Email address",
    aliases: ["email", "email address", "e mail", "email_address", "ইমেইল", "ইমেল", "ইমেইল ঠিকানা"],
    genericAliases: [],
    contextTerms: ["contact", "যোগাযোগ"],
    valueKind: "email",
  },
];

const ADDRESS_FIELDS: FieldDefinition[] = [
  {
    property: "careOf",
    label: "Care of",
    aliases: ["care of", "c o", "careof", "প্রযত্নে"],
    genericAliases: [],
    contextTerms: ["address", "ঠিকানা"],
  },
  {
    property: "streetAddress",
    label: "Village / road / house / flat",
    aliases: [
      "village",
      "village road",
      "street address",
      "house road",
      "house flat",
      "address line",
      "village road house flat",
      "গ্রাম",
      "গ্রাম রাস্তা",
      "বাসা",
      "বাড়ি",
      "বাড়ি",
    ],
    genericAliases: ["address"],
    contextTerms: ["address", "ঠিকানা"],
  },
  {
    property: "district",
    label: "District",
    aliases: ["district", "জেলা"],
    genericAliases: [],
    contextTerms: ["address", "ঠিকানা"],
  },
  {
    property: "upazilaOrPoliceStation",
    label: "Upazila / police station",
    aliases: [
      "upazila",
      "upazilla",
      "police station",
      "thana",
      "upazila police station",
      "উপজেলা",
      "থানা",
    ],
    genericAliases: [],
    contextTerms: ["address", "ঠিকানা"],
  },
  {
    property: "postOffice",
    label: "Post office",
    aliases: ["post office", "postoffice", " ডাকঘর", "ডাকঘর"],
    genericAliases: [],
    contextTerms: ["address", "ঠিকানা"],
  },
  {
    property: "postCode",
    label: "Post code",
    aliases: ["post code", "postcode", "postal code", "zip code", "post_code", "ডাক কোড", "পোস্ট কোড"],
    genericAliases: ["code"],
    contextTerms: ["address", "ঠিকানা"],
    valueKind: "number",
  },
];

const EDUCATION_FIELDS: FieldDefinition[] = [
  {
    property: "educationLevel",
    label: "Education level",
    aliases: ["education level", "qualification level", "degree level", "শিক্ষাগত যোগ্যতা"],
    genericAliases: ["level", "qualification"],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "examination",
    label: "Examination",
    aliases: ["examination", "exam", "পরীক্ষা"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "institution",
    label: "Institution",
    aliases: ["institution", "institution name", "school name", "college name", "university name", "প্রতিষ্ঠান", "শিক্ষাপ্রতিষ্ঠান"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "boardOrUniversity",
    label: "Board or university",
    aliases: ["board", "board name", "university", "board university", "বোর্ড", "বিশ্ববিদ্যালয়", "বিশ্ববিদ্যালয়"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "groupOrSubject",
    label: "Group or subject",
    aliases: ["group", "subject", "group subject", "major", "discipline", "বিভাগ", "বিষয়", "বিষয়"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "rollNumber",
    label: "Roll number",
    aliases: ["roll", "roll no", "roll number", "রোল", "রোল নম্বর"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
    valueKind: "number",
  },
  {
    property: "registrationNumber",
    label: "Registration number",
    aliases: ["registration", "registration number", "registration no", "reg no", "রেজিস্ট্রেশন", "রেজিস্ট্রেশন নম্বর"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
    valueKind: "number",
  },
  {
    property: "resultType",
    label: "Result type",
    aliases: ["result type", "grading system", "গ্রেডিং পদ্ধতি"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
  {
    property: "resultValue",
    label: "Result value",
    aliases: ["result", "result value", "gpa", "cgpa", "grade", "marks", "ফলাফল", "জিপিএ", "সিজিপিএ"],
    genericAliases: [],
    contextTerms: ["education", "academic", "শিক্ষা"],
    valueKind: "number",
  },
  {
    property: "passingYear",
    label: "Passing year",
    aliases: ["passing year", "year of passing", "year passed", "পাসের বছর", "উত্তীর্ণের বছর"],
    genericAliases: ["year"],
    contextTerms: ["education", "academic", "শিক্ষা"],
    valueKind: "number",
  },
  {
    property: "courseDuration",
    label: "Course duration",
    aliases: ["course duration", "duration of course", "কোর্সের মেয়াদ", "কোর্সের মেয়াদ"],
    genericAliases: ["duration"],
    contextTerms: ["education", "academic", "শিক্ষা"],
  },
];

const EMPLOYMENT_FIELDS: FieldDefinition[] = [
  {
    property: "organization",
    label: "Organization",
    aliases: ["organization", "organization name", "employer", "company", "office name", "প্রতিষ্ঠানের নাম"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
  },
  {
    property: "designation",
    label: "Designation",
    aliases: ["designation", "job title", "position", "পদবি", "পদ"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
  },
  {
    property: "employmentType",
    label: "Employment type",
    aliases: ["employment type", "job type", "চাকরির ধরন"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
  },
  {
    property: "startDate",
    label: "Employment start date",
    aliases: ["start date", "joining date", "date joined", "শুরুর তারিখ", "যোগদানের তারিখ"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
    valueKind: "date",
  },
  {
    property: "endDate",
    label: "Employment end date",
    aliases: ["end date", "leaving date", "date left", "শেষ তারিখ", "ছাড়ার তারিখ"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
    valueKind: "date",
  },
  {
    property: "currentlyWorking",
    label: "Currently working",
    aliases: ["currently working", "currently employed", "present job", "বর্তমানে কর্মরত"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
    valueKind: "boolean",
  },
  {
    property: "organizationAddress",
    label: "Organization address",
    aliases: ["organization address", "company address", "office address", "প্রতিষ্ঠানের ঠিকানা"],
    genericAliases: ["address"],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
  },
  {
    property: "jobDescription",
    label: "Job description",
    aliases: ["job description", "responsibilities", "duties", "দায়িত্ব", "দায়িত্ব"],
    genericAliases: [],
    contextTerms: ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
  },
];

const QUALIFICATION_FIELDS: FieldDefinition[] = [
  {
    property: "title",
    label: "Qualification title",
    aliases: ["qualification title", "certificate title", "title", "সনদের নাম"],
    genericAliases: [],
    contextTerms: ["qualification", "certificate", "other", "অন্যান্য"],
  },
  {
    property: "issuer",
    label: "Qualification issuer",
    aliases: ["issuer", "issuing organization", "awarding body", "প্রদানকারী প্রতিষ্ঠান"],
    genericAliases: [],
    contextTerms: ["qualification", "certificate", "other", "অন্যান্য"],
  },
  {
    property: "date",
    label: "Qualification date",
    aliases: ["qualification date", "certificate date", "issue date", "তারিখ"],
    genericAliases: ["date"],
    contextTerms: ["qualification", "certificate", "other", "অন্যান্য"],
    valueKind: "date",
  },
  {
    property: "details",
    label: "Qualification details",
    aliases: ["qualification details", "details", "description", "বিস্তারিত"],
    genericAliases: [],
    contextTerms: ["qualification", "certificate", "other", "অন্যান্য"],
  },
];

export function getProfileValueCandidates(
  profile: PersonalProfile,
  options: { includeEmptyValues?: boolean } = {},
): ProfileValueCandidate[] {
  const candidates: ProfileValueCandidate[] = [];

  addCandidates(candidates, "personal", profile.personal, PERSONAL_FIELDS, ["personal"], options);
  candidates.push(
    ...[
      {
        profileKey: "personal.hasNidNumber",
        profileLabel: "National ID number is available",
        value: String(profile.personal.nidNumber.trim().length > 0),
      },
      {
        profileKey: "personal.hasBirthRegistrationNumber",
        profileLabel: "Birth registration number is available",
        value: String(profile.personal.birthRegistrationNumber.trim().length > 0),
      },
      {
        profileKey: "personal.hasPassportNumber",
        profileLabel: "Passport number is available",
        value: String(profile.personal.passportNumber.trim().length > 0),
      },
    ].map(({ profileKey, profileLabel, value }) => ({
      profileKey,
      profileLabel,
      value,
      valueKind: "boolean" as const,
      aliases: [],
      genericAliases: [],
      contextTerms: [],
      scope: "personal",
    })),
  );
  addCandidates(candidates, "contact", profile.contact, CONTACT_FIELDS, ["contact"], options);

  for (const addressKind of ["present", "permanent"] as const) {
    const sourceAddress =
      addressKind === "permanent" && profile.addresses.permanentSameAsPresent
        ? profile.addresses.present
        : profile.addresses[addressKind];
    const addressContext =
      addressKind === "present"
        ? ["address", "present address", "current address", "বর্তমান ঠিকানা"]
        : ["address", "permanent address", "স্থায়ী ঠিকানা", "স্থায়ী ঠিকানা"];
    addCandidates(
      candidates,
      `addresses.${addressKind}`,
      sourceAddress,
      ADDRESS_FIELDS,
      addressContext,
      options,
    );
  }
  candidates.push({
    profileKey: "addresses.permanentSameAsPresent",
    profileLabel: "Permanent address is the same as present address",
    value: String(profile.addresses.permanentSameAsPresent),
    valueKind: "boolean",
    aliases: [],
    genericAliases: [],
    contextTerms: ["address", "permanent"],
    scope: "addresses",
  });

  profile.education.forEach((record, index) => {
    addRecordCandidates(
      candidates,
      "education",
      record,
      EDUCATION_FIELDS,
      getEducationContextTerms(record),
      index,
      options,
    );
  });
  profile.employment.forEach((record, index) => {
    addRecordCandidates(
      candidates,
      "employment",
      record,
      EMPLOYMENT_FIELDS,
      ["employment", "experience", "work", "চাকরি", "অভিজ্ঞতা"],
      index,
      options,
    );
  });
  if (profile.employment.some(hasMeaningfulRecordValue)) {
    candidates.push({
      profileKey: "employment.hasExperience",
      profileLabel: "An employment record is available",
      value: "true",
      valueKind: "boolean",
      aliases: [],
      genericAliases: [],
      contextTerms: ["employment", "experience", "work"],
      scope: "employment",
    });
  }
  if (
    profile.education.some(
      (record) =>
        /master|স্নাতকোত্তর/iu.test(`${record.educationLevel} ${record.examination}`) &&
        hasMeaningfulRecordValue(record),
    )
  ) {
    candidates.push({
      profileKey: "education.mastersApplicable",
      profileLabel: "A Masters education record is available",
      value: "true",
      valueKind: "boolean",
      aliases: [],
      genericAliases: [],
      contextTerms: ["education", "masters", "master"],
      scope: "education",
    });
  }
  profile.otherQualifications.forEach((record, index) => {
    addRecordCandidates(
      candidates,
      "otherQualifications",
      record,
      QUALIFICATION_FIELDS,
      ["qualification", "certificate", "other", "অন্যান্য"],
      index,
      options,
    );
  });

  return candidates;
}

function getEducationContextTerms(record: EducationRecord): string[] {
  const source = `${record.educationLevel} ${record.examination}`.toLocaleLowerCase();
  const compactSource = source.replace(/[^a-z0-9]/gu, "");
  const terms = ["education", "academic", "শিক্ষা", record.educationLevel, record.examination];
  if (/ssc/u.test(compactSource) || /secondary school|এসএসসি|মাধ্যমিক/u.test(source)) {
    terms.push("ssc", "secondary");
  }
  if (/hsc/u.test(compactSource) || /higher secondary|intermediate|এইচএসসি/u.test(source)) {
    terms.push("hsc", "higher secondary");
  }
  if (/graduation|graduate|bachelor|honou?rs|degree|স্নাতক/u.test(source)) {
    terms.push("graduation", "graduate");
  }
  if (/master|postgraduate|স্নাতকোত্তর/u.test(source)) {
    terms.push("masters", "master");
  }
  return terms;
}

export function countMeaningfulEmploymentRecords(profile: PersonalProfile): number {
  return profile.employment.filter(hasMeaningfulRecordValue).length;
}

function hasMeaningfulRecordValue(record: object): boolean {
  return Object.entries(record).some(
    ([key, value]) =>
      key !== "id" &&
      value !== undefined &&
      value !== null &&
      value !== "" &&
      value !== false,
  );
}

function addCandidates(
  output: ProfileValueCandidate[],
  prefix: string,
  record: object,
  definitions: FieldDefinition[],
  contextTerms: string[],
  options: { includeEmptyValues?: boolean } = {},
): void {
  const values = record as Record<string, unknown>;
  for (const definition of definitions) {
    const value = toProfileValue(values[definition.property]);
    if (value === undefined && !options.includeEmptyValues) {
      continue;
    }

    output.push({
      profileKey: `${prefix}.${definition.property}`,
      profileLabel: definition.label,
      value: value ?? "",
      valueKind: definition.valueKind ?? "text",
      aliases: [
        definition.property,
        `${prefix}.${definition.property}`,
        ...definition.aliases,
      ],
      genericAliases: definition.genericAliases ?? [],
      contextTerms: [...contextTerms, ...definition.contextTerms],
      scope: prefix.startsWith("addresses.present")
        ? "addresses.present"
        : prefix.startsWith("addresses.permanent")
          ? "addresses.permanent"
          : prefix.split(".")[0] ?? prefix,
    });
  }
}

function addRecordCandidates<T extends EducationRecord | EmploymentRecord | QualificationRecord>(
  output: ProfileValueCandidate[],
  collection: "education" | "employment" | "otherQualifications",
  record: T,
  definitions: FieldDefinition[],
  contextTerms: string[],
  recordIndex: number,
  options: { includeEmptyValues?: boolean } = {},
): void {
  const prefix = `${collection}.${record.id}`;
  const start = output.length;
  addCandidates(output, prefix, record, definitions, contextTerms, options);
  for (let index = start; index < output.length; index += 1) {
    const candidate = output[index];
    if (candidate) {
      candidate.collection = collection;
      candidate.recordIndex = recordIndex;
    }
  }
}

function toProfileValue(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value.trim() ? value : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

export type ProfileFieldCollection =
  | PersonalInformation
  | ContactInformation
  | Address
  | EducationRecord
  | EmploymentRecord
  | QualificationRecord;
