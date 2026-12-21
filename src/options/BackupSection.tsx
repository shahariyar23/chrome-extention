import { useEffect, useRef, useState } from "react";
import { BackupError, createEncryptedBackup, decryptBackup, getBackupFilename, readBackupMetadata, restoreProfileSafely, summarizeProfile, type BackupMetadata, type DecryptedBackup } from "../backup/backup-service";
import { createLocalFileBackupProvider } from "../backup/backup-provider";
import type { PersonalProfile } from "../profile/schema";
import { backupMetadataStore, profileStore } from "../storage/chrome-profile-store";
import { Button } from "../ui/components/Button";
import { TextField } from "../ui/components/FormField";
import { Panel } from "../ui/components/Panel";

interface BackupSectionProps {
  profile: PersonalProfile | null;
  hasUnsavedChanges: boolean;
  onProfileImported: (profile: PersonalProfile) => void;
}

export function BackupSection({
  profile,
  hasUnsavedChanges,
  onProfileImported,
}: BackupSectionProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [backupText, setBackupText] = useState("");
  const [backupFileName, setBackupFileName] = useState("");
  const [backupMetadata, setBackupMetadata] = useState<BackupMetadata | null>(null);
  const [decryptedBackup, setDecryptedBackup] = useState<DecryptedBackup | null>(null);
  const [exportPassword, setExportPassword] = useState("");
  const [exportPasswordConfirmation, setExportPasswordConfirmation] = useState("");
  const [importPassword, setImportPassword] = useState("");
  const [busyAction, setBusyAction] = useState<"export" | "inspect" | "decrypt" | "restore" | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void backupMetadataStore
      .getLastBackupAt()
      .then((timestamp) => {
        if (!cancelled) {
          setLastBackupAt(timestamp);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMessage("Could not read the local backup history.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function exportBackup() {
    if (!profile || hasUnsavedChanges || busyAction !== null) {
      return;
    }
    if (exportPassword.length < 12 || exportPassword.length > 1024) {
      setErrorMessage("Use an export password between 12 and 1,024 characters.");
      return;
    }
    if (exportPassword !== exportPasswordConfirmation) {
      setErrorMessage("The password entries do not match.");
      return;
    }

    setBusyAction("export");
    setErrorMessage("");
    setStatusMessage("");

    try {
      const serialized = await createEncryptedBackup(
        { profiles: await profileStore.getProfiles(), activeProfileId: await profileStore.getActiveProfileId() },
        exportPassword,
        chrome.runtime.getManifest().version,
      );
      const metadata = readBackupMetadata(serialized);
      await createLocalFileBackupProvider().saveEncryptedBackup(
        getBackupFilename(metadata.createdAt),
        serialized,
      );

      try {
        await backupMetadataStore.setLastBackupAt(metadata.createdAt);
        setLastBackupAt(metadata.createdAt);
        setStatusMessage("Encrypted backup prepared. Check your downloads.");
      } catch {
        setErrorMessage("The backup file was prepared, but its date could not be saved locally.");
      }
      setExportPassword("");
      setExportPasswordConfirmation("");
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Could not create the encrypted backup."));
    } finally {
      setBusyAction(null);
    }
  }

  async function selectBackupFile(file: File | undefined) {
    setBackupText("");
    setBackupFileName("");
    setBackupMetadata(null);
    setDecryptedBackup(null);
    setImportPassword("");
    setErrorMessage("");
    setStatusMessage("");

    if (!file) {
      return;
    }

    setBusyAction("inspect");
    try {
      const serialized = await createLocalFileBackupProvider(file).loadEncryptedBackup();
      const metadata = readBackupMetadata(serialized);
      setBackupText(serialized);
      setBackupFileName(file.name);
      setBackupMetadata(metadata);
      setStatusMessage("Backup file validated. Enter its password to preview the profile.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Could not read this backup file."));
    } finally {
      setBusyAction(null);
    }
  }

  async function previewBackup() {
    if (!backupText || busyAction !== null) {
      return;
    }

    setBusyAction("decrypt");
    setErrorMessage("");
    setStatusMessage("");
    setDecryptedBackup(null);

    try {
      const result = await decryptBackup(backupText, importPassword);
      setDecryptedBackup(result);
      setImportPassword("");
      setStatusMessage(
        result.migratedFromVersion === null
          ? "Backup decrypted and validated."
          : `Backup validated and will be upgraded from profile schema ${result.migratedFromVersion}.`,
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Could not decrypt and validate this backup."));
    } finally {
      setBusyAction(null);
    }
  }

  async function restoreBackup() {
    if (!decryptedBackup || busyAction !== null) {
      return;
    }

    setBusyAction("restore");
    setErrorMessage("");
    setStatusMessage("");

    try {
      const existingProfile = await profileStore.getProfile();
      const overwriteConfirmed =
        existingProfile === null ||
        window.confirm(
          "A profile already exists. Replace all saved profile data with the selected backup?",
        );
      if (!overwriteConfirmed) {
        return;
      }

      const restoredProfile = decryptedBackup.collection
        ? (await profileStore.saveCollection(decryptedBackup.collection), await profileStore.getProfile())
        : await restoreProfileSafely(profileStore, decryptedBackup.profile, existingProfile !== null);
      if (!restoredProfile) throw new Error("The backup did not contain an active profile.");
      onProfileImported(restoredProfile);
      setDecryptedBackup(null);
      setBackupText("");
      setBackupMetadata(null);
      setBackupFileName("");
      setStatusMessage("Profile restored from the encrypted backup.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Could not restore this profile."));
    } finally {
      setBusyAction(null);
    }
  }

  const preview = decryptedBackup ? summarizeProfile(decryptedBackup.profile) : null;
  const lastBackupLabel = lastBackupAt
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(lastBackupAt),
      )
    : "No backup created yet";

  return (
    <div className="space-y-5">
      <Panel>
        <div className="mb-5">
          <h2 className="text-base font-semibold text-slate-900">Backup status</h2>
          <p className="mt-1 text-sm text-slate-500">
            Last backup: <span className="font-medium text-slate-700">{lastBackupLabel}</span>
          </p>
        </div>
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm leading-5 text-slate-600">
          Backups are encrypted before they leave this page. Keep the password safe: it is never
          stored and cannot be recovered.
        </p>
      </Panel>

      <Panel>
        <div className="mb-5">
          <h2 className="text-base font-semibold text-slate-900">Export encrypted backup</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500">
            Your complete saved profile will be encrypted into a JSON file on this device.
          </p>
        </div>
        {!profile ? (
          <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Save a profile before creating a backup.
          </p>
        ) : hasUnsavedChanges ? (
          <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Save or discard your pending profile edits before exporting.
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            autoComplete="new-password"
            label="Backup password"
            maxLength={1024}
            minLength={12}
            onChange={setExportPassword}
            type="password"
            value={exportPassword}
          />
          <TextField
            autoComplete="new-password"
            label="Confirm backup password"
            maxLength={1024}
            minLength={12}
            onChange={setExportPasswordConfirmation}
            type="password"
            value={exportPasswordConfirmation}
          />
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          Use at least 12 characters. The same password is required to restore this file.
        </p>
        <Button
          className="mt-5"
          disabled={!profile || hasUnsavedChanges || busyAction !== null}
          onClick={() => void exportBackup()}
          type="button"
          variant="primary"
        >
          {busyAction === "export" ? "Encrypting…" : "Export encrypted backup"}
        </Button>
      </Panel>

      <Panel>
        <div className="mb-5">
          <h2 className="text-base font-semibold text-slate-900">Import and restore</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500">
            Select a backup file, decrypt it, and review its profile summary before restoring.
          </p>
        </div>

        <label className="block text-sm font-medium text-slate-700" htmlFor="backup-file">
          Backup JSON file
        </label>
        <input
          accept=".json,application/json"
          className="mt-2 block w-full rounded-xl border border-slate-200 bg-white p-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-teal-800 hover:file:bg-teal-100"
          disabled={busyAction !== null}
          id="backup-file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void selectBackupFile(file);
          }}
          ref={fileInput}
          type="file"
        />
        {backupFileName && (
          <p className="mt-2 truncate text-xs text-slate-500" title={backupFileName}>
            Selected file: {backupFileName}
          </p>
        )}

        {backupMetadata && (
          <dl className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-3">
            <MetadataItem label="Created" value={formatDate(backupMetadata.createdAt)} />
            <MetadataItem label="App version" value={backupMetadata.appVersion} />
            <MetadataItem label="Profile schema" value={String(backupMetadata.schemaVersion)} />
          </dl>
        )}

        {backupText && !decryptedBackup && (
          <div className="mt-5 space-y-4">
            <TextField
              autoComplete="current-password"
              label="Backup password"
              maxLength={1024}
              onChange={setImportPassword}
              type="password"
              value={importPassword}
            />
            <Button
              disabled={busyAction !== null}
              onClick={() => void previewBackup()}
              type="button"
            >
              {busyAction === "decrypt" ? "Decrypting…" : "Decrypt and preview"}
            </Button>
          </div>
        )}

        {decryptedBackup && preview && (
          <div className="mt-5 rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
            <h3 className="text-sm font-semibold text-teal-950">Profile preview</h3>
            <p className="mt-1 text-xs leading-5 text-teal-900">
              Personal values are not displayed here. Review the section counts before restoring.
            </p>
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <PreviewItem label="Personal fields" value={preview.personalFields} />
              <PreviewItem label="Contact fields" value={preview.contactFields} />
              <PreviewItem label="Present address fields" value={preview.presentAddressFields} />
              <PreviewItem label="Permanent address fields" value={preview.permanentAddressFields} />
              <PreviewItem label="Education records" value={preview.educationRecords} />
              <PreviewItem label="Employment records" value={preview.employmentRecords} />
              <PreviewItem label="Other qualifications" value={preview.otherQualifications} />
            </dl>
            <Button
              className="mt-5"
              disabled={busyAction !== null}
              onClick={() => void restoreBackup()}
              type="button"
              variant="primary"
            >
              {busyAction === "restore"
                ? "Restoring…"
                : profile
                  ? "Replace existing profile"
                  : "Restore profile"}
            </Button>
          </div>
        )}
      </Panel>

      {errorMessage && (
        <p aria-live="polite" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {errorMessage}
        </p>
      )}
      {statusMessage && (
        <p aria-live="polite" className="text-sm text-teal-800" role="status">
          {statusMessage}
        </p>
      )}
    </div>
  );
}

function MetadataItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 truncate font-medium text-slate-800">{value}</dd>
    </div>
  );
}

function PreviewItem({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-white px-3 py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-slate-800">{value}</dd>
    </div>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof BackupError) {
    return error.message;
  }
  return fallback;
}
