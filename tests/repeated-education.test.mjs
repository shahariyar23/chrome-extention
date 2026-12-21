import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createFormDetector } from "../src/detection/form-detector.ts";
import {
  buildFillInstructions,
  matchProfileToFields,
} from "../src/matching/match-fields.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";

const fixture = await readFile(
  new URL("./fixtures/repeated-education.html", import.meta.url),
  "utf8",
);

const repeatedRecordAliases = [
  ...[
    ["examination", /^education\[\d+\]\[examination\]$/iu],
    ["institution", /^education\[\d+\]\[institution\]$/iu],
    ["passingYear", /^education\[\d+\]\[passing_year\]$/iu],
  ].map(([property, fieldNamePattern]) => ({
    profileField: `education.*.${property}`,
    fieldNamePattern,
    requiredCandidateContextTerms: ["education"],
    repeatedRecordIndex: true,
  })),
  {
    profileField: "otherQualifications.*.title",
    fieldNamePattern: /^qualification\[\d+\]\[title\]$/iu,
    requiredCandidateContextTerms: ["qualification"],
    repeatedRecordIndex: true,
  },
  {
    profileField: "otherQualifications.*.issuer",
    fieldNamePattern: /^qualification\[\d+\]\[issuer\]$/iu,
    requiredCandidateContextTerms: ["qualification"],
    repeatedRecordIndex: true,
  },
];

function createDocument() {
  const dom = new JSDOM(fixture, {
    url: "https://jobs.example.test/apply",
    pretendToBeVisual: true,
  });
  return { dom, document: dom.window.document };
}

function educationRecord(id, educationLevel, examination, institution, passingYear) {
  return {
    id,
    educationLevel,
    examination,
    institution,
    boardOrUniversity: "",
    groupOrSubject: "",
    rollNumber: "",
    registrationNumber: "",
    resultType: "",
    resultValue: "",
    passingYear,
    courseDuration: "",
  };
}

function proposalsFor(document, profile) {
  const fields = createFormDetector(document).scan().fields;
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: repeatedRecordAliases,
  });
  return { fields, proposals };
}

function proposalForName(proposals, fields, name) {
  const field = fields.find((candidate) => candidate.name === name);
  assert.ok(field, `Expected detected field ${name}`);
  const proposal = proposals.find((candidate) => candidate.fieldKeys.includes(field.key));
  assert.ok(proposal, `Expected match proposal for ${name}`);
  return proposal;
}

function createFourEducationProfile() {
  const profile = createEmptyProfile();
  profile.education.push(
    educationRecord("ssc", "SSC", "S.S.C", "Test Secondary School", 2010),
    educationRecord("hsc", "HSC", "H.S.C", "Test College", 2012),
    educationRecord("graduation", "Graduation", "B.Sc.", "Test University", 2016),
    educationRecord("masters", "Masters", "M.Sc.", "Test University", 2018),
  );
  profile.otherQualifications.push(
    { id: "certificate-a", title: "Test Certificate A", issuer: "Test Issuer A", date: "", details: "" },
    { id: "certificate-b", title: "Test Certificate B", issuer: "Test Issuer B", date: "", details: "" },
  );
  return profile;
}

test("maps SSC, HSC, graduation, masters, and additional qualifications by detected row order", () => {
  const { dom, document } = createDocument();
  const { fields, proposals } = proposalsFor(document, createFourEducationProfile());
  const expectations = [
    ["education[0][examination]", "education.ssc.examination", "S.S.C"],
    ["education[1][examination]", "education.hsc.examination", "H.S.C"],
    ["education[2][examination]", "education.graduation.examination", "B.Sc."],
    ["education[3][examination]", "education.masters.examination", "M.Sc."],
    ["qualification[0][title]", "otherQualifications.certificate-a.title", "Test Certificate A"],
    ["qualification[1][title]", "otherQualifications.certificate-b.title", "Test Certificate B"],
  ];

  for (const [name, profileKey, value] of expectations) {
    const proposal = proposalForName(proposals, fields, name);
    assert.equal(proposal.status, "high", name);
    assert.equal(proposal.selectedProfileKey, profileKey, name);
    assert.equal(buildFillInstructions([proposal], {})[0]?.value, value, name);
  }
  assert.equal(
    new Set(
      expectations.map(([name]) =>
        proposalForName(proposals, fields, name).selectedProfileKey,
      ),
    ).size,
    expectations.length,
  );

  for (let row = 0; row < 4; row += 1) {
    const institution = proposalForName(proposals, fields, `education[${row}][institution]`);
    const year = proposalForName(proposals, fields, `education[${row}][passing_year]`);
    assert.equal(institution.status, "high");
    assert.equal(year.status, "high");
    assert.equal(
      year.selectedProfileKey,
      `education.${["ssc", "hsc", "graduation", "masters"][row]}.passingYear`,
    );
  }

  dom.window.close();
});

test("leaves rows empty when profile records are missing and detects a dynamically added row", async () => {
  const { dom, document } = createDocument();
  const profile = createEmptyProfile();
  profile.education.push(
    educationRecord("ssc", "SSC", "S.S.C", "Test Secondary School", 2010),
    educationRecord("hsc", "HSC", "H.S.C", "Test College", 2012),
  );

  const detector = createFormDetector(document);
  const initialFields = detector.scan().fields;
  const initialProposals = matchProfileToFields(initialFields, profile, undefined, {
    fieldAliases: repeatedRecordAliases,
  });
  const absentGraduation = proposalForName(
    initialProposals,
    initialFields,
    "education[2][examination]",
  );
  assert.equal(absentGraduation.status, "unknown");
  assert.equal(buildFillInstructions([absentGraduation], {}).length, 0);

  const updates = [];
  const stop = detector.observe((result) => updates.push(result), {
    maxDurationMs: 1_000,
    debounceMs: 5,
  });
  const row = document.createElement("fieldset");
  row.className = "education-row";
  row.innerHTML = `
    <legend>Education record</legend>
    <label>Examination <input name="education[4][examination]"></label>
    <label>Institution <input name="education[4][institution]"></label>
    <label>Passing year <input name="education[4][passing_year]" type="number"></label>
  `;
  document.querySelector("#education-rows").append(row);
  await new Promise((resolve) => setTimeout(resolve, 30));
  stop();

  assert.equal(updates.length, 1);
  assert.equal(
    updates[0].fields.find((field) => field.name === "education[4][examination]")?.repeatedSection?.index,
    5,
  );
  profile.education.push(
    educationRecord("empty-third-record", "", "", "", undefined),
    educationRecord("empty-fourth-record", "", "", "", undefined),
  );
  const fifthEducationRecord = educationRecord(
    "additional-degree",
    "Additional qualification",
    "Postgraduate Diploma",
    "Test Institute",
    2020,
  );
  profile.education.push(fifthEducationRecord);
  const fifthProposal = proposalForName(
    matchProfileToFields(updates[0].fields, profile, undefined, {
      fieldAliases: repeatedRecordAliases,
    }),
    updates[0].fields,
    "education[4][examination]",
  );
  assert.equal(fifthProposal.selectedProfileKey, "education.additional-degree.examination");
  assert.equal(fifthProposal.candidates[0]?.value, "Postgraduate Diploma");
  dom.window.close();
});
