import { z } from "zod";
import type { ProfileStorageArea } from "./profile-store.ts";

export const BACKUP_METADATA_STORAGE_KEY = "backupMetadata";

const backupMetadataSchema = z
  .object({
    lastBackupAt: z
      .string()
      .refine((value) => {
        const date = new Date(value);
        return !Number.isNaN(date.getTime()) && date.toISOString() === value;
      })
      .nullable(),
  })
  .strict();

export function createBackupMetadataStore(area: ProfileStorageArea) {
  return {
    async getLastBackupAt(): Promise<string | null> {
      const stored = await area.get(BACKUP_METADATA_STORAGE_KEY);
      if (!Object.hasOwn(stored, BACKUP_METADATA_STORAGE_KEY)) {
        return null;
      }

      const metadata = backupMetadataSchema.parse(stored[BACKUP_METADATA_STORAGE_KEY]);
      return metadata.lastBackupAt;
    },
    async setLastBackupAt(timestamp: string): Promise<void> {
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime()) || date.toISOString() !== timestamp) {
        throw new Error("Backup timestamp is invalid.");
      }
      await area.set({
        [BACKUP_METADATA_STORAGE_KEY]: backupMetadataSchema.parse({ lastBackupAt: timestamp }),
      });
    },
  };
}
