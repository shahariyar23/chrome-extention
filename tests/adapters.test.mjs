import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { resolveWebsiteAdapter } from "../src/adapters/registry.ts";
import { createSiteMappingContext } from "../src/adapters/website-context.ts";
import { applyNdrFieldHints, ndrAdapter } from "../src/adapters/teletalk/ndr.ts";
import { createFormDetector } from "../src/detection/form-detector.ts";
import { createFormFiller } from "../src/filling/form-filler.ts";
import {
  buildFillInstructions,
  matchProfileToFields,
} from "../src/matching/match-fields.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";

const fixture = readFileSync(new URL("./fixtures/ndr-application.html", import.meta.url), "utf8");

function createNdrDocument() {
  const dom = new JSDOM(fixture, {
    url: "https://ndr.teletalk.com.bd/application.php?circular=not-persisted",
    runScripts: "dangerously",
    pretendToBeVisual: true,
  });
  return { dom, document: dom.window.document };
}

function proposalByName(proposals, fields, name) {
  const field = fields.find((item) => item.name === name);
  assert.ok(field, `Expected NDR field ${name}`);
  const proposal = proposals.find((item) => item.fieldKeys.includes(field.key));
  assert.ok(proposal, `Expected a proposal for ${name}`);
  return proposal;
}

test("resolves only the supported NDR application path and uses a sanitized site context", () => {
  const { dom, document } = createNdrDocument();
  const fields = createFormDetector(document).scan().fields;
  const context = createSiteMappingContext(dom.window.location.href);

  assert.deepEqual(context, {
    hostname: "ndr.teletalk.com.bd",
    pathname: "/application.php",
  });
  assert.equal(resolveWebsiteAdapter(context, fields).status, "matched");
  assert.equal(
    resolveWebsiteAdapter({ hostname: context.hostname, pathname: "/posts.php" }, fields).status,
    "mismatch",
  );
  assert.equal(
    resolveWebsiteAdapter({ hostname: "jobs.example.test", pathname: "/application.php" }, fields)
      .status,
    "unregistered",
  );
  dom.window.close();
});

test("applies NDR aliases to profile fields without conflating SSC and HSC records", () => {
  const { dom, document } = createNdrDocument();
  const detected = createFormDetector(document).scan();
  const fields = applyNdrFieldHints(detected.fields);
  const profile = createEmptyProfile();
  profile.personal.fullNameEnglish = "Example Applicant";
  profile.personal.fullNameBengali = "উদাহরণ";
  profile.personal.fatherNameEnglish = "Example Father";
  profile.personal.fatherNameBengali = "উদাহরণ পিতা";
  profile.personal.gender = "female";
  profile.education.push({
    id: "ssc-record",
    educationLevel: "SSC",
    examination: "S.S.C",
    institution: "",
    boardOrUniversity: "Dhaka",
    groupOrSubject: "Science",
    rollNumber: "12345",
    registrationNumber: "54321",
    resultType: "GPA out of 5",
    resultValue: "4.5",
    passingYear: 2018,
    courseDuration: "",
  });
  profile.education.push({
    id: "hsc-record",
    educationLevel: "HSC",
    examination: "H.S.C",
    institution: "",
    boardOrUniversity: "Dhaka",
    groupOrSubject: "Science",
    rollNumber: "98765",
    registrationNumber: "",
    resultType: "GPA out of 5",
    resultValue: "4.2",
    passingYear: 2020,
    courseDuration: "",
  });

  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });

  assert.equal(proposalByName(proposals, fields, "name").selectedProfileKey, "personal.fullNameEnglish");
  assert.equal(proposalByName(proposals, fields, "name_bn").selectedProfileKey, "personal.fullNameBengali");
  const fatherBengali = proposalByName(proposals, fields, "father_bn");
  assert.equal(fatherBengali.status, "high");
  assert.equal(fatherBengali.selectedProfileKey, "personal.fatherNameBengali");
  assert.equal(
    proposalByName(proposals, fields, "ssc_exam").selectedProfileKey,
    "education.ssc-record.examination",
    JSON.stringify(proposalByName(proposals, fields, "ssc_exam")),
  );
  assert.equal(proposalByName(proposals, fields, "hsc_exam").selectedProfileKey, "education.hsc-record.examination");
  assert.equal(proposalByName(proposals, fields, "ssc_group").status, "review");
  dom.window.close();
});

