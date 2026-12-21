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
import { countMeaningfulEmploymentRecords } from "../src/matching/profile-fields.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";

const fixture = readFileSync(new URL("./fixtures/ndr-application.html", import.meta.url), "utf8");
const educationFixture = readFileSync(
  new URL("./fixtures/ndr-education.html", import.meta.url),
  "utf8",
);

function createNdrDocument() {
  const dom = new JSDOM(fixture, {
    url: "https://ndr.teletalk.com.bd/application.php?circular=not-persisted",
    runScripts: "dangerously",
    pretendToBeVisual: true,
  });
  return { dom, document: dom.window.document };
}

function createNdrEducationDocument() {
  const dom = new JSDOM(educationFixture, {
    url: "https://ndr.teletalk.com.bd/application.php",
    pretendToBeVisual: true,
  });
  for (const level of ["ssc", "hsc", "gra", "mas"]) {
    const resultType = dom.window.document.getElementById(`${level}_result_type`);
    const result = dom.window.document.getElementById(`${level}_result`);
    resultType.addEventListener("change", () => {
      result.style.display = ["4", "5"].includes(resultType.value) ? "" : "none";
    });
  }
  return { dom, document: dom.window.document };
}

function createNdrEducationDetector(document) {
  const conditionalNames = ndrAdapter.conditionallyHiddenFieldNames ?? [];
  return createFormDetector(document, {
    includeConditionallyHiddenControl(element) {
      return (
        element.tagName.toLowerCase() === "input" &&
        element.closest("form")?.id === "applicationForm" &&
        element.classList.contains("gpaVal") &&
        conditionalNames.includes(element.getAttribute("name") ?? element.id)
      );
    },
  });
}

function proposalByName(proposals, fields, name) {
  const field = fields.find((item) => item.name === name);
  assert.ok(field, `Expected NDR field ${name}`);
  const proposal = proposals.find((item) => item.fieldKeys.includes(field.key));
  assert.ok(proposal, `Expected a proposal for ${name}`);
  return proposal;
}

function addDocumentPresenceFields(document) {
  const personalSection = document.querySelector("#applicationForm fieldset");
  personalSection.insertAdjacentHTML(
    "beforeend",
    `
      <label for="breg">Birth Registration</label>
      <select id="breg" name="breg">
        <option value="">Choose</option><option value="1">Yes</option><option value="0">No</option>
      </select>
      <label for="breg_no">Birth Registration Number</label>
      <input id="breg_no" name="breg_no">
      <label for="passport">Passport ID</label>
      <select id="passport" name="passport">
        <option value="">Choose</option><option value="1">Yes</option><option value="0">No</option>
      </select>
      <label for="passport_no">Passport Number</label>
      <input id="passport_no" name="passport_no">
    `,
  );
}

