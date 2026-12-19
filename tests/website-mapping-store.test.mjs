import assert from "node:assert/strict";
import test from "node:test";
import { createSiteMappingContext } from "../src/adapters/website-context.ts";
import { createWebsiteMappingStore } from "../src/storage/website-mapping-store.ts";

function createStorageArea() {
  const values = {};
  return {
    values,
    async get(key) {
      return Object.hasOwn(values, key) ? { [key]: structuredClone(values[key]) } : {};
    },
    async set(items) {
      Object.assign(values, structuredClone(items));
    },
    async remove(key) {
      delete values[key];
    },
  };
}

test("website context strips query secrets and normalizes opaque path identifiers", () => {
  const context = createSiteMappingContext(
    "https://jobs.example.test/apply/123456789?session=secret#profile",
  );
  assert.deepEqual(context, {
    hostname: "jobs.example.test",
    pathname: "/apply/:dynamic",
  });
  assert.equal(createSiteMappingContext("chrome://extensions/"), null);
});

test("stores approved field mappings separately and loads them only for the exact form fingerprint", async () => {
  const area = createStorageArea();
  const store = createWebsiteMappingStore(area);
  const context = createSiteMappingContext("https://jobs.example.test/application?key=private");
  const mapping = {
    fieldSignature: "field-v1-a1b2c3d4e5f60718",
    profileKey: "personal.fullNameEnglish",
  };

  assert.equal(await store.saveApprovedMappings(context, "form-v1-1234abcd5678ef90", [mapping]), 1);
  assert.deepEqual(
    await store.getApprovedMappings(context, "form-v1-1234abcd5678ef90"),
    [mapping],
  );
  assert.deepEqual(await store.getApprovedMappings(context, "form-v1-deadbeef12345678"), []);
  const serialized = JSON.stringify(area.values);
  assert.equal(serialized.includes("private"), false);
  assert.equal(serialized.includes("Example Person"), false);
  assert.equal(serialized.includes("personal.fullNameEnglish"), true);

  await store.saveApprovedMappings(context, "form-v1-1234abcd5678ef90", [
    { fieldSignature: "field-v1-deadbeef12345678", profileKey: "contact.emailAddress" },
  ]);
  assert.equal(
    (await store.getApprovedMappings(context, "form-v1-1234abcd5678ef90")).length,
    2,
  );
});

test("rejects mapping contexts with query parameters and leaves stored mappings unchanged", async () => {
  const area = createStorageArea();
  const store = createWebsiteMappingStore(area);
  assert.throws(
    () => store.saveApprovedMappings(
      { hostname: "jobs.example.test", pathname: "/application?token=secret" },
      "form-v1-1234abcd5678ef90",
      [{ fieldSignature: "field-v1-a1b2c3d4e5f60718", profileKey: "personal.fullNameEnglish" }],
    ),
  );
  assert.deepEqual(area.values, {});
});
