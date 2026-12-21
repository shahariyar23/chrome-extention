import assert from "node:assert/strict";
import test from "node:test";
import {
  BackupError,
  createEncryptedBackup,
  decryptBackup,
  getBackupFilename,
  readBackupMetadata,
  restoreProfileSafely,
} from "../src/backup/backup-service.ts";
import { createEmptyProfile } from "../src/profile/schema.ts";
import { createBackupMetadataStore } from "../src/storage/backup-metadata-store.ts";

const PASSWORD = `test-${crypto.randomUUID()}-backup-passphrase`;
const profile = createEmptyProfile();
profile.personal.fullNameEnglish = "Synthetic Test Person";
profile.contact.emailAddress = "synthetic@example.test";
profile.education.push({
  id: "education-test-1",
  examination: "Synthetic Exam",
  passingYear: 2020,
});
const serializedBackup = await createEncryptedBackup(
  profile,
  PASSWORD,
  "0.1.0",
  "2026-12-19T10:30:00.000Z",
);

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
  };
}

test("export creates an encrypted JSON backup with metadata and a clear filename", async () => {
  const metadata = readBackupMetadata(serializedBackup);
  const container = JSON.parse(serializedBackup);

  assert.equal(metadata.format, "my-job-autofill-backup");
  assert.equal(metadata.backupFormatVersion, 1);
  assert.equal(metadata.createdAt, "2026-12-19T10:30:00.000Z");
  assert.equal(metadata.appVersion, "0.1.0");
  assert.equal(metadata.schemaVersion, 1);
  assert.equal(metadata.encryption.algorithm, "AES-GCM");
  assert.equal(metadata.encryption.keyDerivation, "PBKDF2-SHA-256");
  assert.equal(metadata.encryption.iterations, 600_000);
  assert.equal(Buffer.from(metadata.encryption.salt, "base64").length, 16);
  assert.equal(Buffer.from(metadata.encryption.iv, "base64").length, 12);
  assert.equal(getBackupFilename(metadata.createdAt), "my-job-autofill-backup-2026-12-19.json");
  assert.equal(serializedBackup.includes("Synthetic Test Person"), false);
  assert.ok(container.ciphertext);
});

test("multi-profile backups retain every profile and the active selection", async () => {
  const second = createEmptyProfile();
  second.personal.fullNameEnglish = "Second Applicant";
  const serialized = await createEncryptedBackup({
    profiles: [
      { id: "first", name: "First Applicant", profile },
      { id: "second", name: "Second Applicant", profile: second },
    ],
    activeProfileId: "second",
  }, PASSWORD, "0.1.0", "2026-12-19T10:30:00.000Z");
  const restored = await decryptBackup(serialized, PASSWORD);
  assert.equal(restored.collection?.profiles.length, 2);
  assert.equal(restored.collection?.activeProfileId, "second");
  assert.equal(restored.profile.personal.fullNameEnglish, "Second Applicant");
});

test("encrypted backup imports to the complete validated profile", async () => {
  const restored = await decryptBackup(serializedBackup, PASSWORD);

  assert.equal(restored.profile.personal.fullNameEnglish, "Synthetic Test Person");
  assert.equal(restored.profile.contact.emailAddress, "synthetic@example.test");
  assert.equal(restored.profile.education[0]?.examination, "Synthetic Exam");
  assert.equal(restored.migratedFromVersion, null);
});

test("each export has a unique salt and IV", async () => {
  const secondBackup = await createEncryptedBackup(profile, PASSWORD, "0.1.0");
  const firstMetadata = readBackupMetadata(serializedBackup);
  const secondMetadata = readBackupMetadata(secondBackup);

  assert.notEqual(firstMetadata.encryption.salt, secondMetadata.encryption.salt);
  assert.notEqual(firstMetadata.encryption.iv, secondMetadata.encryption.iv);
});

test("incorrect passwords and altered ciphertext are rejected", async () => {
  await assert.rejects(decryptBackup(serializedBackup, "incorrect password"), {
    code: "DECRYPTION_FAILED",
  });

  const corrupted = JSON.parse(serializedBackup);
  const index = Math.floor(corrupted.ciphertext.length / 2);
  const replacement = corrupted.ciphertext[index] === "A" ? "B" : "A";
  corrupted.ciphertext =
    corrupted.ciphertext.slice(0, index) + replacement + corrupted.ciphertext.slice(index + 1);

  await assert.rejects(decryptBackup(JSON.stringify(corrupted), PASSWORD), {
    code: "DECRYPTION_FAILED",
  });
});

test("malformed, incomplete, and incompatible backup files are rejected", async () => {
  assert.throws(() => readBackupMetadata("{"), { code: "INVALID_JSON" });
  assert.throws(() => readBackupMetadata("{}"), { code: "INVALID_BACKUP" });

  const unsupported = JSON.parse(serializedBackup);
  unsupported.backupFormatVersion = 2;
  assert.throws(() => readBackupMetadata(JSON.stringify(unsupported)), {
    code: "UNSUPPORTED_BACKUP_VERSION",
  });
});

test("missing optional profile fields restore as empty values", async () => {
  const sparseBackup = await createEncryptedBackup({ schemaVersion: 1 }, PASSWORD, "0.1.0");
  const restored = await decryptBackup(sparseBackup, PASSWORD);

  assert.equal(restored.profile.personal.fullNameEnglish, "");
  assert.equal(restored.profile.addresses.permanent.district, "");
  assert.deepEqual(restored.profile.education, []);
});

test("restore requires explicit confirmation before replacing an existing profile", async () => {
  let storedProfile = createEmptyProfile();
  storedProfile.personal.fullNameEnglish = "Existing Synthetic Person";
  const store = {
    async getProfile() {
      return storedProfile;
    },
    async saveProfile(value) {
      storedProfile = value;
      return value;
    },
  };
  const importedProfile = createEmptyProfile();
  importedProfile.personal.fullNameEnglish = "Restored Synthetic Person";

  await assert.rejects(restoreProfileSafely(store, importedProfile, false), {
    code: "OVERWRITE_CONFIRMATION_REQUIRED",
  });
  assert.equal(storedProfile.personal.fullNameEnglish, "Existing Synthetic Person");

  await restoreProfileSafely(store, importedProfile, true);
  assert.equal(storedProfile.personal.fullNameEnglish, "Restored Synthetic Person");
});

test("restore permits a profile when local storage is empty", async () => {
  let storedProfile = null;
  const store = {
    async getProfile() {
      return storedProfile;
    },
    async saveProfile(value) {
      storedProfile = value;
      return value;
    },
  };

  const restored = await restoreProfileSafely(store, profile, false);
  assert.equal(restored.personal.fullNameEnglish, "Synthetic Test Person");
});

test("backup metadata records and retrieves the last exported backup date", async () => {
  const store = createBackupMetadataStore(createMemoryArea());

  assert.equal(await store.getLastBackupAt(), null);
  await store.setLastBackupAt("2026-12-19T10:30:00.000Z");
  assert.equal(await store.getLastBackupAt(), "2026-12-19T10:30:00.000Z");
  await assert.rejects(store.setLastBackupAt("not-a-date"));
});