test("maps and fills NDR education fields to independent education records", async () => {
  const { dom, document } = createNdrEducationDocument();
  const detector = createNdrEducationDetector(document);
  const fields = applyNdrFieldHints(detector.scan().fields);
  const profile = createEmptyProfile();
  profile.education.push(
    {
      id: "ssc-record",
      educationLevel: "",
      examination: "S.S.C",
      institution: "",
      boardOrUniversity: "Dhaka",
      groupOrSubject: "Science",
      rollNumber: "123456",
      registrationNumber: "654321",
      resultType: "GPA(out of 5)",
      resultValue: "4.5",
      passingYear: 2019,
      courseDuration: "",
    },
    {
      id: "hsc-record",
      educationLevel: "",
      examination: "H.S.C",
      institution: "",
      boardOrUniversity: "Dhaka",
      groupOrSubject: "Science",
      rollNumber: "789012",
      registrationNumber: "210987",
      resultType: "GPA(out of 5)",
      resultValue: "4.7",
      passingYear: 2021,
      courseDuration: "",
    },
    {
      id: "graduation-record",
      educationLevel: "Graduation",
      examination: "Honors",
      institution: "Ahsanullah University of Science and Technology",
      boardOrUniversity: "",
      groupOrSubject: "Computer Science",
      rollNumber: "",
      registrationNumber: "",
      resultType: "CGPA(out of 5)",
      resultValue: "3.75",
      passingYear: 2026,
      courseDuration: "04 Years",
    },
    {
      id: "masters-record",
      educationLevel: "Masters",
      examination: "M.A",
      institution: "Ahsanullah University of Science and Technology",
      boardOrUniversity: "",
      groupOrSubject: "English",
      rollNumber: "",
      registrationNumber: "",
      resultType: "CGPA(out of 5)",
      resultValue: "3.8",
      passingYear: 2028,
      courseDuration: "02 Years",
    },
  );
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });
  const expected = [
    ["ssc_roll", "education.ssc-record.rollNumber", "123456"],
    ["hsc_roll", "education.hsc-record.rollNumber", "789012"],
    ["ssc_year", "education.ssc-record.passingYear", "2019"],
    ["hsc_year", "education.hsc-record.passingYear", "2021"],
    ["gra_year", "education.graduation-record.passingYear", "2026"],
    ["mas_year", "education.masters-record.passingYear", "2028"],
    ["gra_institute", "education.graduation-record.institution", "Ahsanullah University of Science and Technology"],
    ["mas_institute", "education.masters-record.institution", "Ahsanullah University of Science and Technology"],
    ["gra_subject", "education.graduation-record.groupOrSubject", "Computer Science"],
    ["mas_subject", "education.masters-record.groupOrSubject", "English"],
    ["ssc_result", "education.ssc-record.resultValue", "4.5"],
    ["hsc_result", "education.hsc-record.resultValue", "4.7"],
    ["gra_result", "education.graduation-record.resultValue", "3.75"],
    ["mas_result", "education.masters-record.resultValue", "3.8"],
  ];

  for (const [name, profileKey, value] of expected) {
    const proposal = proposalByName(proposals, fields, name);
    assert.equal(proposal.status, "high", name);
    assert.equal(proposal.selectedProfileKey, profileKey, name);
    assert.equal(buildFillInstructions([proposal], {})[0]?.value, value, name);
  }

  const instructions = buildFillInstructions(proposals, {});
  const filled = await createFormFiller(document, detector, 250).fill(
    detector.scan().scanId,
    instructions,
  );
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("ssc_roll").value, "123456");
  assert.equal(document.getElementById("hsc_roll").value, "789012");
  assert.equal(document.getElementById("ssc_year").value, "2019");
  assert.equal(document.getElementById("hsc_year").value, "2021");
  assert.equal(document.getElementById("gra_year").value, "2026");
  assert.equal(document.getElementById("mas_year").value, "2028");
  assert.equal(document.getElementById("ssc_result").value, "4.5");
  assert.equal(document.getElementById("hsc_result").value, "4.7");
  assert.equal(document.getElementById("gra_result").value, "3.75");
  assert.equal(document.getElementById("mas_result").value, "3.8");

  const profileWithoutMasters = createEmptyProfile();
  profileWithoutMasters.education.push(...profile.education.slice(0, 3));
  profileWithoutMasters.education.push({
    id: "empty-masters-record",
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
  const withoutMastersProposals = matchProfileToFields(fields, profileWithoutMasters, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
  });
  for (const name of ["mas_exam", "mas_institute", "mas_year", "mas_subject", "mas_result"]) {
    const proposal = proposalByName(withoutMastersProposals, fields, name);
    assert.ok(
      !proposal.selectedProfileKey?.startsWith("education.graduation-record."),
      name,
    );
    assert.equal(buildFillInstructions([proposal], {}).length, 0, name);
  }
  dom.window.close();
});

test("waits for the NDR graduation exam to populate its subject options", async () => {
  const { dom, document } = createNdrEducationDocument();
  const detector = createNdrEducationDetector(document);
  const subject = document.getElementById("gra_subject");
  subject.replaceChildren(new dom.window.Option("Select", ""));
  document.getElementById("gra_exam").addEventListener("change", () => {
    dom.window.setTimeout(() => {
      subject.add(new dom.window.Option("Computer Science", "32"));
    }, 0);
  });

  const detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  const exam = fields.find((field) => field.name === "gra_exam");
  const subjectField = fields.find((field) => field.name === "gra_subject");
  const institute = fields.find((field) => field.name === "gra_institute");
  const mastersSubject = fields.find((field) => field.name === "mas_subject");
  assert.equal(subjectField.dependentOnFieldKey, exam.key);
  assert.equal(institute.controlsDependentDropdowns, false);
  assert.equal(mastersSubject.dependentOnFieldKey, undefined);

  const profile = createEmptyProfile();
  profile.education.push({
    id: "graduation-record",
    educationLevel: "Graduation",
    examination: "Honors",
    institution: "",
    boardOrUniversity: "",
    groupOrSubject: "Computer Science",
    rollNumber: "",
    registrationNumber: "",
    resultType: "",
    resultValue: "",
    passingYear: 2026,
    courseDuration: "",
  });
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
  });
  const proposal = proposalByName(proposals, fields, "gra_subject");
  assert.equal(proposal.status, "high");
  assert.equal(proposal.candidates[0]?.optionLabel, "Computer Science");

  const filled = await createFormFiller(document, detector, 250).fill(
    detected.scanId,
    buildFillInstructions(proposals, {}),
  );
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("gra_subject").value, "32");
  dom.window.close();
});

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

