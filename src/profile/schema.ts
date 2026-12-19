import { z } from "zod";

export const PROFILE_SCHEMA_VERSION = 1;

const text = z.string().default("");

function isValidCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const optionalDate = text.refine((value) => value === "" || isValidCalendarDate(value), {
  error: "Enter a valid date.",
});

const email = z.union([z.literal(""), z.email()]).default("");

const personalInformationSchema = z.object({
  fullNameEnglish: text,
  fullNameBengali: text,
  fatherNameEnglish: text,
  fatherNameBengali: text,
  motherNameEnglish: text,
  motherNameBengali: text,
  dateOfBirth: optionalDate,
  gender: text,
  religion: text,
  nationality: text,
  maritalStatus: text,
  nidNumber: text,
  birthRegistrationNumber: text,
  passportNumber: text,
}).strict();

const contactInformationSchema = z.object({
  mobileNumber: text,
  alternativeMobileNumber: text,
  emailAddress: email,
}).strict();

const emptyAddress = () => ({
  careOf: "",
  streetAddress: "",
  district: "",
  upazilaOrPoliceStation: "",
  postOffice: "",
  postCode: "",
});

const addressSchema = z.object({
  careOf: text,
  streetAddress: text,
  district: text,
  upazilaOrPoliceStation: text,
  postOffice: text,
  postCode: text,
}).strict();

const addressesSchema = z.object({
  present: addressSchema.default(emptyAddress),
  permanent: addressSchema.default(emptyAddress),
  permanentSameAsPresent: z.boolean().default(false),
}).strict();

const educationRecordSchema = z.object({
  id: z.string().min(1, "Education record ID is required."),
  educationLevel: text,
  examination: text,
  institution: text,
  boardOrUniversity: text,
  groupOrSubject: text,
  rollNumber: text,
  registrationNumber: text,
  resultType: text,
  resultValue: text,
  passingYear: z.number().int().min(1900).max(2200).optional(),
  courseDuration: text,
}).strict();

const employmentRecordSchema = z
  .object({
    id: z.string().min(1, "Employment record ID is required."),
    organization: text,
    designation: text,
    employmentType: text,
    startDate: optionalDate,
    endDate: optionalDate,
    currentlyWorking: z.boolean().optional(),
    organizationAddress: text,
    jobDescription: text,
  })
  .strict()
  .superRefine((record, context) => {
    if (
      record.currentlyWorking !== true &&
      record.startDate !== "" &&
      record.endDate !== "" &&
      record.endDate < record.startDate
    ) {
      context.addIssue({
        code: "custom",
        message: "End date must be on or after the start date.",
        path: ["endDate"],
      });
    }
  });

const qualificationRecordSchema = z.object({
  id: z.string().min(1, "Qualification record ID is required."),
  title: text,
  issuer: text,
  date: optionalDate,
  details: text,
}).strict();

const emptyPersonalInformation = () => ({
  fullNameEnglish: "",
  fullNameBengali: "",
  fatherNameEnglish: "",
  fatherNameBengali: "",
  motherNameEnglish: "",
  motherNameBengali: "",
  dateOfBirth: "",
  gender: "",
  religion: "",
  nationality: "",
  maritalStatus: "",
  nidNumber: "",
  birthRegistrationNumber: "",
  passportNumber: "",
});

const emptyContactInformation = () => ({
  mobileNumber: "",
  alternativeMobileNumber: "",
  emailAddress: "",
});

export const profileSchema = z
  .object({
    schemaVersion: z.literal(PROFILE_SCHEMA_VERSION),
    personal: personalInformationSchema.default(emptyPersonalInformation),
    contact: contactInformationSchema.default(emptyContactInformation),
    addresses: addressesSchema.default(() => ({
      present: emptyAddress(),
      permanent: emptyAddress(),
      permanentSameAsPresent: false,
    })),
    education: z.array(educationRecordSchema).default(() => []),
    employment: z.array(employmentRecordSchema).default(() => []),
    otherQualifications: z.array(qualificationRecordSchema).default(() => []),
  })
  .strict()
  .superRefine((profile, context) => {
    const collections = [
      ["education", profile.education],
      ["employment", profile.employment],
      ["otherQualifications", profile.otherQualifications],
    ] as const;

    for (const [collectionName, records] of collections) {
      const seen = new Set<string>();
      records.forEach((record, index) => {
        if (seen.has(record.id)) {
          context.addIssue({
            code: "custom",
            message: "Record IDs must be unique within this section.",
            path: [collectionName, index, "id"],
          });
        }
        seen.add(record.id);
      });
    }
  });

export type PersonalInformation = z.infer<typeof personalInformationSchema>;
export type ContactInformation = z.infer<typeof contactInformationSchema>;
export type Address = z.infer<typeof addressSchema>;
export type EducationRecord = z.infer<typeof educationRecordSchema>;
export type EmploymentRecord = z.infer<typeof employmentRecordSchema>;
export type QualificationRecord = z.infer<typeof qualificationRecordSchema>;
export type PersonalProfile = z.infer<typeof profileSchema>;
export type ProfileValidationIssue = z.ZodIssue;

export function createEmptyProfile(): PersonalProfile {
  return profileSchema.parse({ schemaVersion: PROFILE_SCHEMA_VERSION });
}

export function createEducationRecord(): EducationRecord {
  return educationRecordSchema.parse({ id: crypto.randomUUID() });
}

export function createEmploymentRecord(): EmploymentRecord {
  return employmentRecordSchema.parse({ id: crypto.randomUUID() });
}

export function createQualificationRecord(): QualificationRecord {
  return qualificationRecordSchema.parse({ id: crypto.randomUUID() });
}
