import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { createFormDetector } from "../src/detection/form-detector.ts";
import { createFormFiller } from "../src/filling/form-filler.ts";

function createDocument(html) {
  return new JSDOM(html, { url: "https://forms.example.test/application" }).window.document;
}

function textInstruction(field, value, valueKind = "text") {
  return {
    proposalId: `proposal-${field.key}`,
    fieldKeys: [field.key],
    profileKey: "personal.fullNameEnglish",
    value,
    valueKind,
    confidence: 0.96,
    ...(field.dependentOnFieldKey ? { dependentOnFieldKey: field.dependentOnFieldKey } : {}),
  };
}

test("fills using native setters, dispatches observable events, and restores original values", async () => {
  const document = createDocument(`
    <form>
      <label for="name">Full name</label><input id="name" name="fullName">
      <label for="email">Email address</label><input id="email" name="emailAddress" type="email">
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const name = result.fields.find((field) => field.name === "fullName");
  const email = result.fields.find((field) => field.name === "emailAddress");
  const input = document.querySelector("#name");
  const observed = [];
  input.addEventListener("input", (event) => observed.push([event.type, event.bubbles, event.composed]));
  input.addEventListener("change", (event) => observed.push([event.type, event.bubbles, event.composed]));
  const filler = createFormFiller(document, detector);

  const filled = await filler.fill(result.scanId, [
    textInstruction(name, "A new name"),
    textInstruction(email, "person@example.test", "email"),
  ]);
  assert.equal(filled.success, true);
  assert.equal(filled.filledFieldCount, 2);
  assert.equal(filled.undoAvailable, true);
  assert.equal(filler.hasUndo(result.scanId), true);
  assert.equal(input.value, "A new name");
  assert.deepEqual(observed, [
    ["input", true, true],
    ["change", true, true],
  ]);

  const repeatedFill = await filler.fill(result.scanId, [
    textInstruction(name, "A new name"),
  ]);
  assert.equal(repeatedFill.success, true);
  assert.equal(repeatedFill.undoAvailable, true);
  const undone = filler.undo(result.scanId);
  assert.equal(undone.success, true);
  assert.equal(undone.filledFieldCount, 2);
  assert.equal(undone.undoAvailable, false);
  assert.equal(filler.hasUndo(result.scanId), false);
  assert.equal(input.value, "");
  assert.equal(document.querySelector("#email").value, "");
});

test("updates checkbox and radio controls without selecting a final submission action", async () => {
  const document = createDocument(`
    <form>
      <label><input type="checkbox" name="currentlyWorking"> Currently working</label>
      <fieldset>
        <legend>Gender</legend>
        <label><input type="radio" name="gender" value="f"> Female</label>
        <label><input type="radio" name="gender" value="m"> Male</label>
      </fieldset>
      <button type="submit">Submit application</button>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const checkbox = result.fields.find((field) => field.name === "currentlyWorking");
  const radios = result.fields.filter((field) => field.name === "gender");
  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(result.scanId, [
    {
      proposalId: "currently-working",
      fieldKeys: [checkbox.key],
      profileKey: "employment.record.currentlyWorking",
      value: "true",
      valueKind: "boolean",
      confidence: 0.96,
    },
    {
      proposalId: "gender",
      fieldKeys: radios.map((field) => field.key),
      profileKey: "personal.gender",
      value: "female",
      valueKind: "text",
      confidence: 0.96,
      optionValue: "f",
      optionFieldKey: radios[0].choiceValue === "f" ? radios[0].key : radios[1].key,
    },
  ]);

  assert.equal(filled.success, true);
  assert.equal(document.querySelector('[name="currentlyWorking"]').checked, true);
  assert.equal(document.querySelector('[name="gender"][value="f"]').checked, true);
  assert.equal(document.querySelector('[name="gender"][value="m"]').checked, false);
  assert.equal(document.querySelector("form").dataset.submitted, undefined);
});

test("does not overwrite existing text, select, or radio values", async () => {
  const document = createDocument(`
    <form>
      <label for="name">Full name</label>
      <input id="name" name="fullName" value="Typed by user">
      <label for="district">District</label>
      <select id="district" name="district">
        <option value="">Choose</option>
        <option value="Dhaka" selected>Dhaka</option>
        <option value="Chattogram">Chattogram</option>
      </select>
      <fieldset>
        <legend>Gender</legend>
        <label><input type="radio" name="gender" value="female"> Female</label>
        <label><input type="radio" name="gender" value="male" checked> Male</label>
      </fieldset>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const name = result.fields.find((field) => field.name === "fullName");
  const district = result.fields.find((field) => field.name === "district");
  const gender = result.fields.filter((field) => field.name === "gender");
  const filler = createFormFiller(document, detector);

  const outcome = await filler.fill(result.scanId, [
    textInstruction(name, "A different name"),
    { ...textInstruction(district, "Chattogram"), optionValue: "Chattogram" },
    {
      proposalId: "gender",
      fieldKeys: gender.map((field) => field.key),
      profileKey: "personal.gender",
      value: "female",
      valueKind: "text",
      confidence: 0.96,
      optionValue: "female",
      optionFieldKey: gender.find((field) => field.choiceValue === "female").key,
    },
  ]);

  assert.equal(outcome.success, false);
  assert.equal(outcome.skippedFieldCount, 3);
  assert.equal(document.querySelector("#name").value, "Typed by user");
  assert.equal(document.querySelector("#district").value, "Dhaka");
  assert.equal(document.querySelector('[name="gender"][value="male"]').checked, true);
  assert.equal(document.querySelector('[name="gender"][value="female"]').checked, false);
  assert.ok(outcome.errors.every((error) => !error.includes("Typed by user")));
});

test("checkbox activation dispatches page click behavior and remains undoable", async () => {
  const document = createDocument(`
    <form>
      <label><input id="same" type="checkbox" name="sameAsPresent"> Same as present address</label>
      <input id="permanent" name="permanentAddress">
    </form>
  `);
  const checkbox = document.querySelector("#same");
  const permanent = document.querySelector("#permanent");
  checkbox.addEventListener("click", () => {
    permanent.value = checkbox.checked ? "present value" : "";
    permanent.disabled = checkbox.checked;
  });
  const detector = createFormDetector(document);
  const result = detector.scan();
  const field = result.fields.find((item) => item.name === "sameAsPresent");
  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(result.scanId, [
    {
      proposalId: "same-as-present",
      fieldKeys: [field.key],
      profileKey: "addresses.permanentSameAsPresent",
      value: "true",
      valueKind: "boolean",
      confidence: 0.99,
    },
  ]);

  assert.equal(filled.success, true);
  assert.equal(checkbox.checked, true);
  assert.equal(permanent.value, "present value");
  assert.equal(permanent.disabled, true);
  const undone = filler.undo(result.scanId);
  assert.equal(undone.success, true);
  assert.equal(checkbox.checked, false);
  assert.equal(permanent.value, "");
  assert.equal(permanent.disabled, false);
});

test("refuses ambiguous radio side effects and invalid number values without mutating controls", async () => {
  const document = createDocument(`
    <form>
      <label><input type="radio" name="choice" value="a"> Option A</label>
      <label><input type="radio" name="choice" value="b" checked> Option B</label>
      <input type="radio" name="choice" value="hidden" style="display:none">
      <label for="roll">Roll number</label><input id="roll" name="rollNumber" type="number" value="12">
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const radios = result.fields.filter((field) => field.inputType === "radio");
  const roll = result.fields.find((field) => field.name === "rollNumber");
  const filler = createFormFiller(document, detector);
  const outcome = await filler.fill(result.scanId, [
    {
      proposalId: "radio",
      fieldKeys: radios.map((field) => field.key),
      profileKey: "personal.gender",
      value: "female",
      valueKind: "text",
      confidence: 0.96,
      optionValue: "a",
      optionFieldKey: radios[0].key,
    },
    {
      ...textInstruction(roll, "not-a-number", "number"),
    },
  ]);

  assert.equal(outcome.success, false);
  assert.equal(document.querySelector('[name="choice"][value="b"]').checked, true);
  assert.equal(document.querySelector('[name="choice"][value="a"]').checked, false);
  assert.equal(document.querySelector("#roll").value, "12");
  assert.equal(outcome.undoAvailable, false);
});

test("waits for dependent select options and does not create undo state on timeout", async () => {
  const document = createDocument(`
    <form>
      <label for="country">Country</label>
      <select id="country" name="country"><option value="bd">Bangladesh</option></select>
      <label for="district">District</label>
      <select id="district" name="district" data-dependent-on="country">
        <option value="">Choose district</option>
      </select>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const district = result.fields.find((field) => field.name === "district");
  const filler = createFormFiller(document, detector, 100);
  const operation = filler.fill(result.scanId, [
    {
      ...textInstruction(district, "Dhaka"),
      optionValue: "dhaka",
    },
  ]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const option = document.createElement("option");
  option.value = "dhaka";
  option.textContent = "Dhaka";
  document.querySelector("#district").append(option);
  const filled = await operation;

  assert.equal(filled.success, true);
  assert.equal(document.querySelector("#district").value, "dhaka");
  assert.equal(filled.undoAvailable, true);
  assert.equal(filler.undo(result.scanId).success, true);
  assert.equal(document.querySelector("#district").value, "");

  const timeoutDocument = createDocument(`
    <form>
      <label for="country">Country</label>
      <select id="country" name="country"><option value="bd">Bangladesh</option></select>
      <label for="district">District</label>
      <select id="district" name="district" data-dependent-on="country">
        <option value="">Choose district</option>
      </select>
    </form>
  `);
  const timeoutDetector = createFormDetector(timeoutDocument);
  const timeoutScan = timeoutDetector.scan();
  const timeoutField = timeoutScan.fields.find((field) => field.name === "district");
  const timeoutFiller = createFormFiller(timeoutDocument, timeoutDetector, 5);
  const timedOut = await timeoutFiller.fill(timeoutScan.scanId, [
    { ...textInstruction(timeoutField, "Missing"), optionValue: "missing" },
  ]);
  assert.equal(timedOut.success, false);
  assert.equal(timedOut.undoAvailable, false);
});

test("preserves a user selection made while waiting for a dependent option", async () => {
  const document = createDocument(`
    <form>
      <label for="country">Country</label>
      <select id="country" name="country"><option value="bd">Bangladesh</option></select>
      <label for="district">District</label>
      <select id="district" name="district" data-dependent-on="country">
        <option value="">Choose district</option>
      </select>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const district = result.fields.find((field) => field.name === "district");
  const filler = createFormFiller(document, detector, 100);
  const operation = filler.fill(result.scanId, [
    { ...textInstruction(district, "Dhaka"), optionValue: "dhaka" },
  ]);

  await new Promise((resolve) => setTimeout(resolve, 10));
  const select = document.querySelector("#district");
  const manualOption = document.createElement("option");
  manualOption.value = "manual";
  manualOption.textContent = "User selection";
  select.append(manualOption);
  select.value = "manual";
  const targetOption = document.createElement("option");
  targetOption.value = "dhaka";
  targetOption.textContent = "Dhaka";
  select.append(targetOption);

  const outcome = await operation;
  assert.equal(outcome.success, false);
  assert.equal(outcome.skippedFieldCount, 1);
  assert.equal(select.value, "manual");
  assert.equal(outcome.undoAvailable, false);
});

test("does not change a parent selection when it would clear an existing dependent value", async () => {
  const document = createDocument(`
    <form>
      <label for="district">District</label>
      <select id="district" name="district">
        <option value="">Choose</option><option value="dinajpur">Dinajpur</option>
      </select>
      <label for="upazila">Upazila</label>
      <select id="upazila" name="upazila" data-dependent-on="district">
        <option value="existing" selected>Existing user choice</option>
      </select>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const district = result.fields.find((field) => field.name === "district");
  const upazila = result.fields.find((field) => field.name === "upazila");
  const filler = createFormFiller(document, detector);
  const outcome = await filler.fill(result.scanId, [
    {
      ...textInstruction(district, "Dinajpur"),
      optionValue: "dinajpur",
      dependentFieldKeys: [upazila.key],
    },
    {
      ...textInstruction(upazila, "Fulbari"),
      optionValue: "fulbari",
      dependentOnFieldKey: district.key,
    },
  ]);

  assert.equal(outcome.success, false);
  assert.equal(document.querySelector("#district").value, "");
  assert.equal(document.querySelector("#upazila").value, "existing");
});

test("rechecks fields before filling and leaves removed or protected controls unchanged", async () => {
  const document = createDocument(`
    <form>
      <label for="name">Full name</label><input id="name" name="fullName">
      <label for="safe">Reference</label><input id="safe" name="reference">
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const name = result.fields.find((field) => field.name === "fullName");
  const safe = result.fields.find((field) => field.name === "reference");
  document.querySelector("#name").name = "captchaResponse";
  document.querySelector("#safe").remove();
  const filler = createFormFiller(document, detector);
  const outcome = await filler.fill(result.scanId, [
    textInstruction(name, "Must not fill"),
    textInstruction(safe, "Must not fill"),
  ]);

  assert.equal(outcome.success, false);
  assert.equal(document.querySelector("#name").value, "");
  assert.equal(outcome.filledFieldCount, 0);
  assert.equal(outcome.undoAvailable, false);
});

test("does not restore a fill into a control that became hidden", async () => {
  const document = createDocument(`
    <form>
      <label for="name">Full name</label>
      <div id="field-wrapper"><input id="name" name="fullName"></div>
    </form>
  `);
  const detector = createFormDetector(document);
  const result = detector.scan();
  const field = result.fields.find((item) => item.name === "fullName");
  const filler = createFormFiller(document, detector);
  const filled = await filler.fill(result.scanId, [textInstruction(field, "Filled")]);
  assert.equal(filled.success, true);

  document.querySelector("#field-wrapper").style.display = "none";
  const undone = filler.undo(result.scanId);
  assert.equal(undone.success, false);
  assert.equal(undone.skippedFieldCount, 1);
  assert.equal(document.querySelector("#name").value, "Filled");
});