test("waits for NDR dependent dropdowns and prepares only requested repeat rows", async () => {
  const { dom, document } = createNdrDocument();
  const detector = createFormDetector(document);
  document.getElementById("if_applicable_exp").click();

  let detected = detector.scan();
  assert.equal(ndrAdapter.getExperienceRowCount(detected.fields), 1);
  assert.equal(ndrAdapter.prepareRepeatedRows(document, "employment", 1), 1);
  detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  assert.equal(ndrAdapter.getExperienceRowCount(fields), 2);

  const rowTwo = fields.find((field) => field.name === "job[1][organization]");
  assert.equal(rowTwo.repeatedSection.index, 2);

  const parent = fields.find((field) => field.name === "present_district");
  const child = fields.find((field) => field.name === "present_upazila");
  const exam = fields.find((field) => field.name === "ssc_exam");
  const group = fields.find((field) => field.name === "ssc_group");
  assert.equal(child.dependentOnFieldKey, parent.key);
  assert.equal(group.dependentOnFieldKey, exam.key);
  const filler = createFormFiller(document, detector, 100);
  const filled = await filler.fill(detected.scanId, [
    {
      proposalId: "present-district",
      fieldKeys: [parent.key],
      profileKey: "addresses.present.district",
      value: "Dhaka",
      valueKind: "text",
      confidence: 0.99,
      optionValue: "Dhaka",
    },
    {
      proposalId: "present-upazila",
      fieldKeys: [child.key],
      profileKey: "addresses.present.upazilaOrPoliceStation",
      value: "Dhaka Sadar",
      valueKind: "text",
      confidence: 0.99,
      optionValue: "Dhaka Sadar",
      dependentOnFieldKey: parent.key,
    },
    {
      proposalId: "ssc-exam",
      fieldKeys: [exam.key],
      profileKey: "education.ssc-record.examination",
      value: "S.S.C",
      valueKind: "text",
      confidence: 0.99,
      optionValue: "S.S.C",
    },
    {
      proposalId: "ssc-group",
      fieldKeys: [group.key],
      profileKey: "education.ssc-record.groupOrSubject",
      value: "Science",
      valueKind: "text",
      confidence: 0.99,
      optionValue: "Science",
      dependentOnFieldKey: exam.key,
    },
  ]);
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("present_upazila").value, "Dhaka Sadar");
  assert.equal(document.getElementById("ssc_group").value, "Science");
  dom.window.close();
});

test("repeat-row indices map each NDR experience control to the corresponding profile record", () => {
  const { dom, document } = createNdrDocument();
  document.getElementById("if_applicable_exp").click();
  ndrAdapter.prepareRepeatedRows(document, "employment", 1);
  const fields = applyNdrFieldHints(createFormDetector(document).scan().fields);
  const profile = createEmptyProfile();
  profile.employment.push(
    {
      id: "first-job",
      organization: "First Organization",
      designation: "Analyst",
      employmentType: "Private",
      startDate: "2020-01-01",
      endDate: "2021-01-01",
      currentlyWorking: false,
      organizationAddress: "First address",
      jobDescription: "First role",
    },
    {
      id: "second-job",
      organization: "Second Organization",
      designation: "Engineer",
      employmentType: "Private",
      startDate: "2022-01-01",
      endDate: "",
      currentlyWorking: true,
      organizationAddress: "Second address",
      jobDescription: "Second role",
    },
  );
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
  });
  const secondOrganization = proposalByName(proposals, fields, "job[1][organization]");

  assert.equal(secondOrganization.status, "high");
  assert.equal(secondOrganization.selectedProfileKey, "employment.second-job.organization");
  dom.window.close();
});

