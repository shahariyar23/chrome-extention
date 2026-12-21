import { z } from "zod";
import { createEmptyProfile, profileSchema, type PersonalProfile } from "../profile/schema.ts";
import { migrateProfileData } from "../profile/migrations.ts";

/** Legacy key retained so pre-multi-profile installations migrate without data loss. */
export const PROFILE_STORAGE_KEY = "personalProfile";
export const PROFILES_STORAGE_KEY = "profiles";
export const ACTIVE_PROFILE_ID_STORAGE_KEY = "activeProfileId";

export interface ProfileStorageArea {
  get(key: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string | string[]): Promise<void>;
}
export interface StoredProfile { id: string; name: string; profile: PersonalProfile; }
export interface ProfileCollection { profiles: StoredProfile[]; activeProfileId: string | null; }

const storedProfileSchema = z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(100), profile: profileSchema }).strict();
const profilesSchema = z.array(storedProfileSchema);
const profileName = (profile: PersonalProfile, fallback: string) => profile.personal.fullNameEnglish.trim() || fallback;
const newId = () => crypto.randomUUID();

export function createProfileStore(area: ProfileStorageArea) {
  let writeQueue: Promise<void> = Promise.resolve();
  function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(operation);
    writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }
  async function readCollection(): Promise<ProfileCollection> {
    // Individual reads also support the lightweight storage adapters used by older integrations.
    const stored = Object.assign(
      {},
      await area.get(PROFILES_STORAGE_KEY),
      await area.get(ACTIVE_PROFILE_ID_STORAGE_KEY),
      await area.get(PROFILE_STORAGE_KEY),
    );
    if (Object.hasOwn(stored, PROFILES_STORAGE_KEY)) {
      const raw = stored[PROFILES_STORAGE_KEY];
      const profiles = profilesSchema.parse(raw).map((entry) => ({ ...entry, profile: migrateProfileData(entry.profile) }));
      const requested = typeof stored[ACTIVE_PROFILE_ID_STORAGE_KEY] === "string" ? stored[ACTIVE_PROFILE_ID_STORAGE_KEY] : null;
      const activeProfileId = profiles.some((entry) => entry.id === requested) ? requested : (profiles[0]?.id ?? null);
      if (JSON.stringify(raw) !== JSON.stringify(profiles) || requested !== activeProfileId) {
        await area.set({ [PROFILES_STORAGE_KEY]: profiles, [ACTIVE_PROFILE_ID_STORAGE_KEY]: activeProfileId });
      }
      return { profiles, activeProfileId };
    }
    if (Object.hasOwn(stored, PROFILE_STORAGE_KEY)) {
      const profile = migrateProfileData(stored[PROFILE_STORAGE_KEY]);
      const first: StoredProfile = { id: newId(), name: profileName(profile, "Profile 1"), profile };
      await area.set({ [PROFILE_STORAGE_KEY]: profile, [PROFILES_STORAGE_KEY]: [first], [ACTIVE_PROFILE_ID_STORAGE_KEY]: first.id });
      return { profiles: [first], activeProfileId: first.id };
    }
    return { profiles: [], activeProfileId: null };
  }
  async function getProfiles() { return (await readCollection()).profiles; }
  async function getActiveProfileId() { return (await readCollection()).activeProfileId; }
  async function getProfile() { const c = await readCollection(); return c.profiles.find((p) => p.id === c.activeProfileId)?.profile ?? null; }
  async function getActiveStoredProfile() { const c = await readCollection(); return c.profiles.find((p) => p.id === c.activeProfileId) ?? null; }
  async function writeCollection(collection: ProfileCollection) {
    const profiles = profilesSchema.parse(collection.profiles);
    const activeProfileId = profiles.some((p) => p.id === collection.activeProfileId) ? collection.activeProfileId : (profiles[0]?.id ?? null);
    const activeProfile = profiles.find((entry) => entry.id === activeProfileId)?.profile;
    await area.set({ [PROFILES_STORAGE_KEY]: profiles, [ACTIVE_PROFILE_ID_STORAGE_KEY]: activeProfileId, ...(activeProfile ? { [PROFILE_STORAGE_KEY]: activeProfile } : {}) });
    return { profiles, activeProfileId };
  }
  function saveCollection(collection: ProfileCollection) { return enqueueWrite(() => writeCollection(collection)); }
  function setActiveProfile(id: string) { return enqueueWrite(async () => { const c = await readCollection(); const profile = c.profiles.find((p) => p.id === id); if (!profile) throw new Error("The selected profile no longer exists."); await area.set({ [ACTIVE_PROFILE_ID_STORAGE_KEY]: id, [PROFILE_STORAGE_KEY]: profile.profile }); return profile; }); }
  function createProfile(name: string, source?: PersonalProfile) { return enqueueWrite(async () => { const c = await readCollection(); const profile = profileSchema.parse(source ?? createEmptyProfile()); const entry = storedProfileSchema.parse({ id: newId(), name: name.trim() || `Profile ${c.profiles.length + 1}`, profile }); await writeCollection({ profiles: [...c.profiles, entry], activeProfileId: entry.id }); return entry; }); }
  function renameProfile(id: string, name: string) { return enqueueWrite(async () => { const c = await readCollection(); if (!c.profiles.some((p) => p.id === id)) throw new Error("The selected profile no longer exists."); return writeCollection({ profiles: c.profiles.map((p) => p.id === id ? { ...p, name: name.trim() } : p), activeProfileId: c.activeProfileId }); }); }
  function deleteStoredProfile(id: string) { return enqueueWrite(async () => { const c = await readCollection(); const profiles = c.profiles.filter((p) => p.id !== id); if (profiles.length === c.profiles.length) throw new Error("The selected profile no longer exists."); await writeCollection({ profiles, activeProfileId: c.activeProfileId === id ? (profiles[0]?.id ?? null) : c.activeProfileId }); }); }
  function saveProfile(value: unknown) { const profile = profileSchema.parse(value); return enqueueWrite(async () => { const c = await readCollection(); const active = c.profiles.find((p) => p.id === c.activeProfileId); if (!active) { const entry = storedProfileSchema.parse({ id: newId(), name: profileName(profile, "Profile 1"), profile }); await writeCollection({ profiles: [entry], activeProfileId: entry.id }); } else await writeCollection({ profiles: c.profiles.map((p) => p.id === active.id ? { ...p, profile } : p), activeProfileId: active.id }); return profile; }); }
  function updateProfile(update: (current: PersonalProfile) => PersonalProfile) { return enqueueWrite(async () => { const c = await readCollection(); const active = c.profiles.find((p) => p.id === c.activeProfileId); const profile = profileSchema.parse(update(structuredClone(active?.profile ?? createEmptyProfile()))); if (!active) { const entry = { id: newId(), name: profileName(profile, "Profile 1"), profile }; await writeCollection({ profiles: [entry], activeProfileId: entry.id }); } else await writeCollection({ profiles: c.profiles.map((p) => p.id === active.id ? { ...p, profile } : p), activeProfileId: active.id }); return profile; }); }
  function updateExistingProfile(update: (current: PersonalProfile) => PersonalProfile) { return enqueueWrite(async () => { const c = await readCollection(); const active = c.profiles.find((p) => p.id === c.activeProfileId); if (!active) throw new Error("Create a profile before saving learned information."); const profile = profileSchema.parse(update(structuredClone(active.profile))); await writeCollection({ profiles: c.profiles.map((p) => p.id === active.id ? { ...p, profile } : p), activeProfileId: active.id }); return profile; }); }
  function deleteProfile() { return enqueueWrite(async () => { const c = await readCollection(); const profiles = c.profiles.filter((p) => p.id !== c.activeProfileId); await writeCollection({ profiles, activeProfileId: profiles[0]?.id ?? null }); if (profiles.length === 0) await area.remove(PROFILE_STORAGE_KEY); }); }
  function deleteAllProfiles() { return enqueueWrite(async () => { await area.remove([PROFILES_STORAGE_KEY, ACTIVE_PROFILE_ID_STORAGE_KEY, PROFILE_STORAGE_KEY]); }); }
  return { getProfile, getProfiles, getActiveProfileId, getActiveStoredProfile, saveProfile, updateProfile, updateExistingProfile, deleteProfile, deleteAllProfiles, createProfile, renameProfile, deleteStoredProfile, setActiveProfile, saveCollection };
}
