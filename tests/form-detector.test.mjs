import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createFormDetector } from "../src/detection/form-detector.ts";

const fixture = await readFile(new URL("./fixtures/form-fixtures.html", import.meta.url), "utf8");

function createFixtureDocument() {
  return new JSDOM(fixture, { url: "https://forms.example.test/application" }).window.document;
}

function fieldByName(result, name) {
  const field = result.fields.find((candidate) => candidate.name === name);
  assert.ok(field, `Expected a detected field named "${name}".`);
  return field;
}

test("detects standard, standalone, and unknown fields with normalized metadata", () => {
  const result = createFormDetector(createFixtureDocument()).scan();

  assert.ok(result.totalDetectedFields > 0);
  assert.equal(result.matchingAvailable, false);
  assert.equal(result.matchedCandidateFields, 0);
  assert.equal(result.unknownFields, result.fields.filter((field) => field.matchStatus === "unknown").length);

  const fullName = fieldByName(result, "fullName");
  assert.equal(fullName.associatedLabel, "Full name");
  assert.equal(fullName.parentSectionHeading, "Personal details");
  assert.equal(fullName.required, true);
  assert.equal(fullName.currentValueStatus, "set");
  assert.ok(fullName.normalized.tokens.includes("full"));
  assert.ok(fullName.normalized.tokens.includes("name"));

  const bengaliName = fieldByName(result, "fullNameBn");
  assert.equal(bengaliName.associatedLabel, "বাংলা নাম");
  assert.ok(bengaliName.normalized.tokens.includes("বাংলা"));

  assert.equal(fieldByName(result, "emailAddress").ariaLabel, "Email address");
  assert.equal(fieldByName(result, "additionalInformation").ariaLabel, "Additional information");
  assert.equal(fieldByName(result, "unknownApplicationField").formIdentifier, "standalone-1");
  assert.equal(result.detectionErrors.length, 0);
});

test("does not return hidden, authentication, CAPTCHA, or current field values", () => {
  const result = createFormDetector(createFixtureDocument()).scan();
  const serialized = JSON.stringify(result);
  const detectedNames = result.fields.map((field) => field.name);

  for (const excludedName of [
    "password",
    "csrf_token",
    "captcha_response",
    "captchaAttachment",
    "challengeAnswer",
    "verificationCode",
    "authToken",
    "passwordConfirmation",
    "hiddenByStyle",
    "hiddenByAria",
    "username",
    "q",
    "navigationSearch",
  ]) {
    assert.ok(!detectedNames.includes(excludedName), `${excludedName} must not be detected.`);
  }
  assert.ok(!serialized.includes("PRIVATE_FORM_VALUE_DO_NOT_RETURN"));
  assert.ok(!serialized.includes("PRIVATE_SECURITY_VALUE"));
  assert.ok(!serialized.includes("PRIVATE_PASSWORD_VALUE"));
});

test("detects dropdown options, dependent dropdown relationships, and unsupported controls", () => {
  const result = createFormDetector(createFixtureDocument()).scan();
  const country = fieldByName(result, "country");
  const district = fieldByName(result, "district");
  const file = fieldByName(result, "attachment");
  const color = fieldByName(result, "favoriteColor");

  assert.deepEqual(country.selectOptions.map((option) => option.label), [
    "Choose country",
    "Bangladesh",
  ]);
  assert.equal(country.controlsDependentDropdowns, true);
  assert.equal(district.dependentDropdown, true);
  assert.equal(district.dependentOnFieldKey, country.key);
  assert.equal(file.matchStatus, "unsupported");
  assert.equal(file.currentValueStatus, "not-applicable");
  assert.equal(color.matchStatus, "unsupported");
  assert.equal(result.unsupportedFields, 2);
});

test("identifies repeated sections without relying on website-specific selectors", () => {
  const result = createFormDetector(createFixtureDocument()).scan();
  const firstOrganization = fieldByName(result, "organizationOne");
  const secondOrganization = fieldByName(result, "organizationTwo");

  assert.ok(firstOrganization.repeatedSection);
  assert.ok(secondOrganization.repeatedSection);
  assert.equal(firstOrganization.repeatedSection.groupId, secondOrganization.repeatedSection.groupId);
  assert.equal(firstOrganization.repeatedSection.index, 1);
  assert.equal(secondOrganization.repeatedSection.index, 2);
  assert.equal(firstOrganization.repeatedSection.count, 2);
  assert.equal(firstOrganization.parentSectionHeading, "Employment history");
});

test("caps large scans and reports unrelated DOM changes without rescanning", async () => {
  const manyFields = Array.from({ length: 501 }, (_, index) => `<input name="field${index}">`).join("");
  const largeDocument = new JSDOM(`<form>${manyFields}</form>`).window.document;
  const largeResult = createFormDetector(largeDocument).scan();
  assert.equal(largeResult.totalDetectedFields, 500);
  assert.equal(largeResult.detectionErrors[0]?.code, "FIELD_LIMIT_REACHED");

  const document = createFixtureDocument();
  const detector = createFormDetector(document);
  const results = [];
  const stop = detector.observe((result) => results.push(result), {
    maxDurationMs: 1_000,
    debounceMs: 5,
  });
  const unrelatedContent = document.createElement("p");
  unrelatedContent.textContent = "An unrelated page update.";
  document.querySelector("main").append(unrelatedContent);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(results.length, 0);
  stop();
});

test("observes dynamically inserted fields with throttling and supports cleanup", async () => {
  const document = createFixtureDocument();
  const detector = createFormDetector(document);
  const initialCount = detector.scan().totalDetectedFields;
  const results = [];
  const stop = detector.observe((result) => results.push(result), {
    maxDurationMs: 1_000,
    debounceMs: 5,
  });

  const dynamicField = document.createElement("input");
  dynamicField.name = "dynamicApplicationField";
  dynamicField.type = "email";
  document.querySelector("#dynamic-fields").append(dynamicField);

  await new Promise((resolve) => setTimeout(resolve, 50));
  stop();

  assert.equal(results.length, 1);
  assert.equal(results[0].totalDetectedFields, initialCount + 1);
  assert.ok(results[0].fields.some((field) => field.name === "dynamicApplicationField"));
});