test("fills NDR identity fields and resolves a delayed present upazila by text", async () => {
  const { dom, document } = createNdrDocument();
  addDocumentPresenceFields(document);
  for (const name of ["nid", "breg", "passport"]) {
    const yesOption = document.querySelector(`[name="${name}"] option[value="1"]`);
    yesOption.defaultSelected = true;
    yesOption.selected = true;
  }
  const detector = createFormDetector(document);
  const district = document.getElementById("present_district");
  district.add(new dom.window.Option("Dinajpur", "Dinajpur"));
  district.value = "Dinajpur";
  const upazila = document.getElementById("present_upazila");
  upazila.disabled = true;
  let districtEvents = 0;
  district.addEventListener("change", () => {
    districtEvents += 1;
    dom.window.setTimeout(() => {
      upazila.replaceChildren(
        new dom.window.Option("Choose", ""),
        new dom.window.Option("Fulbari", "fulbari-id"),
      );
      upazila.disabled = false;
    }, 0);
  });

  const profile = createEmptyProfile();
  profile.personal.nidNumber = "123456789012";
  profile.personal.birthRegistrationNumber = "19901234567890123";
  profile.personal.dateOfBirth = "1990-02-03";
  profile.addresses.present.district = "Dinajpur";
  profile.addresses.present.upazilaOrPoliceStation = "Fulbari";
  const detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });
  const instructions = buildFillInstructions(proposals, {});

  assert.equal(proposalByName(proposals, fields, "nid").selectedProfileKey, "personal.hasNidNumber");
  assert.equal(
    proposalByName(proposals, fields, "breg").selectedProfileKey,
    "personal.hasBirthRegistrationNumber",
  );
  assert.equal(
    proposalByName(proposals, fields, "passport").selectedProfileKey,
    "personal.hasPassportNumber",
  );
  assert.equal(proposalByName(proposals, fields, "present_upazila").status, "high");
  assert.ok(
    instructions.find((instruction) =>
      instruction.fieldKeys.includes(fields.find((field) => field.name === "present_district").key),
    )?.dependentFieldKeys?.includes(
      fields.find((field) => field.name === "present_upazila").key,
    ),
  );

  const dobEvents = [];
  document.getElementById("dob").addEventListener("input", (event) => dobEvents.push(event.type));
  document.getElementById("dob").addEventListener("change", (event) => dobEvents.push(event.type));
  const filler = createFormFiller(document, detector, 250);
  const filled = await filler.fill(detected.scanId, instructions);

  assert.equal(filled.success, true);
  assert.equal(document.getElementById("nid").value, "1");
  assert.equal(document.getElementById("nid_no").value, "123456789012");
  assert.equal(document.getElementById("breg").value, "1");
  assert.equal(document.getElementById("breg_no").value, "19901234567890123");
  assert.equal(document.getElementById("passport").value, "0");
  assert.equal(document.getElementById("passport_no").value, "");
  assert.equal(document.getElementById("dob").value, "1990-02-03");
  assert.deepEqual(dobEvents, ["input", "change"]);
  assert.equal(district.value, "Dinajpur");
  assert.ok(districtEvents > 0);
  assert.equal(upazila.value, "fulbari-id");
  assert.equal(upazila.selectedOptions[0].textContent, "Fulbari");
  assert.equal(filler.undo(detected.scanId).success, true);
  assert.equal(upazila.value, "");
  assert.equal(upazila.disabled, true);
  dom.window.close();
});

test("selects No for missing NDR identity numbers without filling their number inputs", async () => {
  const { dom, document } = createNdrDocument();
  addDocumentPresenceFields(document);
  for (const name of ["nid", "breg", "passport"]) {
    const yesOption = document.querySelector(`[name="${name}"] option[value="1"]`);
    yesOption.defaultSelected = true;
    yesOption.selected = true;
  }
  const detector = createFormDetector(document);
  const detected = detector.scan();
  const fields = applyNdrFieldHints(detected.fields);
  const proposals = matchProfileToFields(fields, createEmptyProfile(), undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
  });
  const instructions = buildFillInstructions(proposals, {});
  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(detected.scanId, instructions);

  assert.equal(filled.success, true);
  for (const name of ["nid", "breg", "passport"]) {
    assert.equal(document.querySelector(`[name="${name}"]`).value, "0", name);
  }
  for (const name of ["nid_no", "breg_no", "passport_no"]) {
    assert.equal(document.querySelector(`[name="${name}"]`).value, "", name);
  }
  dom.window.close();
});

