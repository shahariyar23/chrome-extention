import { createProfileStore, type ProfileStorageArea } from "./profile-store.ts";
import { createBackupMetadataStore } from "./backup-metadata-store.ts";
import { createMatchingPreferencesStore } from "./matching-preferences-store.ts";
import { createWebsiteMappingStore } from "./website-mapping-store.ts";

export const localProfileStorageArea: ProfileStorageArea = {
  get: (key) => chrome.storage.local.get(key),
  set: (items) => chrome.storage.local.set(items),
  remove: (key) => chrome.storage.local.remove(key),
};

export const profileStore = createProfileStore(localProfileStorageArea);
export const backupMetadataStore = createBackupMetadataStore(localProfileStorageArea);
export const matchingPreferencesStore = createMatchingPreferencesStore(localProfileStorageArea);
export const websiteMappingStore = createWebsiteMappingStore(localProfileStorageArea);
