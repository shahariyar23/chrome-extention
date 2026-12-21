import { z } from "zod";
import { migrateProfileData, UnsupportedProfileVersionError } from "../profile/migrations.ts";
import { profileSchema, type PersonalProfile } from "../profile/schema.ts";
import type { ProfileCollection, StoredProfile } from "../storage/profile-store.ts";

export const BACKUP_FORMAT_VERSION = 1;
export const PBKDF2_ITERATIONS = 600_000;
export const MAX_BACKUP_FILE_BYTES = 20_000_000;
const MAX_PBKDF2_ITERATIONS = 1_000_000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 1024;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH_BITS = 128;
const BACKUP_FORMAT = "my-job-autofill-backup";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function isValidTimestamp(value: string): boolean {
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

export class BackupError extends Error {
  readonly code:
    | "INVALID_JSON"
    | "INVALID_BACKUP"
    | "UNSUPPORTED_BACKUP_VERSION"
    | "UNSUPPORTED_PROFILE_VERSION"
    | "INVALID_PASSWORD"
    | "PASSWORD_REQUIRED"
    | "DECRYPTION_FAILED"
    | "INVALID_PROFILE"
    | "PROFILE_VERSION_MISMATCH"
    | "OVERWRITE_CONFIRMATION_REQUIRED"
    | "CRYPTO_UNAVAILABLE"
    | "FILE_TOO_LARGE"
    | "FILE_NOT_SELECTED";

  constructor(
    code: BackupError["code"],
    message: string,
  ) {
    super(message);
    this.name = "BackupError";
    this.code = code;
  }
}

const backupHeaderSchema = z
  .object({
    format: z.literal(BACKUP_FORMAT),
    backupFormatVersion: z.number().int(),
    createdAt: z.string().refine(isValidTimestamp),
    appVersion: z.string().refine((value) => value.trim().length > 0),
    schemaVersion: z.number().int().min(0),
    encryption: z
      .object({
        algorithm: z.literal("AES-GCM"),
        keyDerivation: z.literal("PBKDF2-SHA-256"),
        iterations: z
          .number()
          .int()
          .min(PBKDF2_ITERATIONS)
          .max(MAX_PBKDF2_ITERATIONS),
        salt: z.string().min(1),
        iv: z.string().min(1),
      })
      .strict(),
  })
  .strict();

const encryptedBackupSchema = backupHeaderSchema.extend({
  ciphertext: z.string().min(1),
});

export type BackupMetadata = z.infer<typeof backupHeaderSchema>;

export interface DecryptedBackup {
  profile: PersonalProfile;
  /** Present for multi-profile exports. `profile` remains the active profile for old callers. */
  collection?: ProfileCollection;
  metadata: BackupMetadata;
  migratedFromVersion: number | null;
}

export interface ProfileRestoreStore {
  getProfile(): Promise<PersonalProfile | null>;
  saveProfile(profile: unknown): Promise<PersonalProfile>;
}

export function getBackupFilename(createdAt: string | Date = new Date()): string {
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    throw new BackupError("INVALID_BACKUP", "The backup date is invalid.");
  }

  return `my-job-autofill-backup-${date.toISOString().slice(0, 10)}.json`;
}

export async function createEncryptedBackup(
  profile: PersonalProfile | ProfileCollection,
  password: string,
  appVersion: string,
  createdAt = new Date().toISOString(),
): Promise<string> {
  ensureCryptoAvailable();
  validateExportPassword(password);

  const collection = isProfileCollection(profile) ? validateCollection(profile) : undefined;
  const validatedProfile = collection
    ? collection.profiles.find((entry) => entry.id === collection.activeProfileId)?.profile ?? createEmptyBackupProfile()
    : profileSchema.parse(profile);
  if (!appVersion.trim()) {
    throw new BackupError("INVALID_BACKUP", "The application version is missing.");
  }
  if (!isValidTimestamp(createdAt)) {
    throw new BackupError("INVALID_BACKUP", "The backup date is invalid.");
  }

  const salt = new Uint8Array(SALT_LENGTH);
  const iv = new Uint8Array(IV_LENGTH);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const header: BackupMetadata = {
    format: BACKUP_FORMAT,
    backupFormatVersion: BACKUP_FORMAT_VERSION,
    createdAt,
    appVersion,
    schemaVersion: validatedProfile.schemaVersion,
    encryption: {
      algorithm: "AES-GCM",
      keyDerivation: "PBKDF2-SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: encodeBase64(salt),
      iv: encodeBase64(iv),
    },
  };

  const key = await deriveEncryptionKey(password, salt, PBKDF2_ITERATIONS);
  let encrypted: ArrayBuffer;
  try {
    encrypted = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: serializeHeader(header),
        tagLength: AUTH_TAG_LENGTH_BITS,
      },
      key,
      textEncoder.encode(JSON.stringify(collection ?? validatedProfile)),
    );
  } catch {
    throw new BackupError("CRYPTO_UNAVAILABLE", "The encrypted backup could not be created.");
  }

  return JSON.stringify(
    { ...header, ciphertext: encodeBase64(new Uint8Array(encrypted)) },
    null,
    2,
  );
}

