import { BackupError, MAX_BACKUP_FILE_BYTES, readBackupMetadata } from "./backup-service.ts";

export interface BackupProvider {
  saveEncryptedBackup(filename: string, serializedBackup: string): Promise<void>;
  loadEncryptedBackup(): Promise<string>;
}

export function createLocalFileBackupProvider(selectedFile?: File): BackupProvider {
  return {
    async saveEncryptedBackup(filename, serializedBackup) {
      readBackupMetadata(serializedBackup);

      const objectUrl = URL.createObjectURL(
        new Blob([serializedBackup], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.style.display = "none";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    },
    async loadEncryptedBackup() {
      if (!selectedFile) {
        throw new BackupError("FILE_NOT_SELECTED", "Choose a backup file to import.");
      }
      if (selectedFile.size > MAX_BACKUP_FILE_BYTES) {
        throw new BackupError("FILE_TOO_LARGE", "Backup files must be 20 MB or smaller.");
      }

      const serializedBackup = await selectedFile.text();
      readBackupMetadata(serializedBackup);
      return serializedBackup;
    },
  };
}
