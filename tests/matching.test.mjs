import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createFormDetector } from "../src/detection/form-detector.ts";
import {
  buildApprovedFieldMappings,
  buildFillInstructions,
  matchProfileToFields,
} from "../src/matching/match-fields.ts";
import { createOptionSignature } from "../src/matching/field-signatures.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";
import { DEFAULT_MATCHING_PREFERENCES } from "../src/matching/types.ts";

function scan(html) {
  const document = new JSDOM(html).window.document;
  const detector = createFormDetector(document);
  return { document, detector, result: detector.scan() };
}

function proposalByFieldName(proposals, result, name) {
  const field = result.fields.find((item) => item.name === name);
  assert.ok(field, `Expected field ${name} to be detected`);
  const proposal = proposals.find((item) => item.fieldKeys.includes(field.key));
  assert.ok(proposal, `Expected a proposal for ${name}`);
  return proposal;
}

test("matches exact English and Bengali aliases to stable profile keys", () => {
  const { result } = scan(`
    <form>
      <section><h2>Personal details</h2>
        <label for="applicant">Full name</label><input id="applicant" name="applicant_name">
        <label for="bn">বাংলা নাম</label><input id="bn" name="fullNameBn">
      </section>
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  profile.personal.fullNameBengali = "উদাহরণ";

  const proposals = matchProfileToFields(result.fields, profile);
  const english = proposalByFieldName(proposals, result, "applicant_name");
  const bengali = proposalByFieldName(proposals, result, "fullNameBn");

  assert.equal(english.status, "high");
  assert.equal(english.selectedProfileKey, "personal.fullNameEnglish");
  assert.equal(bengali.status, "high");
  assert.equal(bengali.selectedProfileKey, "personal.fullNameBengali");
});

test("contextual matches remain review-only and unknown fields require a manual profile mapping", () => {
  const { result } = scan(`
    <form>
      <section><h2>Applicant information</h2>
        <label for="candidate">Full name for candidate</label><input id="candidate" name="candidateInfo">
        <label for="unknown">Favorite texture</label><input id="unknown" name="favoriteTexture">
      </section>
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  const proposals = matchProfileToFields(result.fields, profile);
  const contextual = proposalByFieldName(proposals, result, "candidateInfo");
  const unknown = proposalByFieldName(proposals, result, "favoriteTexture");

  assert.equal(contextual.status, "review");
  assert.match(contextual.reason, /review/i);
  assert.equal(unknown.status, "unknown");
  const manualCandidate = unknown.candidates.find(
    (item) => item.profileKey === "personal.fullNameEnglish",
  );
  assert.ok(manualCandidate);
  assert.equal(buildFillInstructions(proposals, {}).length, 0);
  const manuallyApproved = buildFillInstructions(proposals, {
    [unknown.id]: {
      profileKey: manualCandidate.profileKey,
      approved: true,
    },
  });
  assert.equal(manuallyApproved.length, 1);
  assert.equal(manuallyApproved[0].proposalId, unknown.id);
  assert.equal(manuallyApproved[0].value, "Example Person");
});

test("matches select and radio options and requires a chosen value for ambiguous options", () => {
  const { result } = scan(`
    <form>
      <label for="gender">Gender</label>
      <select id="gender" name="gender">
        <option value="">Choose</option>
        <option value="f">Female</option>
        <option value="woman">Woman</option>
      </select>
      <fieldset>
        <legend>Sex</legend>
        <label><input type="radio" name="gender" value="f"> Female</label>
        <label><input type="radio" name="gender" value="m"> Male</label>
      </fieldset>
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.gender = "female";
  const proposals = matchProfileToFields(result.fields, profile);
  const select = proposalByFieldName(proposals, result, "gender");
  const radioField = result.fields.find((field) => field.inputType === "radio");
  const radio = proposals.find((proposal) => proposal.fieldKeys.includes(radioField.key));

  assert.equal(select.status, "review");
  const candidate = select.candidates[0];
  assert.equal(candidate.optionMatchStatus, "ambiguous");
  const withoutReviewApproval = buildFillInstructions(proposals, {});
  assert.equal(withoutReviewApproval.length, 1);
  assert.equal(withoutReviewApproval[0].proposalId, radio.id);

  const selectedOption = candidate.matchingOptions.find((option) => option.value === "f");
  const instructions = buildFillInstructions(proposals, {
    [select.id]: {
      profileKey: candidate.profileKey,
      approved: true,
      optionValue: selectedOption.value,
    },
    [radio.id]: {
      profileKey: radio.candidates[0].profileKey,
      approved: true,
    },
  });

  assert.equal(instructions.length, 2);
  assert.equal(instructions.find((item) => item.proposalId === select.id)?.optionValue, "f");
  assert.ok(instructions.find((item) => item.proposalId === radio.id)?.optionFieldKey);
});

test("custom confidence thresholds affect eligibility without turning contextual matches into automatic fills", () => {
  const { result } = scan(`
    <form><section><h2>Applicant details</h2>
      <label for="fullName">Full name</label><input id="fullName" name="fullName" type="text">
    </section></form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  const proposals = matchProfileToFields(result.fields, profile, {
    ...DEFAULT_MATCHING_PREFERENCES,
    highConfidenceThreshold: 0.98,
  });
  const fullName = proposalByFieldName(proposals, result, "fullName");
  assert.equal(fullName.status, "review");
  assert.equal(buildFillInstructions(proposals, {})[0], undefined);
});

test("reuses an approved mapping only for the exact field signature and reviews adapter mismatches", () => {
  const { result } = scan(`
    <form>
      <label for="preference">Favorite texture</label>
      <input id="preference" name="favoriteTexture">
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  const original = matchProfileToFields(result.fields, profile)[0];
  const approvedMapping = {
    fieldSignature: original.fieldSignature,
    profileKey: "personal.fullNameEnglish",
  };
  const reused = matchProfileToFields(result.fields, profile, undefined, {
    approvedMappings: [approvedMapping],
  })[0];
  assert.equal(reused.status, "high");
  assert.equal(reused.selectedProfileKey, "personal.fullNameEnglish");

  const mismatch = matchProfileToFields(result.fields, profile, undefined, {
    approvedMappings: [approvedMapping],
    approvedMappingsRequireReview: true,
  })[0];
  assert.equal(mismatch.status, "review");
  assert.equal(buildFillInstructions([mismatch], {}).length, 0);

  const changedSignature = matchProfileToFields(
    result.fields.map((field) => ({ ...field, id: "different-control" })),
    profile,
    undefined,
    { approvedMappings: [approvedMapping] },
  )[0];
  assert.equal(changedSignature.status, "unknown");
});

test("saves a manually selected mapping and reuses it without another review", () => {
  const { result } = scan(`
    <form>
      <label for="preference">Favorite texture</label>
      <input id="preference" name="favoriteTexture">
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  const proposal = matchProfileToFields(result.fields, profile)[0];
  const candidate = proposal.candidates.find(
    (item) => item.profileKey === "personal.fullNameEnglish",
  );
  assert.ok(candidate);

  const mappings = buildApprovedFieldMappings([proposal], {
    [proposal.id]: {
      profileKey: candidate.profileKey,
      approved: true,
    },
  });
  assert.deepEqual(mappings, [
    {
      fieldSignature: proposal.fieldSignature,
      profileKey: "personal.fullNameEnglish",
    },
  ]);

  const reused = matchProfileToFields(result.fields, profile, undefined, {
    approvedMappings: mappings,
  })[0];
  assert.equal(reused.status, "high");
  assert.equal(reused.selectedProfileKey, "personal.fullNameEnglish");
  assert.equal(buildFillInstructions([reused], {}).length, 1);
});

test("website adapter rules take precedence over a previously saved mapping", () => {
  const { result } = scan(`
    <form>
      <label for="applicantName">Applicant name</label>
      <input id="applicantName" name="applicantName">
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Applicant";
  profile.personal.fatherNameEnglish = "Example Father";
  const original = matchProfileToFields(result.fields, profile)[0];
  const matched = matchProfileToFields(result.fields, profile, undefined, {
    fieldAliases: [
      { profileField: "personal.fullNameEnglish", aliases: ["applicantName"] },
    ],
    approvedMappings: [
      {
        fieldSignature: original.fieldSignature,
        profileKey: "personal.fatherNameEnglish",
      },
    ],
  })[0];

  assert.equal(matched.status, "high");
  assert.equal(matched.selectedProfileKey, "personal.fullNameEnglish");
});

test("reuses an explicitly approved website option only while that exact option remains available", () => {
  const { result } = scan(`
    <form>
      <label for="favorite">Favorite color</label>
      <select id="favorite" name="favoriteColor">
        <option value="">Choose</option>
        <option value="amber">Amber</option>
      </select>
    </form>
  `);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Person";
  const initial = matchProfileToFields(result.fields, profile)[0];
  const manual = buildFillInstructions([initial], {
    [initial.id]: {
      profileKey: "personal.fullNameEnglish",
      approved: true,
      optionValue: "amber",
    },
  });
  assert.equal(manual.length, 1);
  assert.equal(manual[0].optionValue, "amber");

  const savedMapping = {
    fieldSignature: initial.fieldSignature,
    profileKey: "personal.fullNameEnglish",
    optionSignature: createOptionSignature("Amber", "amber"),
  };
  const reused = matchProfileToFields(result.fields, profile, undefined, {
    approvedMappings: [savedMapping],
  })[0];
  assert.equal(reused.status, "high");
  assert.equal(buildFillInstructions([reused], {})[0].optionValue, "amber");

  const changedOptions = result.fields.map((field) => ({
    ...field,
    selectOptions: field.selectOptions.map((option) =>
      option.value === "amber" ? { label: "Gold", value: "gold" } : option,
    ),
  }));
  const stale = matchProfileToFields(changedOptions, profile, undefined, {
    approvedMappings: [savedMapping],
  })[0];
  assert.equal(stale.status, "review");
  assert.equal(buildFillInstructions([stale], {}).length, 0);
});