export function readBackupMetadata(serializedBackup: string): BackupMetadata {
  const backup = parseEncryptedBackup(serializedBackup);
  return headerFromBackup(backup);
}

export async function decryptBackup(
  serializedBackup: string,
  password: string,
): Promise<DecryptedBackup> {
  ensureCryptoAvailable();
  if (!password) {
    throw new BackupError("PASSWORD_REQUIRED", "Enter the password used to create this backup.");
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new BackupError("INVALID_PASSWORD", "The password is too long.");
  }

  const backup = parseEncryptedBackup(serializedBackup);
  const metadata = headerFromBackup(backup);
  const salt = decodeBase64(metadata.encryption.salt);
  const iv = decodeBase64(metadata.encryption.iv);
  const ciphertext = decodeBase64(backup.ciphertext);
  if (salt.length !== SALT_LENGTH || iv.length !== IV_LENGTH || ciphertext.length <= 16) {
    throw new BackupError("INVALID_BACKUP", "The backup encryption data is incomplete or damaged.");
  }

  const key = await deriveEncryptionKey(password, salt, metadata.encryption.iterations);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: serializeHeader(metadata),
        tagLength: AUTH_TAG_LENGTH_BITS,
      },
      key,
      ciphertext,
    );
  } catch {
    throw new BackupError(
      "DECRYPTION_FAILED",
      "The password may be incorrect, or the backup may be damaged or modified.",
    );
  }

  let rawProfile: unknown;
  try {
    rawProfile = JSON.parse(textDecoder.decode(plaintext));
  } catch {
    throw new BackupError("INVALID_PROFILE", "The decrypted backup does not contain valid profile data.");
  }

  const rawSchemaVersion = isProfileCollection(rawProfile)
    ? getProfileSchemaVersion((rawProfile as ProfileCollection).profiles.find((entry) => entry.id === (rawProfile as ProfileCollection).activeProfileId)?.profile)
    : getProfileSchemaVersion(rawProfile);
  if (rawSchemaVersion !== metadata.schemaVersion) {
    throw new BackupError(
      "PROFILE_VERSION_MISMATCH",
      "The backup metadata does not match the profile schema version.",
    );
  }

  let profile: PersonalProfile;
  let collection: ProfileCollection | undefined;
  try {
    if (isProfileCollection(rawProfile)) {
      collection = validateCollection(rawProfile);
      profile = collection.profiles.find((entry) => entry.id === collection!.activeProfileId)?.profile ?? createEmptyBackupProfile();
    } else profile = migrateProfileData(rawProfile);
  } catch (error) {
    if (error instanceof UnsupportedProfileVersionError) {
      throw new BackupError("UNSUPPORTED_PROFILE_VERSION", error.message);
    }
    throw new BackupError(
      "INVALID_PROFILE",
      "The profile in this backup does not match a supported schema.",
    );
  }

  return {
    profile,
    collection,
    metadata,
    migratedFromVersion:
      rawSchemaVersion === profile.schemaVersion ? null : rawSchemaVersion,
  };
}

function createEmptyBackupProfile() { return profileSchema.parse({ schemaVersion: 1 }); }
function isProfileCollection(value: unknown): value is ProfileCollection {
  return typeof value === "object" && value !== null && "profiles" in value && "activeProfileId" in value;
}
function validateCollection(value: unknown): ProfileCollection {
  const parsed = z.object({
    profiles: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100), profile: z.unknown() }).strict()),
    activeProfileId: z.string().nullable(),
  }).strict().parse(value);
  const profiles: StoredProfile[] = parsed.profiles.map((entry) => ({ ...entry, profile: migrateProfileData(entry.profile) }));
  const activeProfileId = profiles.some((entry) => entry.id === parsed.activeProfileId) ? parsed.activeProfileId : (profiles[0]?.id ?? null);
  return { profiles, activeProfileId };
}

export async function restoreProfileSafely(
  store: ProfileRestoreStore,
  profile: PersonalProfile,
  overwriteConfirmed: boolean,
): Promise<PersonalProfile> {
  const validatedProfile = profileSchema.parse(profile);
  const existingProfile = await store.getProfile();
  if (existingProfile !== null && !overwriteConfirmed) {
    throw new BackupError(
      "OVERWRITE_CONFIRMATION_REQUIRED",
      "A profile already exists. Confirm replacement before restoring this backup.",
    );
  }

  return store.saveProfile(validatedProfile);
}

