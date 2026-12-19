import { PROFILE_SCHEMA_VERSION, profileSchema, type PersonalProfile } from "./schema.ts";

export class UnsupportedProfileVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedProfileVersionError";
  }
}

export function migrateProfileData(value: unknown): PersonalProfile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new UnsupportedProfileVersionError("The profile data is not a supported object.");
  }

  let migrated = structuredClone(value) as Record<string, unknown>;
  const version = migrated.schemaVersion;

  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
    throw new UnsupportedProfileVersionError("The profile has no supported schema version.");
  }
  if (version > PROFILE_SCHEMA_VERSION) {
    throw new UnsupportedProfileVersionError("This profile was created by a newer version of the app.");
  }

  let currentVersion = version;
  while (currentVersion < PROFILE_SCHEMA_VERSION) {
    if (currentVersion === 0) {
      migrated = { ...migrated, schemaVersion: 1 };
      currentVersion = 1;
      continue;
    }

    throw new UnsupportedProfileVersionError(
      `No profile migration is available from schema version ${currentVersion}.`,
    );
  }

  return profileSchema.parse(migrated);
}