test("currently-working page behavior can be undone without retaining its generated end date", async () => {
  const { dom, document } = createNdrDocument();
  const detector = createFormDetector(document);
  document.getElementById("if_applicable_exp").click();
  const profile = createEmptyProfile();
  profile.employment.push({
    id: "current-job",
    organization: "Current Organization",
    designation: "",
    employmentType: "",
    startDate: "",
    endDate: "",
    currentlyWorking: true,
    organizationAddress: "",
    jobDescription: "",
  });
  const detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });
  const currentWork = proposalByName(
    proposals,
    fields,
    "job[0][currently_working]",
  );
  assert.equal(currentWork.status, "review");
  assert.equal(
    currentWork.candidates[0].profileKey,
    "employment.current-job.currentlyWorking",
  );

  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(
    detected.scanId,
    buildFillInstructions([currentWork], {
      [currentWork.id]: {
        profileKey: currentWork.candidates[0].profileKey,
        approved: true,
      },
    }),
  );
  assert.equal(filled.success, true);
  assert.notEqual(document.getElementById("end-date-0").value, "");
  const undone = filler.undo(detected.scanId);
  assert.equal(undone.success, true);
  assert.equal(document.getElementById("currently-working-0").checked, false);
  assert.equal(document.getElementById("end-date-0").value, "");
  assert.equal(document.getElementById("end-date-0").disabled, false);
  dom.window.close();
});

test("a profile-backed Masters section can be enabled and rescanned without filling unavailable fields", async () => {
  const { dom, document } = createNdrDocument();
  const detector = createFormDetector(document);
  const profile = createEmptyProfile();
  profile.education.push({
    id: "masters-record",
    educationLevel: "Masters",
    examination: "",
    institution: "",
    boardOrUniversity: "",
    groupOrSubject: "",
    rollNumber: "",
    registrationNumber: "",
    resultType: "",
    resultValue: "",
    courseDuration: "",
  });
  const initialScan = detector.scan();
  const fields = applyNdrFieldHints(initialScan.fields);
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
  });
  const applicable = proposalByName(proposals, fields, "if_applicable_mas");
  assert.equal(applicable.status, "high");
  assert.equal(applicable.selectedProfileKey, "education.mastersApplicable");

  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(initialScan.scanId, buildFillInstructions(proposals, {}));
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("if_applicable_mas").checked, true);
  assert.ok(detector.scan().fields.some((field) => field.name === "mas_exam"));
  dom.window.close();
});

test("the NDR same-as-address control copies present values without duplicating permanent profile mappings", async () => {
  const { dom, document } = createNdrDocument();
  const detector = createFormDetector(document);
  const profile = createEmptyProfile();
  profile.addresses.present.district = "Dhaka";
  profile.addresses.permanentSameAsPresent = true;
  const detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    excludeProfileFields: ["addresses.permanent.*"],
  });
  const sameAs = proposalByName(proposals, fields, "same_as_present");
  assert.equal(sameAs.status, "high");
  assert.equal(sameAs.selectedProfileKey, "addresses.permanentSameAsPresent");
  assert.equal(proposalByName(proposals, fields, "permanent_district").status, "review");
  assert.equal(
    proposalByName(proposals, fields, "permanent_district").selectedProfileKey,
    undefined,
  );
  const instructions = buildFillInstructions(proposals, {});
  assert.equal(
    instructions.some((instruction) =>
      instruction.fieldKeys.includes(
        fields.find((field) => field.name === "permanent_district").key,
      ),
    ),
    false,
  );

  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(detected.scanId, instructions);
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("present_district").value, "Dhaka");
  assert.equal(document.getElementById("permanent_district").value, "Dhaka");
  assert.equal(document.getElementById("permanent_district").disabled, true);
  const undone = filler.undo(detected.scanId);
  assert.equal(undone.success, true);
  assert.equal(document.getElementById("present_district").value, "");
  assert.equal(document.getElementById("permanent_district").value, "");
  assert.equal(document.getElementById("permanent_district").disabled, false);
  dom.window.close();
});
