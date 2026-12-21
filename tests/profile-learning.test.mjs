import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createFormDetector } from "../src/detection/form-detector.ts";
import { createFieldSignature } from "../src/matching/field-signatures.ts";
import { applyNdrFieldHints, ndrAdapter } from "../src/adapters/teletalk/ndr.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";
import {
  createLearningPreview,
  getActionableLearningItems,
  saveLearnedProfileValues,
} from "../src/learning/profile-learning.ts";
import {
  createProfileStore,
  PROFILES_STORAGE_KEY,
} from "../src/storage/profile-store.ts";

function scan(html) {
  const document = new JSDOM(html).window.document;
  const detector = createFormDetector(document);
  return detector.scan();
}

function inputFor(field, value) {
  return {
    id: createFieldSignature([field]),
    fields: [field],
    ...(value === undefined ? {} : { value }),
  };
}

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

test("learns an exact high-confidence field and persists it through the existing profile store", async () => {
  const result = scan(`
    <form>
      <label for="fullName">Full name</label>
      <input id="fullName" name="fullName">
    </form>
  `);
  const field = result.fields[0];
  const input = inputFor(field, "Synthetic Applicant");
  const profile = createEmptyProfile();
  const preview = createLearningPreview(profile, [input]);

  assert.equal(preview.items[0]?.status, "update");
  assert.equal(preview.items[0]?.profileLabel, "Full name (English)");
  assert.equal(JSON.stringify(preview).includes("Synthetic Applicant"), false);

  const area = createMemoryArea();
  const store = createProfileStore(area);
  await store.saveProfile(profile);
  const saved = await saveLearnedProfileValues(store, [input], {}, {
    includeSensitiveIds: [],
    replaceConflictIds: [],
  });

  assert.equal(saved.savedFieldCount, 1);
  const reloaded = createProfileStore(area);
  assert.equal((await reloaded.getProfile())?.personal.fullNameEnglish, "Synthetic Applicant");
  assert.equal(area.has(PROFILES_STORAGE_KEY), true);
});

test("reuses a previously approved mapping without asking for mapping confirmation", () => {
  const result = scan(`
    <form>
      <label for="candidateField">Applicant identifier</label>
      <input id="candidateField" name="candidateField">
    </form>
  `);
  const field = result.fields[0];
  const input = inputFor(field);
  const rules = {
    approvedMappings: [{
      fieldSignature: input.id,
      profileKey: "personal.fullNameEnglish",
    }],
  };

  const firstReview = createLearningPreview(createEmptyProfile(), [input], rules);
  const secondReview = createLearningPreview(createEmptyProfile(), [input], rules);

  assert.equal(firstReview.items[0]?.status, "awaiting-value");
  assert.equal(secondReview.items[0]?.status, "awaiting-value");
  assert.equal(firstReview.items[0]?.profileLabel, "Full name (English)");
});

test("uses the NDR adapter to learn the applicant name into the existing profile", async () => {
  const document = new JSDOM(`
    <form id="applicationForm">
      <label for="name">Applicant name</label>
      <input id="name" name="name">
      <label for="name_bn">Applicant name (Bengali)</label>
      <input id="name_bn" name="name_bn">
      <label for="father">Father name</label><input id="father" name="father">
      <label for="mother">Mother name</label><input id="mother" name="mother">
      <label for="dob">Date of birth</label><input id="dob" name="dob">
      <label for="present_district">Present district</label>
      <select id="present_district" name="present_district"><option>Dhaka</option></select>
      <label for="ssc_exam">SSC examination</label>
      <select id="ssc_exam" name="ssc_exam"><option>SSC</option></select>
    </form>
  `).window.document;
  const scanned = createFormDetector(document).scan();
  const fields = applyNdrFieldHints(scanned.fields);
  const field = fields.find((candidate) => candidate.name === "name");
  const input = inputFor(field, "Synthetic Applicant");
  const profile = createEmptyProfile();
  const preview = createLearningPreview(profile, [input], {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });
  assert.equal(preview.items[0]?.status, "update");
  assert.equal(preview.items[0]?.profileLabel, "Full name (English)");

  const store = createProfileStore(createMemoryArea());
  await store.saveProfile(profile);
  await saveLearnedProfileValues(
    store,
    [input],
    {
      fieldAliases: ndrAdapter.fieldAliases,
      optionAliases: ndrAdapter.optionAliases,
      reviewProfileFields: ndrAdapter.reviewProfileFields,
    },
    { includeSensitiveIds: [], replaceConflictIds: [] },
  );
  assert.equal((await store.getProfile())?.personal.fullNameEnglish, "Synthetic Applicant");
});