export function summarizeProfile(profile: PersonalProfile) {
  const countValues = (value: object) =>
    Object.values(value).filter(
      (entry: unknown) => typeof entry === "string" && entry.trim() !== "",
    ).length;

  return {
    personalFields: countValues(profile.personal),
    contactFields: countValues(profile.contact),
    presentAddressFields: countValues(profile.addresses.present),
    permanentAddressFields: countValues(profile.addresses.permanent),
    educationRecords: profile.education.length,
    employmentRecords: profile.employment.length,
    otherQualifications: profile.otherQualifications.length,
  };
}

function parseEncryptedBackup(serializedBackup: string) {
  if (
    serializedBackup.length > MAX_BACKUP_FILE_BYTES ||
    textEncoder.encode(serializedBackup).byteLength > MAX_BACKUP_FILE_BYTES
  ) {
    throw new BackupError("FILE_TOO_LARGE", "Backup files must be 20 MB or smaller.");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(serializedBackup);
  } catch {
    throw new BackupError("INVALID_JSON", "The selected file is not valid JSON.");
  }

  if (
    typeof raw === "object" &&
    raw !== null &&
    "backupFormatVersion" in raw &&
    raw.backupFormatVersion !== BACKUP_FORMAT_VERSION
  ) {
    throw new BackupError(
      "UNSUPPORTED_BACKUP_VERSION",
      "This backup file format is not supported by this version of the app.",
    );
  }

  const parsed = encryptedBackupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BackupError("INVALID_BACKUP", "The selected file is not a complete My Job Autofill backup.");
  }

  const salt = decodeBase64(parsed.data.encryption.salt);
  const iv = decodeBase64(parsed.data.encryption.iv);
  const ciphertext = decodeBase64(parsed.data.ciphertext);
  if (salt.length !== SALT_LENGTH || iv.length !== IV_LENGTH || ciphertext.length <= 16) {
    throw new BackupError("INVALID_BACKUP", "The backup encryption data is incomplete or damaged.");
  }
  return parsed.data;
}

function headerFromBackup(backup: z.infer<typeof encryptedBackupSchema>): BackupMetadata {
  return {
    format: backup.format,
    backupFormatVersion: backup.backupFormatVersion,
    createdAt: backup.createdAt,
    appVersion: backup.appVersion,
    schemaVersion: backup.schemaVersion,
    encryption: backup.encryption,
  };
}

function getProfileSchemaVersion(value: unknown): number {
  if (
    typeof value !== "object" ||
    value === null ||
    !("schemaVersion" in value) ||
    typeof value.schemaVersion !== "number" ||
    !Number.isInteger(value.schemaVersion)
  ) {
    throw new BackupError("INVALID_PROFILE", "The backup profile has no valid schema version.");
  }

  return value.schemaVersion;
}

function serializeHeader(header: BackupMetadata): Uint8Array<ArrayBuffer> {
  return textEncoder.encode(
    JSON.stringify({
      format: header.format,
      backupFormatVersion: header.backupFormatVersion,
      createdAt: header.createdAt,
      appVersion: header.appVersion,
      schemaVersion: header.schemaVersion,
      encryption: {
        algorithm: header.encryption.algorithm,
        keyDerivation: header.encryption.keyDerivation,
        iterations: header.encryption.iterations,
        salt: header.encryption.salt,
        iv: header.encryption.iv,
      },
    }),
  );
}

async function deriveEncryptionKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const passwordBytes = textEncoder.encode(password);
  try {
    const material = await crypto.subtle.importKey(
      "raw",
      passwordBytes,
      "PBKDF2",
      false,
      ["deriveKey"],
    );

    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } catch {
    throw new BackupError("CRYPTO_UNAVAILABLE", "The encryption key could not be derived.");
  } finally {
    passwordBytes.fill(0);
  }
}

function validateExportPassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BackupError("INVALID_PASSWORD", "Use a password with at least 12 characters.");
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new BackupError("INVALID_PASSWORD", "The password is too long.");
  }
}

function ensureCryptoAvailable(): void {
  if (!globalThis.crypto?.subtle) {
    throw new BackupError("CRYPTO_UNAVAILABLE", "Web Crypto is unavailable in this browser context.");
  }
}

function encodeBase64(bytes: Uint8Array<ArrayBufferLike>): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new BackupError("INVALID_BACKUP", "The backup contains invalid encryption data.");
  }

  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    throw new BackupError("INVALID_BACKUP", "The backup contains invalid encryption data.");
  }
}
