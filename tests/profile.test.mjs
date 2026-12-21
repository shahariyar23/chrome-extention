import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyProfile, profileSchema } from "../src/profile/schema.ts";
import {
  migrateProfileData,
  UnsupportedProfileVersionError,
} from "../src/profile/migrations.ts";
import { createProfileStore, PROFILE_STORAGE_KEY } from "../src/storage/profile-store.ts";

function createMemoryArea() {
  const values = new Map();
  return {
    async get(key) {
      return values.has(key) ? { [key]: structuredClone(values.get(key)) } : {};
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) {
        values.set(key, structuredClone(value));
      }
    },
    async remove(key) {
      values.delete(key);
    },
    has(key) {
      return values.has(key);
    },
  };
}

test("profile schema fills missing optional values without inventing personal data", () => {
  const profile = profileSchema.parse({ schemaVersion: 1 });

  assert.equal(profile.personal.fullNameEnglish, "");
  assert.equal(profile.personal.religion, "");
  assert.equal(profile.contact.mobileNumber, "");
  assert.equal(profile.addresses.permanentSameAsPresent, false);
  assert.deepEqual(profile.education, []);
  assert.deepEqual(profile.employment, []);
  assert.deepEqual(profile.otherQualifications, []);
});

test("new profiles have independent nested defaults", () => {
  const first = createEmptyProfile();
  first.personal.fullNameEnglish = "Temporary value";
  first.addresses.present.district = "Temporary district";
  first.education.push({ id: "education-1" });

  const second = createEmptyProfile();
  assert.equal(second.personal.fullNameEnglish, "");
  assert.equal(second.addresses.present.district, "");
  assert.deepEqual(second.education, []);
});

test("employment status remains unspecified until the user chooses one", () => {
  const profile = profileSchema.parse({
    schemaVersion: 1,
    employment: [{ id: "employment-1" }],
  });

  assert.equal(profile.employment[0]?.currentlyWorking, undefined);
});

test("profile schema v0 is migrated and unsupported future versions are rejected", () => {
  const migrated = migrateProfileData({
    schemaVersion: 0,
    personal: { fullNameEnglish: "Legacy Person" },
  });

  assert.equal(migrated.schemaVersion, 1);
  assert.equal(migrated.personal.fullNameEnglish, "Legacy Person");
  assert.equal(migrated.contact.emailAddress, "");
  assert.throws(
    () => migrateProfileData({ schemaVersion: 99 }),
    UnsupportedProfileVersionError,
  );
});

test("retrieval migrates and persists an older local profile schema", async () => {
  const area = createMemoryArea();
  await area.set({
    [PROFILE_STORAGE_KEY]: {
      schemaVersion: 0,
      personal: { fullNameEnglish: "Legacy Person" },
    },
  });

  const store = createProfileStore(area);
  const migrated = await store.getProfile();
  const persisted = await area.get(PROFILE_STORAGE_KEY);

  assert.equal(migrated?.schemaVersion, 1);
  assert.equal(migrated?.personal.fullNameEnglish, "Legacy Person");
  assert.equal(persisted[PROFILE_STORAGE_KEY].schemaVersion, 1);
});

test("profile schema rejects invalid dates, email, years, and duplicate record keys", () => {
  const invalidDate = createEmptyProfile();
  invalidDate.personal.dateOfBirth = "2024-02-31";
  assert.equal(profileSchema.safeParse(invalidDate).success, false);

  const invalidEmail = createEmptyProfile();
  invalidEmail.contact.emailAddress = "not-an-email";
  assert.equal(profileSchema.safeParse(invalidEmail).success, false);

  const invalidYear = createEmptyProfile();
  invalidYear.education.push({
    id: "education-1",
    educationLevel: "",
    examination: "",
    institution: "",
    boardOrUniversity: "",
    groupOrSubject: "",
    rollNumber: "",
    registrationNumber: "",
    resultType: "",
    resultValue: "",
    passingYear: 1899,
    courseDuration: "",
  });
  assert.equal(profileSchema.safeParse(invalidYear).success, false);

  const duplicateIds = createEmptyProfile();
  duplicateIds.education.push(
    { ...invalidYear.education[0], passingYear: undefined },
    { ...invalidYear.education[0], passingYear: undefined },
  );
  assert.equal(profileSchema.safeParse(duplicateIds).success, false);

  const reversedEmploymentDates = createEmptyProfile();
  reversedEmploymentDates.employment.push({
    id: "employment-1",
    organization: "",
    designation: "",
    employmentType: "",
    startDate: "2022-01-01",
    endDate: "2021-12-31",
    currentlyWorking: false,
    organizationAddress: "",
    jobDescription: "",
  });
  assert.equal(profileSchema.safeParse(reversedEmploymentDates).success, false);
});