test("consented NDR education sync updates only the matching HSC record", async () => {
  const document = new JSDOM(`
    <form id="applicationForm">
      <fieldset>
        <legend>HSC/Equivalent Level</legend>
        <label for="hsc_roll">Roll No</label>
        <input id="hsc_roll" name="hsc_roll">
        <label for="hsc_year">Passing Year</label>
        <select id="hsc_year" name="hsc_year">
          <option value="">Select</option><option value="2021">2021</option>
        </select>
      </fieldset>
    </form>
  `).window.document;
  const fields = applyNdrFieldHints(createFormDetector(document).scan().fields);
  const roll = fields.find((field) => field.name === "hsc_roll");
  const year = fields.find((field) => field.name === "hsc_year");
  const inputs = [
    inputFor(roll, "789012"),
    inputFor(year, "2021"),
  ];
  const rules = {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  };
  const profile = createEmptyProfile();
  profile.education.push(
    {
      id: "ssc-record",
      educationLevel: "SSC",
      examination: "S.S.C",
      institution: "",
      boardOrUniversity: "Dhaka",
      groupOrSubject: "Science",
      rollNumber: "123456",
      registrationNumber: "",
      resultType: "",
      resultValue: "",
      passingYear: 2019,
      courseDuration: "",
    },
    {
      id: "hsc-record",
      educationLevel: "HSC",
      examination: "H.S.C",
      institution: "",
      boardOrUniversity: "Dhaka",
      groupOrSubject: "Science",
      rollNumber: "111111",
      registrationNumber: "",
      resultType: "",
      resultValue: "",
      passingYear: 2020,
      courseDuration: "",
    },
    {
      id: "graduation-record",
      educationLevel: "Graduation",
      examination: "Honors",
      institution: "Test University",
      boardOrUniversity: "",
      groupOrSubject: "Computer Science",
      rollNumber: "",
      registrationNumber: "",
      resultType: "",
      resultValue: "",
      passingYear: 2026,
      courseDuration: "",
    },
    {
      id: "masters-record",
      educationLevel: "Masters",
      examination: "M.A",
      institution: "Test University",
      boardOrUniversity: "",
      groupOrSubject: "English",
      rollNumber: "",
      registrationNumber: "",
      resultType: "",
      resultValue: "",
      passingYear: 2028,
      courseDuration: "",
    },
  );
  const preview = createLearningPreview(profile, inputs, rules);
  assert.deepEqual(preview.items.map((item) => item.status), ["conflict", "conflict"]);

  const area = createMemoryArea();
  const store = createProfileStore(area);
  await store.saveProfile(profile);
  const saved = await saveLearnedProfileValues(store, inputs, rules, {
    includeSensitiveIds: [],
    replaceConflictIds: inputs.map((input) => input.id),
  });
  const reloaded = await createProfileStore(area).getProfile();

  assert.equal(saved.savedFieldCount, 2);
  assert.equal(reloaded?.education.find((record) => record.id === "ssc-record")?.rollNumber, "123456");
  assert.equal(reloaded?.education.find((record) => record.id === "ssc-record")?.passingYear, 2019);
  assert.equal(reloaded?.education.find((record) => record.id === "hsc-record")?.rollNumber, "789012");
  assert.equal(reloaded?.education.find((record) => record.id === "hsc-record")?.passingYear, 2021);
  assert.equal(reloaded?.education.find((record) => record.id === "graduation-record")?.passingYear, 2026);
  assert.equal(reloaded?.education.find((record) => record.id === "masters-record")?.passingYear, 2028);
});

test("recognizes dotted NDR examination names without creating duplicate education records", async () => {
  const document = new JSDOM(`
    <form id="applicationForm">
      <fieldset>
        <legend>SSC/Equivalent Level</legend>
        <label for="ssc_roll">Roll No</label>
        <input id="ssc_roll" name="ssc_roll">
      </fieldset>
    </form>
  `).window.document;
  const fields = applyNdrFieldHints(createFormDetector(document).scan().fields);
  const input = inputFor(fields.find((field) => field.name === "ssc_roll"), "123456");
  const profile = createEmptyProfile();
  profile.education.push({
    id: "legacy-ssc",
    educationLevel: "",
    examination: "S.S.C",
    institution: "",
    boardOrUniversity: "",
    groupOrSubject: "",
    rollNumber: "111111",
    registrationNumber: "",
    resultType: "",
    resultValue: "",
    courseDuration: "",
  });
  const rules = {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  };
  const preview = createLearningPreview(profile, [input], rules);
  assert.equal(preview.items[0]?.status, "conflict");
  assert.equal(preview.newRecordCount, 0);

  const store = createProfileStore(createMemoryArea());
  await store.saveProfile(profile);
  await saveLearnedProfileValues(store, [input], rules, {
    includeSensitiveIds: [],
    replaceConflictIds: [input.id],
  });
  const saved = await store.getProfile();

  assert.equal(saved?.education.length, 1);
  assert.equal(saved?.education[0]?.id, "legacy-ssc");
  assert.equal(saved?.education[0]?.rollNumber, "123456");
});

