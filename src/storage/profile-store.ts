import {
  createEmptyProfile,
  profileSchema,
  type PersonalProfile,
} from "../profile/schema.ts";
import { migrateProfileData } from "../profile/migrations.ts";

export const PROFILE_STORAGE_KEY = "personalProfile";

export interface ProfileStorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

export function createProfileStore(area: ProfileStorageArea) {
  let writeQueue: Promise<void> = Promise.resolve();

  function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(operation);
    writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function getProfile(): Promise<PersonalProfile | null> {
    const stored = await area.get(PROFILE_STORAGE_KEY);
    if (!Object.hasOwn(stored, PROFILE_STORAGE_KEY)) {
      return null;
    }

    const rawProfile = stored[PROFILE_STORAGE_KEY];
    const profile = migrateProfileData(rawProfile);

    if (
      typeof rawProfile === "object" &&
      rawProfile !== null &&
      "schemaVersion" in rawProfile &&
      rawProfile.schemaVersion !== profile.schemaVersion
    ) {
      await area.set({ [PROFILE_STORAGE_KEY]: profile });
    }

    return profile;
  }

  function saveProfile(value: unknown): Promise<PersonalProfile> {
    const profile = profileSchema.parse(value);
    return enqueueWrite(async () => {
      await area.set({ [PROFILE_STORAGE_KEY]: profile });
      return profile;
    });
  }

  function updateProfile(
    update: (current: PersonalProfile) => PersonalProfile,
  ): Promise<PersonalProfile> {
    return enqueueWrite(async () => {
      const current = (await getProfile()) ?? createEmptyProfile();
      const updated = profileSchema.parse(update(structuredClone(current)));
      await area.set({ [PROFILE_STORAGE_KEY]: updated });
      return updated;
    });
  }

  function deleteProfile(): Promise<void> {
    return enqueueWrite(() => area.remove(PROFILE_STORAGE_KEY));
  }

  return { getProfile, saveProfile, updateProfile, deleteProfile };
}