test("profile store creates, edits, deletes, and persists records through its storage area", async () => {
  const area = createMemoryArea();
  const store = createProfileStore(area);
  assert.equal(await store.getProfile(), null);

  await store.saveProfile(createEmptyProfile());
  await store.updateProfile((current) => ({
    ...current,
    personal: { ...current.personal, fullNameEnglish: "Sample Person" },
    education: [
      ...current.education,
      {
        id: "education-1",
        examination: "SSC",
        passingYear: 2020,
      },
    ],
  }));

  const reloadedStore = createProfileStore(area);
  let profile = await reloadedStore.getProfile();
  assert.equal(profile?.personal.fullNameEnglish, "Sample Person");
  assert.equal(profile?.education[0]?.examination, "SSC");
  assert.equal(profile?.education[0]?.institution, "");

  profile = await reloadedStore.updateProfile((current) => ({
    ...current,
    education: current.education.map((record) =>
      record.id === "education-1" ? { ...record, resultValue: "3.50" } : record,
    ),
  }));
  assert.equal(profile.education[0]?.resultValue, "3.50");

  profile = await reloadedStore.updateProfile((current) => ({
    ...current,
    education: current.education.filter((record) => record.id !== "education-1"),
  }));
  assert.deepEqual(profile.education, []);

  await reloadedStore.deleteProfile();
  assert.equal(await store.getProfile(), null);
  assert.equal(area.has(PROFILE_STORAGE_KEY), false);
});

test("editing one education record preserves all other education records on reload", async () => {
  const area = createMemoryArea();
  const store = createProfileStore(area);
  const profile = createEmptyProfile();
  profile.education.push(
    { id: "ssc", educationLevel: "SSC", rollNumber: "123456", passingYear: 2019 },
    { id: "hsc", educationLevel: "HSC", rollNumber: "789012", passingYear: 2021 },
    { id: "graduation", educationLevel: "Graduation", passingYear: 2026 },
    { id: "masters", educationLevel: "Masters", passingYear: 2028 },
  );
  await store.saveProfile(profile);

  await store.updateProfile((current) => ({
    ...current,
    education: current.education.map((record) =>
      record.id === "ssc" ? { ...record, passingYear: 2020 } : record,
    ),
  }));
  const reloaded = await createProfileStore(area).getProfile();

  assert.equal(reloaded?.education.find((record) => record.id === "ssc")?.passingYear, 2020);
  assert.equal(reloaded?.education.find((record) => record.id === "ssc")?.rollNumber, "123456");
  assert.equal(reloaded?.education.find((record) => record.id === "hsc")?.passingYear, 2021);
  assert.equal(reloaded?.education.find((record) => record.id === "hsc")?.rollNumber, "789012");
  assert.equal(reloaded?.education.find((record) => record.id === "graduation")?.passingYear, 2026);
  assert.equal(reloaded?.education.find((record) => record.id === "masters")?.passingYear, 2028);
});

test("serialized updates preserve concurrent section edits", async () => {
  const store = createProfileStore(createMemoryArea());

  await Promise.all([
    store.updateProfile((current) => ({
      ...current,
      education: [...current.education, { id: "education-1", examination: "HSC" }],
    })),
    store.updateProfile((current) => ({
      ...current,
      employment: [...current.employment, { id: "employment-1", organization: "Sample Org" }],
    })),
  ]);

  const profile = await store.getProfile();
  assert.equal(profile?.education.length, 1);
  assert.equal(profile?.employment.length, 1);
});

test("learning updates require an existing profile and do not create one implicitly", async () => {
  const area = createMemoryArea();
  const store = createProfileStore(area);

  await assert.rejects(
    store.updateExistingProfile((current) => ({
      ...current,
      personal: { ...current.personal, fullNameEnglish: "Synthetic Applicant" },
    })),
    /Create a profile before saving learned information/,
  );
  assert.equal(await store.getProfile(), null);
  assert.equal(area.has(PROFILE_STORAGE_KEY), false);
});

test("linking the permanent address does not overwrite its stored values", () => {
  const profile = createEmptyProfile();
  profile.addresses.present.district = "Present district";
  profile.addresses.permanent.district = "Permanent district";
  profile.addresses.permanentSameAsPresent = true;

  const parsed = profileSchema.parse(profile);
  assert.equal(parsed.addresses.permanentSameAsPresent, true);
  assert.equal(parsed.addresses.permanent.district, "Permanent district");
});

test("invalid profiles are rejected before storage writes", () => {
  const area = createMemoryArea();
  const store = createProfileStore(area);
  const invalid = createEmptyProfile();
  invalid.contact.emailAddress = "invalid";

  assert.throws(() => store.saveProfile(invalid));
  assert.equal(area.has(PROFILE_STORAGE_KEY), false);
});

test("legacy data migrates into an isolated active profile and profiles can switch", async () => {
  const area = createMemoryArea();
  const legacy = createEmptyProfile();
  legacy.personal.fullNameEnglish = "First Applicant";
  await area.set({ [PROFILE_STORAGE_KEY]: legacy });
  const store = createProfileStore(area);
  const first = await store.getActiveStoredProfile();
  assert.equal(first?.profile.personal.fullNameEnglish, "First Applicant");

  const second = await store.createProfile("Second Applicant");
  await store.updateProfile((current) => ({
    ...current,
    personal: { ...current.personal, fullNameEnglish: "Second Applicant" },
  }));
  await store.setActiveProfile(first.id);
  assert.equal((await store.getProfile())?.personal.fullNameEnglish, "First Applicant");
  await store.setActiveProfile(second.id);
  assert.equal((await store.getProfile())?.personal.fullNameEnglish, "Second Applicant");
  assert.equal((await store.getProfiles()).length, 2);
});