test("unknown and empty fields are ignored without changing the profile", () => {
  const result = scan(`
    <form>
      <label for="unknown">Favorite color</label>
      <input id="unknown" name="favoriteColor">
      <label for="fullName">Full name</label>
      <input id="fullName" name="fullName">
    </form>
  `);
  const unknown = result.fields.find((field) => field.name === "favoriteColor");
  const name = result.fields.find((field) => field.name === "fullName");
  const profile = createEmptyProfile();
  const preview = createLearningPreview(profile, [
    inputFor(unknown, "Blue"),
    inputFor(name, ""),
  ]);

  assert.ok(preview.items.every((item) => item.status === "unmapped"));
  assert.deepEqual(getActionableLearningItems(preview), []);
  assert.equal(preview.ignoredFieldCount, 2);
  assert.equal(profile.personal.fullNameEnglish, "");
});

test("sensitive values require field-level opt-in and explicit conflict replacement", async () => {
  const result = scan(`
    <form>
      <label for="identityField">Identity field</label>
      <input id="identityField" name="identityField">
    </form>
  `);
  const field = result.fields[0];
  const input = inputFor(field, "987654321098");
  const profile = createEmptyProfile();
  profile.personal.nidNumber = "123456789012";
  const rules = {
    approvedMappings: [{
      fieldSignature: input.id,
      profileKey: "personal.nidNumber",
    }],
  };

  const metadataOnly = createLearningPreview(
    profile,
    [{ id: input.id, fields: input.fields }],
    rules,
  );
  assert.equal(metadataOnly.items[0]?.status, "needs-sensitive-opt-in");
  assert.equal(JSON.stringify(metadataOnly).includes("123456789012"), false);
  assert.equal(JSON.stringify(metadataOnly).includes("987654321098"), false);

  const withoutOptIn = createLearningPreview(profile, [input], rules);
  assert.equal(withoutOptIn.items[0]?.status, "needs-sensitive-opt-in");
  const withOptIn = createLearningPreview(profile, [input], rules, new Set([input.id]));
  assert.equal(withOptIn.items[0]?.status, "conflict");
  assert.equal(withOptIn.items[0]?.currentValuePreview, "Hidden (9012)");
  assert.equal(withOptIn.items[0]?.incomingValuePreview, "Hidden (1098)");

  const area = createMemoryArea();
  const store = createProfileStore(area);
  await store.saveProfile(profile);
  await saveLearnedProfileValues(store, [input], rules, {
    includeSensitiveIds: [input.id],
    replaceConflictIds: [],
  });
  assert.equal((await store.getProfile())?.personal.nidNumber, "123456789012");

  await saveLearnedProfileValues(store, [input], rules, {
    includeSensitiveIds: [input.id],
    replaceConflictIds: [input.id],
  });
  assert.equal((await store.getProfile())?.personal.nidNumber, "987654321098");
});

test("sensitive identity mappings are not learned from choice controls", () => {
  const result = scan(`
    <form>
      <label for="identityChoice">Identity document</label>
      <select id="identityChoice" name="identityChoice">
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    </form>
  `);
  const field = result.fields[0];
  const input = inputFor(field, "Yes");
  const preview = createLearningPreview(createEmptyProfile(), [input], {
    approvedMappings: [{
      fieldSignature: input.id,
      profileKey: "personal.nidNumber",
    }],
  });

  assert.equal(preview.items[0]?.status, "unmapped");
  assert.match(preview.items[0]?.reason ?? "", /choice controls/);
});