test("does not replace a non-default user-selected document answer", async () => {
  const { dom, document } = createNdrDocument();
  addDocumentPresenceFields(document);
  for (const name of ["nid", "breg", "passport"]) {
    document.querySelector(`[name="${name}"] option[value="1"]`).selected = true;
  }
  const detector = createFormDetector(document);
  const detected = detector.scan();
  const proposals = matchProfileToFields(
    applyNdrFieldHints(detected.fields),
    createEmptyProfile(),
    undefined,
    {
      fieldAliases: ndrAdapter.fieldAliases,
      optionAliases: ndrAdapter.optionAliases,
    },
  );
  const filler = createFormFiller(document, detector);
  await filler.fill(detected.scanId, buildFillInstructions(proposals, {}));

  for (const name of ["nid", "breg", "passport"]) {
    assert.equal(document.querySelector(`[name="${name}"]`).value, "1", name);
  }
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
  assert.equal(
    proposalByName(proposals, fields, "same_as_present").selectedProfileKey,
    "addresses.permanentSameAsPresent",
  );
  const fatherBengali = proposalByName(proposals, fields, "father_bn");
  assert.equal(fatherBengali.status, "high");
  assert.equal(fatherBengali.selectedProfileKey, "personal.fatherNameBengali");
  assert.equal(
    proposalByName(proposals, fields, "ssc_exam").selectedProfileKey,
    "education.ssc-record.examination",
    JSON.stringify(proposalByName(proposals, fields, "ssc_exam")),
  );
  assert.equal(proposalByName(proposals, fields, "hsc_exam").selectedProfileKey, "education.hsc-record.examination");
  assert.equal(proposalByName(proposals, fields, "ssc_group").status, "high");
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

test("prepares only missing NDR job rows and maps dates and optional values by row index", async () => {
  const { dom, document } = createNdrDocument();
  const detector = createFormDetector(document);
  document.getElementById("if_applicable_exp").click();
  const profile = createEmptyProfile();
  profile.employment.push(
    {
      id: "first-job",
      organization: "First Organization",
      designation: "Analyst",
      employmentType: "Private",
      startDate: "2020-01-02",
      endDate: "2021-03-04",
      currentlyWorking: false,
      organizationAddress: "First address",
      jobDescription: "First role",
    },
    {
      id: "second-job",
      organization: "Second Organization",
      designation: "Engineer",
      employmentType: "Private",
      startDate: "2022-05-06",
      endDate: "",
      currentlyWorking: true,
      organizationAddress: "",
      jobDescription: "",
    },
  );

  const initialFields = detector.scan().fields;
  const missingRows = Math.max(
    0,
    countMeaningfulEmploymentRecords(profile) -
      ndrAdapter.getExperienceRowCount(initialFields),
  );
  assert.equal(missingRows, 1);
  assert.equal(ndrAdapter.prepareRepeatedRows(document, "employment", missingRows), 1);

  const detected = detector.scan();
  let fields = applyNdrFieldHints(detected.fields);
  const remainingRows = Math.max(
    0,
    countMeaningfulEmploymentRecords(profile) - ndrAdapter.getExperienceRowCount(fields),
  );
  assert.equal(remainingRows, 0);
  assert.equal(ndrAdapter.getExperienceRowCount(fields), 2);

  const proposals = matchProfileToFields(fields, profile, undefined, {
    fieldAliases: ndrAdapter.fieldAliases,
    optionAliases: ndrAdapter.optionAliases,
    reviewProfileFields: ndrAdapter.reviewProfileFields,
  });
  const expectedRows = [
    ["job[0][organization]", "employment.first-job.organization", "First Organization"],
    ["job[0][job_start_date]", "employment.first-job.startDate", "2020-01-02"],
    ["job[0][job_end_date]", "employment.first-job.endDate", "2021-03-04"],
    ["job[1][organization]", "employment.second-job.organization", "Second Organization"],
    ["job[1][job_start_date]", "employment.second-job.startDate", "2022-05-06"],
  ];
  for (const [name, profileKey, value] of expectedRows) {
    const proposal = proposalByName(proposals, fields, name);
    assert.equal(proposal.status, "high", name);
    assert.equal(proposal.selectedProfileKey, profileKey, name);
    assert.equal(buildFillInstructions([proposal], {})[0]?.value, value, name);
  }

  const currentWork = proposalByName(
    proposals,
    fields,
    "job[1][currently_working]",
  );
  assert.equal(currentWork.status, "review");
  assert.equal(currentWork.candidates[0]?.profileKey, "employment.second-job.currentlyWorking");

  const instructions = buildFillInstructions([currentWork], {
    [currentWork.id]: {
      profileKey: "employment.second-job.currentlyWorking",
      approved: true,
    },
  });
  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(detected.scanId, instructions);
  assert.equal(filled.success, true);
  assert.equal(document.getElementById("currently-working-1").checked, true);
  assert.notEqual(document.getElementById("end-date-1").value, "");
  assert.equal(document.getElementById("office-address-1").value, "");
  assert.equal(document.getElementById("job-description-1").value, "");
  const undone = filler.undo(detected.scanId);
  assert.equal(undone.success, true);
  assert.equal(document.getElementById("currently-working-1").checked, false);
  assert.equal(document.getElementById("end-date-1").value, "");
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
