import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ZodError } from "zod";
import { createEmptyProfile, type PersonalProfile, type ProfileValidationIssue } from "../profile/schema";
import { profileStore } from "../storage/chrome-profile-store";
import type { StoredProfile } from "../storage/profile-store";
import { matchingPreferencesStore } from "../storage/chrome-profile-store";
import {
  DEFAULT_MATCHING_PREFERENCES,
  type MatchingPreferences,
} from "../matching/types";
import { Button } from "../ui/components/Button";
import { Brand } from "../ui/components/Brand";
import { Panel } from "../ui/components/Panel";
import { BackupSection } from "./BackupSection";
import {
  AddressSection,
  EducationSection,
  ExperienceSection,
  PersonalSection,
  QualificationsSection,
} from "./ProfileSections";
import "../ui/styles.css";

const sections = [
  { id: "dashboard", label: "Dashboard", icon: "⌂" },
  { id: "personal-profile", label: "Personal Profile", icon: "◉" },
  { id: "education", label: "Education", icon: "▤" },
  { id: "address", label: "Address", icon: "⌖" },
  { id: "experience", label: "Experience", icon: "▣" },
  { id: "qualifications", label: "Other Qualifications", icon: "✧" },
  { id: "backup", label: "Backup", icon: "↗" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

const descriptions: Record<string, string> = {
  dashboard: "Your local profile and application tools, all in one place.",
  "personal-profile": "Manage the personal and contact details you choose to reuse.",
  education: "Keep education records ready for application forms.",
  address: "Manage present and permanent addresses independently.",
  experience: "Add and maintain your employment experience records.",
  qualifications: "Keep reusable qualifications that are separate from education history.",
  backup: "Create or restore a password-protected backup stored as a local file.",
  settings: "Choose how My Job Autofill behaves on your device.",
};

const profileSections = new Set([
  "personal-profile",
  "education",
  "address",
  "experience",
  "qualifications",
]);

function Options() {
  const [activeSection, setActiveSection] = useState(getInitialSection);
  const [savedProfile, setSavedProfile] = useState<PersonalProfile | null>(null);
  const [emptyProfile] = useState(createEmptyProfile);
  const [draft, setDraft] = useState(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [validationIssues, setValidationIssues] = useState<ProfileValidationIssue[]>([]);
  const [profiles, setProfiles] = useState<StoredProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
        const [profile, profileList, activeId] = await Promise.all([profileStore.getProfile(), profileStore.getProfiles(), profileStore.getActiveProfileId()]);
        if (!cancelled) {
          setSavedProfile(profile);
          setDraft(profile ?? emptyProfile);
          setProfiles(profileList);
          setActiveProfileId(activeId);
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof ZodError
              ? "The saved profile could not be validated. It has not been overwritten."
              : "Could not read the local profile. Check extension storage and try again.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [emptyProfile]);

  useEffect(() => {
    function handleHashChange() {
      setActiveSection(getInitialSection());
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  const active = sections.find((section) => section.id === activeSection) ?? sections[0]!;
  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(savedProfile ?? emptyProfile);

  function selectSection(sectionId: string) {
    setActiveSection(sectionId);
    window.history.replaceState(null, "", `#${sectionId}`);
  }

  function changeProfile(update: (current: PersonalProfile) => PersonalProfile) {
    setDraft((current) => update(current));
    setSaveMessage("");
    setSaveError("");
    setValidationIssues([]);
  }

  function discardChanges() {
    setDraft(savedProfile ?? emptyProfile);
    setValidationIssues([]);
    setSaveError("");
    setSaveMessage("Unsaved changes discarded.");
  }

  async function selectProfile(id: string) {
    if (id === activeProfileId) return;
    if (hasUnsavedChanges && !window.confirm("Discard unsaved changes and switch profiles?")) return;
    try {
      const selected = await profileStore.setActiveProfile(id);
      setActiveProfileId(selected.id); setSavedProfile(selected.profile); setDraft(selected.profile);
      setValidationIssues([]); setSaveError(""); setSaveMessage(`Editing ${selected.name}.`);
    } catch { setSaveError("Could not switch profiles."); }
  }
  async function addProfile(duplicate = false) {
    const name = window.prompt(duplicate ? "Name for the duplicated profile:" : "Name for the new profile:", duplicate ? `${profiles.find((p) => p.id === activeProfileId)?.name ?? "Profile"} copy` : `Profile ${profiles.length + 1}`);
    if (name === null) return;
    try {
      const entry = await profileStore.createProfile(name, duplicate ? draft : undefined);
      setProfiles(await profileStore.getProfiles()); setActiveProfileId(entry.id); setSavedProfile(entry.profile); setDraft(entry.profile);
      setSaveMessage(`${duplicate ? "Duplicated" : "Created"} ${entry.name}.`);
    } catch { setSaveError("Could not create the profile. Names cannot be empty."); }
  }
  async function renameActiveProfile() {
    const current = profiles.find((p) => p.id === activeProfileId); if (!current) return;
    const name = window.prompt("Profile name:", current.name); if (name === null) return;
    try { await profileStore.renameProfile(current.id, name); setProfiles(await profileStore.getProfiles()); setSaveMessage("Profile renamed."); } catch { setSaveError("Could not rename the profile. Names cannot be empty."); }
  }
  async function deleteActiveProfile() {
    const current = profiles.find((p) => p.id === activeProfileId); if (!current || !window.confirm(`Delete profile “${current.name}”? This cannot be undone.`)) return;
    try { await profileStore.deleteStoredProfile(current.id); const [next, list, id] = await Promise.all([profileStore.getProfile(), profileStore.getProfiles(), profileStore.getActiveProfileId()]); setProfiles(list); setActiveProfileId(id); setSavedProfile(next); setDraft(next ?? emptyProfile); setSaveMessage("Profile deleted."); } catch { setSaveError("Could not delete the profile."); }
  }

  async function saveChanges() {
    setSaving(true);
    setSaveError("");
    setSaveMessage("");
    setValidationIssues([]);

    try {
      const profile = await profileStore.saveProfile(draft);
      setSavedProfile(profile);
      setDraft(profile);
      setSaveMessage("Profile saved on this device.");
    } catch (error) {
      if (error instanceof ZodError) {
        setValidationIssues(error.issues);
        setSaveError("Review the highlighted fields before saving.");
      } else {
        setSaveError("Could not save the profile to local storage. Your current edits are still here.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteSavedProfile() {
    if (!savedProfile || saving) {
      return;
    }

    if (
      !window.confirm(
        "Delete all saved profile data from this browser? This also discards any unsaved edits.",
      )
    ) {
      return;
    }

    setSaving(true);
    setSaveError("");
    setSaveMessage("");

    try {
      await profileStore.deleteAllProfiles();
      setProfiles([]);
      setActiveProfileId(null);
      setSavedProfile(null);
      setDraft(emptyProfile);
      setValidationIssues([]);
      setSaveMessage("Local profile data deleted.");
    } catch {
      setSaveError("Could not delete the local profile. Your saved data has not been changed.");
    } finally {
      setSaving(false);
    }
  }

  function renderActiveSection() {
    if (activeSection === "dashboard") {
      return (
        <Dashboard
          hasProfile={savedProfile !== null}
          profile={draft}
          onNavigate={selectSection}
        />
      );
    }

    if (activeSection === "personal-profile") {
      return (
        <PersonalSection
          issues={validationIssues}
          onChange={changeProfile}
          profile={draft}
        />
      );
    }

    if (activeSection === "education") {
      return (
        <EducationSection
          issues={validationIssues}
          onChange={changeProfile}
          profile={draft}
        />
      );
    }

    if (activeSection === "address") {
      return (
        <AddressSection
          issues={validationIssues}
          onChange={changeProfile}
          profile={draft}
        />
      );
    }

    if (activeSection === "experience") {
      return (
        <ExperienceSection
          issues={validationIssues}
          onChange={changeProfile}
          profile={draft}
        />
      );
    }

    if (activeSection === "qualifications") {
      return (
        <QualificationsSection
          issues={validationIssues}
          onChange={changeProfile}
          profile={draft}
        />
      );
    }

    if (activeSection === "settings") {
      return (
        <div className="max-w-3xl space-y-5">
          <MatchingSettingsSection />
          <SettingsSection hasProfile={savedProfile !== null} onDelete={deleteSavedProfile} />
        </div>
      );
    }

    if (activeSection === "backup") {
      return (
        <BackupSection
          hasUnsavedChanges={hasUnsavedChanges}
          onProfileImported={(profile) => {
            setSavedProfile(profile);
            setDraft(profile);
            setSaveError("");
            setValidationIssues([]);
          }}
          profile={savedProfile}
        />
      );
    }

    return (
      <Panel className="max-w-3xl p-7 md:p-9">
        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-teal-50 text-xl text-teal-700">
          {active.icon}
        </div>
        <h2 className="text-base font-semibold text-slate-900">{active.label}</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">{descriptions[active.id]}</p>
      </Panel>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f8f8] md:flex">
      <aside className="border-b border-slate-200 bg-white p-5 md:fixed md:inset-y-0 md:w-72 md:border-b-0 md:border-r md:p-7">
        <Brand />
        <nav aria-label="Profile sections" className="mt-8 grid grid-cols-2 gap-1 md:grid-cols-1">
          {sections.map((section) => (
            <button
              aria-current={activeSection === section.id ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                activeSection === section.id
                  ? "bg-teal-50 text-teal-800"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
              key={section.id}
              onClick={() => selectSection(section.id)}
              type="button"
            >
              <span aria-hidden="true" className="w-5 text-center text-base">
                {section.icon}
              </span>
              {section.label}
            </button>
          ))}
        </nav>
        <p className="mt-8 hidden text-xs leading-5 text-slate-400 md:block">
          Your profile is stored locally in this browser.
        </p>
      </aside>

      <main className="mx-auto w-full max-w-5xl px-5 py-8 md:ml-72 md:px-10 md:py-12">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-sm font-medium text-teal-700">My workspace</p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{active.label}</h1>
            <p className="mt-2 text-sm text-slate-500">{descriptions[active.id]}</p>
          </div>
          {!loadError && !loading && (hasUnsavedChanges || profileSections.has(activeSection)) && (
            <div className="flex items-center gap-2">
              {hasUnsavedChanges && (
                <Button disabled={saving} onClick={discardChanges} type="button" variant="quiet">
                  Discard
                </Button>
              )}
              {hasUnsavedChanges ? (
                <Button
                  disabled={saving}
                  onClick={() => void saveChanges()}
                  type="button"
                  variant="primary"
                >
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              ) : (
                <span className="text-sm text-slate-500" role="status">
                  {savedProfile ? "All changes saved" : "No profile saved"}
                </span>
              )}
            </div>
          )}
        </div>

        {!loading && !loadError && (
          <Panel className="mb-5 max-w-3xl">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-48 flex-1 text-sm font-medium text-slate-700">Active profile
                <select className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2" onChange={(event) => void selectProfile(event.target.value)} value={activeProfileId ?? ""}>
                  {profiles.length === 0 ? <option value="">No profile</option> : profiles.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </label>
              <Button onClick={() => void addProfile()} type="button" variant="secondary">Add profile</Button>
              {savedProfile && <><Button onClick={() => void addProfile(true)} type="button" variant="quiet">Duplicate</Button><Button onClick={() => void renameActiveProfile()} type="button" variant="quiet">Rename</Button><Button className="text-red-700" onClick={() => void deleteActiveProfile()} type="button" variant="quiet">Delete</Button></>}
            </div>
          </Panel>
        )}

        {loading ? (
          <Panel className="max-w-3xl">
            <p className="text-sm text-slate-600">Loading local profile…</p>
          </Panel>
        ) : loadError ? (
          <Panel className="max-w-3xl border-red-200">
            <p className="text-sm font-semibold text-red-800">Profile could not be loaded</p>
            <p className="mt-2 text-sm leading-5 text-red-700">{loadError}</p>
          </Panel>
        ) : (
          <div className="space-y-4">
            {saveError && (
              <div
                aria-live="polite"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                role="alert"
              >
                <p className="font-medium">{saveError}</p>
                {validationIssues.length > 0 && (
                  <ul className="mt-2 list-inside list-disc space-y-1">
                    {validationIssues.map((issue, index) => (
                      <li key={`${issue.path.join(".")}-${index}`}>
                        {formatIssuePath(issue.path)}: {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {saveMessage && (
              <p aria-live="polite" className="text-sm text-teal-800" role="status">
                {saveMessage}
              </p>
            )}
            <fieldset disabled={saving} className="min-w-0 border-0 p-0">
              {renderActiveSection()}
            </fieldset>
          </div>
        )}
      </main>
    </div>
  );
}

function MatchingSettingsSection() {
  const [preferences, setPreferences] = useState<MatchingPreferences>(DEFAULT_MATCHING_PREFERENCES);
  const [draft, setDraft] = useState<MatchingPreferences>(DEFAULT_MATCHING_PREFERENCES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void matchingPreferencesStore
      .get()
      .then((saved) => {
        if (!cancelled) {
          setPreferences(saved);
          setDraft(saved);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Could not load matching preferences from local storage.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function savePreferences() {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await matchingPreferencesStore.save(draft);
      setPreferences(saved);
      setDraft(saved);
      setMessage("Matching thresholds saved on this device.");
    } catch {
      setError(
        "Could not save these thresholds. Review their ranges and keep the review threshold lower than the high-confidence threshold.",
      );
    } finally {
      setSaving(false);
    }
  }

  const hasChanges = JSON.stringify(draft) !== JSON.stringify(preferences);

  return (
    <Panel>
      <div className="mb-5">
        <h2 className="text-base font-semibold text-slate-900">Matching confidence</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Confidence is a deterministic suggestion, not proof that a field is correct. Contextual
          matches always require your approval.
        </p>
      </div>
      {loading ? (
        <p className="text-sm text-slate-600">Loading local preferences…</p>
      ) : (
        <div className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            High-confidence threshold
            <span className="mt-1 block text-xs font-normal text-slate-500">
              Scores at or above this level are eligible for filling after you review the preview.
            </span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              max={0.99}
              min={0.75}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  highConfidenceThreshold: Number(event.currentTarget.value),
                }))
              }
              step={0.01}
              type="number"
              value={draft.highConfidenceThreshold}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Review threshold
            <span className="mt-1 block text-xs font-normal text-slate-500">
              Lower-scoring matches below this level are left unknown and never offered to fill.
            </span>
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              max={0.9}
              min={0.5}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  reviewConfidenceThreshold: Number(event.currentTarget.value),
                }))
              }
              step={0.01}
              type="number"
              value={draft.reviewConfidenceThreshold}
            />
          </label>
          {draft.reviewConfidenceThreshold >= draft.highConfidenceThreshold && (
            <p className="text-sm text-amber-800" role="alert">
              The review threshold must be lower than the high-confidence threshold.
            </p>
          )}
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          {message && <p className="text-sm text-teal-800" role="status">{message}</p>}
          <Button
            disabled={
              saving ||
              !hasChanges ||
              draft.reviewConfidenceThreshold >= draft.highConfidenceThreshold
            }
            onClick={() => void savePreferences()}
            type="button"
            variant="primary"
          >
            {saving ? "Saving…" : "Save matching thresholds"}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function Dashboard({
  hasProfile,
  profile,
  onNavigate,
}: {
  hasProfile: boolean;
  profile: PersonalProfile;
  onNavigate: (section: string) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Panel className="sm:col-span-2">
        <p className="text-sm font-semibold text-slate-900">
          {hasProfile ? "Profile saved on this device" : "No profile saved yet"}
        </p>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          {hasProfile
            ? "Your reusable profile stays in this browser's extension storage."
            : "Add only the details you choose. Nothing is filled in or assumed for you."}
        </p>
        <Button
          className="mt-4"
          onClick={() => onNavigate("personal-profile")}
          type="button"
          variant="primary"
        >
          Open Personal Profile
        </Button>
      </Panel>
      <SummaryCard
        count={profile.education.length}
        label="Education records"
        onClick={() => onNavigate("education")}
      />
      <SummaryCard
        count={profile.employment.length}
        label="Employment records"
        onClick={() => onNavigate("experience")}
      />
      <SummaryCard
        count={profile.otherQualifications.length}
        label="Other qualifications"
        onClick={() => onNavigate("qualifications")}
      />
      <SummaryCard
        count={profile.addresses.permanentSameAsPresent ? 1 : 2}
        label="Address sections"
        onClick={() => onNavigate("address")}
      />
    </div>
  );
}

function SummaryCard({
  count,
  label,
  onClick,
}: {
  count: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-teal-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700"
      onClick={onClick}
      type="button"
    >
      <span className="text-2xl font-bold tracking-tight text-slate-900">{count}</span>
      <span className="mt-1 block text-sm text-slate-500">{label}</span>
    </button>
  );
}

function SettingsSection({
  hasProfile,
  onDelete,
}: {
  hasProfile: boolean;
  onDelete: () => void;
}) {
  return (
    <Panel className="max-w-3xl p-7 md:p-9">
      <h2 className="text-base font-semibold text-slate-900">Local profile data</h2>
      <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
        Profile values are stored in this browser's extension storage. They are not encrypted by the extension.
      </p>
      {hasProfile ? (
        <div className="mt-6 border-t border-slate-200 pt-5">
          <p className="text-sm font-medium text-slate-800">Delete all profile data</p>
          <p className="mt-1 text-sm leading-5 text-slate-500">
            This removes your saved personal, contact, address, education, employment, and qualification data from this extension.
            Previously downloaded backup files are not removed.
          </p>
          <Button
            className="mt-4 text-red-700 hover:bg-red-50 hover:text-red-800"
            onClick={onDelete}
            type="button"
            variant="quiet"
          >
            Delete all profile data
          </Button>
        </div>
      ) : (
        <p className="mt-6 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          There is no saved profile data to delete.
        </p>
      )}
    </Panel>
  );
}

function formatIssuePath(path: PropertyKey[]): string {
  return path
    .map((part) =>
      typeof part === "number"
        ? `Record ${part + 1}`
        : String(part)
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
            .replace(/^./, (character) => character.toUpperCase()),
    )
    .join(" → ");
}

function getInitialSection(): string {
  const requestedSection = window.location.hash.slice(1);
  return sections.some((section) => section.id === requestedSection) ? requestedSection : "dashboard";
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