test("validates email and normalizes a manually selected employment boolean", () => {
  const emailResult = scan(`
    <form>
      <label for="email">Email</label><input id="email" name="email">
    </form>
  `);
  const emailField = emailResult.fields[0];
  const invalidEmail = inputFor(emailField, "not-an-email");
  const emailPreview = createLearningPreview(createEmptyProfile(), [invalidEmail]);
  assert.equal(emailPreview.items[0]?.status, "unmapped");

  const employmentResult = scan(`
    <form>
      <fieldset>
        <legend>Employment Experience</legend>
        <label for="working">Currently working</label>
        <input id="working" name="currentlyWorking" type="checkbox">
      </fieldset>
    </form>
  `);
  const workingField = employmentResult.fields[0];
  const workingInput = inputFor(workingField, "Yes");
  const profile = createEmptyProfile();
  const preview = createLearningPreview(profile, [workingInput]);

  assert.equal(preview.items[0]?.status, "new");
  const store = createProfileStore(createMemoryArea());
  return store.saveProfile(profile).then(() =>
    saveLearnedProfileValues(store, [workingInput], {}, {
      includeSensitiveIds: [],
      replaceConflictIds: [],
    }).then(async () => {
      assert.equal((await store.getProfile())?.employment[0]?.currentlyWorking, true);
    }),
  );
});

test("learning adds one education record and reuses it on later reviews", async () => {
  const result = scan(`
    <form>
      <fieldset>
        <legend>Education</legend>
        <label for="exam">Examination</label><input id="exam" name="examination">
        <label for="institution">Institution</label><input id="institution" name="institution">
      </fieldset>
    </form>
  `);
  const examination = result.fields.find((field) => field.name === "examination");
  const institution = result.fields.find((field) => field.name === "institution");
  const inputs = [
    inputFor(examination, "SSC"),
    inputFor(institution, "Synthetic School"),
  ];
  const store = createProfileStore(createMemoryArea());
  await store.saveProfile(createEmptyProfile());

  const firstSave = await saveLearnedProfileValues(store, inputs, {}, {
    includeSensitiveIds: [],
    replaceConflictIds: [],
  });
  const afterFirstSave = await store.getProfile();
  const secondSave = await saveLearnedProfileValues(store, inputs, {}, {
    includeSensitiveIds: [],
    replaceConflictIds: [],
  });
  const afterSecondSave = await store.getProfile();

  assert.equal(firstSave.addedRecordCount, 1);
  assert.equal(afterFirstSave?.education.length, 1);
  assert.equal(afterFirstSave?.education[0]?.examination, "SSC");
  assert.equal(afterFirstSave?.education[0]?.institution, "Synthetic School");
  assert.equal(secondSave.addedRecordCount, 0);
  assert.equal(afterSecondSave?.education.length, 1);
});

test("duplicate employment rows from one form create only one profile record", async () => {
  const result = scan(`
    <form>
      <fieldset>
        <legend>Employment Experience</legend>
        <label for="org0">Organization</label><input id="org0" name="job[0][organization]">
        <label for="title0">Designation</label><input id="title0" name="job[0][designation]">
        <label for="org1">Organization</label><input id="org1" name="job[1][organization]">
        <label for="title1">Designation</label><input id="title1" name="job[1][designation]">
      </fieldset>
    </form>
  `);
  const fields = result.fields.map((field) => ({
    ...field,
    repeatedSection: {
      groupId: "employment",
      index: field.name.includes("[1]") ? 2 : 1,
      count: 2,
    },
  }));
  const byName = (name) => fields.find((field) => field.name === name);
  const inputs = [
    inputFor(byName("job[0][organization]"), "Synthetic Office"),
    inputFor(byName("job[0][designation]"), "Analyst"),
    inputFor(byName("job[1][organization]"), "Synthetic Office"),
    inputFor(byName("job[1][designation]"), "Analyst"),
  ];
  const rules = {
    fieldAliases: [
      {
        profileField: "employment.*.organization",
        fieldNamePattern: /^job\[\d+\]\[organization\]$/u,
        requiredCandidateContextTerms: ["employment"],
        repeatedRecordIndex: true,
      },
      {
        profileField: "employment.*.designation",
        fieldNamePattern: /^job\[\d+\]\[designation\]$/u,
        requiredCandidateContextTerms: ["employment"],
        repeatedRecordIndex: true,
      },
    ],
  };
  const store = createProfileStore(createMemoryArea());
  await store.saveProfile(createEmptyProfile());

  const preview = createLearningPreview(createEmptyProfile(), inputs, rules);
  assert.equal(preview.newRecordCount, 1);
  await saveLearnedProfileValues(store, inputs, rules, {
    includeSensitiveIds: [],
    replaceConflictIds: [],
  });

  const saved = await store.getProfile();
  assert.equal(saved?.employment.length, 1);
  assert.equal(saved?.employment[0]?.organization, "Synthetic Office");
  assert.equal(saved?.employment[0]?.designation, "Analyst");
});
