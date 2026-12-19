import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { FormDetectionResult } from "../detection/types";
import {
  resolveWebsiteAdapter,
} from "../adapters/registry";
import {
  createSiteMappingContext,
  type SiteMappingContext,
} from "../adapters/website-context";
import type { AdapterResolution } from "../adapters/types";
import {
  buildFillInstructions,
  matchProfileToFields,
} from "../matching/match-fields";
import { createOptionSignature } from "../matching/field-signatures";
import {
  DEFAULT_MATCHING_PREFERENCES,
  type MatchProposal,
  type MatchingPreferences,
  type ReviewChoice,
  type ApprovedFieldMapping,
} from "../matching/types";
import { countMeaningfulEmploymentRecords } from "../matching/profile-fields";
import { createEmptyProfile, type PersonalProfile } from "../profile/schema";
import {
  isFillActiveTabResponse,
  isScanActiveTabResponse,
  isScanFormUpdateMessage,
  isPrepareNdrExperienceRowsResponse,
} from "../shared/messages";
import {
  matchingPreferencesStore,
  profileStore,
  websiteMappingStore,
} from "../storage/chrome-profile-store";
import { Brand } from "../ui/components/Brand";
import { Button } from "../ui/components/Button";
import { Panel } from "../ui/components/Panel";
import "../ui/styles.css";

const EMPTY_MATCHING_PROFILE = createEmptyProfile();

function Popup() {
  const [site, setSite] = useState("Checking current page…");
  const [profileStatus, setProfileStatus] = useState("Checking profile…");
  const [scanMessage, setScanMessage] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<FormDetectionResult | null>(null);
  const [profile, setProfile] = useState<PersonalProfile | null>(null);
  const [preferences, setPreferences] = useState<MatchingPreferences>(DEFAULT_MATCHING_PREFERENCES);
  const [reviewChoices, setReviewChoices] = useState<Record<string, ReviewChoice>>({});
  const [rememberChoices, setRememberChoices] = useState<Record<string, boolean>>({});
  const [siteContext, setSiteContext] = useState<SiteMappingContext | null>(null);
  const [approvedMappings, setApprovedMappings] = useState<ApprovedFieldMapping[]>([]);
  const [mappingContextKey, setMappingContextKey] = useState("");
  const [mappingLoading, setMappingLoading] = useState(false);
  const [mappingError, setMappingError] = useState("");
  const [mappingMessage, setMappingMessage] = useState("");
  const [mappingSaving, setMappingSaving] = useState(false);
  const [tabId, setTabId] = useState<number | null>(null);
  const [operationBusy, setOperationBusy] = useState(false);
  const [operationMessage, setOperationMessage] = useState("");
  const [operationErrors, setOperationErrors] = useState<string[]>([]);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const tabIdRef = useRef<number | null>(null);

  const adapterResolution = useMemo<AdapterResolution | null>(
    () =>
      scanResult && siteContext
        ? resolveWebsiteAdapter(siteContext, scanResult.fields)
        : null,
    [scanResult, siteContext],
  );
  const mappingKey = adapterResolution
    ? `${adapterResolution.context.hostname}|${adapterResolution.context.pathname}|${adapterResolution.fingerprint}`
    : "";
  const activeApprovedMappings =
    mappingKey !== "" && mappingContextKey === mappingKey ? approvedMappings : [];
  const matchingFields = useMemo(
    () =>
      scanResult && adapterResolution?.status === "matched"
        ? adapterResolution.adapter.applyFieldHints(scanResult.fields)
        : (scanResult?.fields ?? []),
    [adapterResolution, scanResult],
  );
  const matchingRules = useMemo(
    () => ({
      fieldAliases:
        adapterResolution?.status === "matched"
          ? adapterResolution.adapter.fieldAliases
          : [],
      optionAliases:
        adapterResolution?.status === "matched"
          ? adapterResolution.adapter.optionAliases
          : [],
      reviewProfileFields:
        adapterResolution?.status === "matched"
          ? adapterResolution.adapter.reviewProfileFields
          : [],
      approvedMappings: activeApprovedMappings,
      approvedMappingsRequireReview: adapterResolution?.status === "mismatch",
      excludeProfileFields:
        adapterResolution?.status === "matched" &&
        adapterResolution.adapter.id === "teletalk.ndr" &&
        profile?.addresses.permanentSameAsPresent
          ? ["addresses.permanent.*"]
          : [],
    }),
    [activeApprovedMappings, adapterResolution, profile],
  );
  const proposals = useMemo(
    () =>
      scanResult && !mappingLoading
        ? matchProfileToFields(
            matchingFields,
            profile ?? EMPTY_MATCHING_PROFILE,
            preferences,
            matchingRules,
          )
        : [],
    [mappingLoading, matchingFields, matchingRules, preferences, profile, scanResult],
  );
  const fillInstructions = useMemo(
    () => buildFillInstructions(proposals, reviewChoices),
    [proposals, reviewChoices],
  );

  useEffect(() => {
    const handleScanUpdate = (
      message: unknown,
      sender: chrome.runtime.MessageSender,
    ) => {
      if (
        isScanFormUpdateMessage(message) &&
        sender.tab?.id !== undefined &&
        sender.tab.id === tabIdRef.current
      ) {
        setScanResult(message.result);
        const updatedContext = sender.url
          ? createSiteMappingContext(sender.url)
          : siteContext;
        if (updatedContext) {
          setSiteContext(updatedContext);
        }
        setReviewChoices({});
        setRememberChoices({});
        setUndoAvailable(message.undoAvailable);
        setOperationErrors([]);
        setScanMessage("Form fields changed; scan results have been updated.");
      }
    };
    chrome.runtime.onMessage.addListener(handleScanUpdate);

    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => setSite(getSiteLabel(tab?.url)))
      .catch(() => setSite("Current page unavailable"));

    void chrome.storage.local
      .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
      .then(async () => {
        const [savedProfile, savedPreferences] = await Promise.all([
          profileStore.getProfile(),
          matchingPreferencesStore.get(),
        ]);
        setProfile(savedProfile);
        setPreferences(savedPreferences);
        setProfileStatus(savedProfile ? "Profile saved" : "Profile not set up");
      })
      .catch(() => setProfileStatus("Profile unavailable"));

    return () => chrome.runtime.onMessage.removeListener(handleScanUpdate);
  }, []);

  useEffect(() => {
    if (!adapterResolution) {
      setApprovedMappings([]);
      setMappingContextKey("");
      setMappingLoading(false);
      setMappingError("");
      return;
    }

    let active = true;
    const requestKey = mappingKey;
    setMappingLoading(true);
    setMappingError("");
    void websiteMappingStore
      .getApprovedMappings(adapterResolution.context, adapterResolution.fingerprint)
      .then((mappings) => {
        if (active) {
          setApprovedMappings(mappings);
          setMappingContextKey(requestKey);
        }
      })
      .catch(() => {
        if (active) {
          setApprovedMappings([]);
          setMappingContextKey(requestKey);
          setMappingError("Saved site mappings could not be validated. They were not used.");
        }
      })
      .finally(() => {
        if (active) {
          setMappingLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [adapterResolution, mappingKey]);

  async function scanForm() {
    setScanning(true);
    setScanResult(null);
    setScanMessage("");
    setOperationMessage("");
    setMappingMessage("");
    setOperationErrors([]);
    setReviewChoices({});

    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: "SCAN_ACTIVE_TAB",
      });

      if (!isScanActiveTabResponse(response)) {
        throw new Error("The scan response was invalid.");
      }
      if (!response.success) {
        throw new Error(response.error ?? "Could not scan this page.");
      }

      if (tabIdRef.current !== response.tabId) {
        setUndoAvailable(false);
      }
      setScanResult(response.result);
      setSiteContext(response.siteContext);
      setSite(response.siteContext.hostname);
      setTabId(response.tabId);
      tabIdRef.current = response.tabId;
      setUndoAvailable(response.undoAvailable);
      setScanMessage(
        response.result.totalDetectedFields === 0
          ? "No eligible form fields found on this page."
          : `Detected ${response.result.totalDetectedFields} eligible field${response.result.totalDetectedFields === 1 ? "" : "s"}.`,
      );
      setRememberChoices({});
    } catch (error) {
      setScanMessage(error instanceof Error ? error.message : "Could not scan this page.");
    } finally {
      setScanning(false);
    }

  }

  async function saveWebsiteMappings() {
    if (!adapterResolution || mappingSaving) {
      return;
    }

    const mappings = proposals.flatMap((proposal) => {
      if (!rememberChoices[proposal.id]) {
        return [];
      }
      const reviewChoice = reviewChoices[proposal.id];
      const profileKey =
        proposal.status === "high"
          ? proposal.selectedProfileKey
          : reviewChoice?.approved
            ? reviewChoice.profileKey
            : undefined;
      if (!profileKey) {
        return [];
      }
      const candidate = proposal.candidates.find((item) => item.profileKey === profileKey);
      const optionValue = reviewChoice?.optionValue ?? candidate?.optionValue;
      const optionFieldKey = reviewChoice?.optionFieldKey ?? candidate?.optionFieldKey;
      const selectedOption =
        optionValue === undefined
          ? undefined
          : proposal.matchingOptions.find(
              (option) =>
                option.value === optionValue &&
                (option.fieldKey ?? "") === (optionFieldKey ?? ""),
            );
      return [
        {
          fieldSignature: proposal.fieldSignature,
          profileKey,
          ...(selectedOption
            ? {
                optionSignature: createOptionSignature(
                  selectedOption.label,
                  selectedOption.value,
                ),
              }
            : {}),
        },
      ];
    });
    if (mappings.length === 0) {
      setMappingMessage("Select a mapping that you have approved before saving.");
      return;
    }

    setMappingSaving(true);
    setMappingMessage("");
    try {
      await websiteMappingStore.saveApprovedMappings(
        adapterResolution.context,
        adapterResolution.fingerprint,
        mappings,
      );
      const refreshed = await websiteMappingStore.getApprovedMappings(
        adapterResolution.context,
        adapterResolution.fingerprint,
      );
      setApprovedMappings(refreshed);
      setMappingContextKey(mappingKey);
      setMappingMessage(
        `Saved ${mappings.length} approved mapping${mappings.length === 1 ? "" : "s"} locally for this form.`,
      );
    } catch (error) {
      setMappingMessage(
        error instanceof Error ? error.message : "Could not save website mappings.",
      );
    } finally {
      setMappingSaving(false);
    }
  }

  async function prepareNdrExperienceRows(additionalRows: number) {
    if (tabId === null || operationBusy || additionalRows <= 0) {
      return;
    }
    setOperationBusy(true);
    setOperationMessage("");
    setOperationErrors([]);
    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: "PREPARE_NDR_EXPERIENCE_ROWS",
        tabId,
        sectionId: "employment",
        additionalRows,
      });
      if (!isPrepareNdrExperienceRowsResponse(response)) {
        throw new Error("The NDR row-preparation response was invalid.");
      }
      if (!response.success) {
        throw new Error(response.error);
      }
      const addedRows = response.rowsAdded;
      await scanForm();
      setOperationMessage(
        `Added ${addedRows} experience row${addedRows === 1 ? "" : "s"}. Scan the updated fields before filling.`,
      );
    } catch (error) {
      setOperationMessage(
        error instanceof Error ? error.message : "Could not prepare NDR experience rows.",
      );
    } finally {
      setOperationBusy(false);
    }
  }

  async function fillMatchedFields() {
    if (!scanResult || tabId === null || fillInstructions.length === 0) {
      return;
    }

    setOperationBusy(true);
    setOperationMessage("");
    setOperationErrors([]);
    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: "FILL_ACTIVE_TAB",
        tabId,
        scanId: scanResult.scanId,
        instructions: fillInstructions,
      });
      if (!isFillActiveTabResponse(response)) {
        throw new Error("The fill response was invalid.");
      }
      if (!response.success) {
        throw new Error(response.error);
      }

      const result = response.result;
      setUndoAvailable(result.undoAvailable);
      setOperationMessage(
        result.success
          ? `Filled ${result.filledFieldCount} field${result.filledFieldCount === 1 ? "" : "s"}.`
          : "No fields were filled.",
      );
      setOperationErrors(result.errors);
    } catch (error) {
      setUndoAvailable(false);
      setOperationMessage(error instanceof Error ? error.message : "Could not fill approved fields.");
    } finally {
      setOperationBusy(false);
    }
  }

  async function undoLastFill() {
    if (!scanResult || tabId === null || !undoAvailable) {
      return;
    }

    setOperationBusy(true);
    setOperationMessage("");
    setOperationErrors([]);
    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: "UNDO_ACTIVE_TAB",
        tabId,
        scanId: scanResult.scanId,
      });
      if (!isFillActiveTabResponse(response)) {
        throw new Error("The undo response was invalid.");
      }
      if (!response.success) {
        throw new Error(response.error);
      }

      setUndoAvailable(response.result.undoAvailable);
      setOperationMessage(
        response.result.success
          ? `Restored ${response.result.filledFieldCount} original field value${response.result.filledFieldCount === 1 ? "" : "s"}.`
          : "No original values could be restored.",
      );
      setOperationErrors(response.result.errors);
    } catch (error) {
      setOperationMessage(error instanceof Error ? error.message : "Could not undo the last fill.");
    } finally {
      setOperationBusy(false);
    }
  }

  async function openOptions(section?: string) {
    const page = section ? `options.html#${section}` : "options.html";

    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL(page) });
    } catch (error) {
      setScanMessage(error instanceof Error ? error.message : "Could not open profile settings.");
    }
  }

  const profileIsSaved = profileStatus === "Profile saved";
  const experienceProfileRecordCount = profile
    ? countMeaningfulEmploymentRecords(profile)
    : 0;
  const ndrExperienceRows = adapterResolution?.status === "matched" &&
    adapterResolution.adapter.id === "teletalk.ndr"
    ? adapterResolution.adapter.getExperienceRowCount(matchingFields)
    : 0;
  const additionalExperienceRows = Math.max(
    0,
    experienceProfileRecordCount - ndrExperienceRows,
  );

  return (
    <main className="w-[360px] bg-[#f5f8f8] p-5">
      <header className="mb-5 flex items-center justify-between">
        <Brand />
        <button
          aria-label="Open settings"
          className="rounded-lg p-2 text-slate-500 transition hover:bg-white hover:text-slate-800"
          onClick={() => openOptions("settings")}
          title="Settings"
          type="button"
        >
          <SettingsIcon />
        </button>
      </header>

      <Panel className="mb-3">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Current website
            </p>
            <p className="truncate text-sm font-semibold text-slate-800">{site}</p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              profileIsSaved
                ? "bg-teal-50 text-teal-800"
                : profileStatus === "Profile not set up"
                  ? "bg-amber-50 text-amber-800"
                  : "bg-slate-100 text-slate-600"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                profileIsSaved
                  ? "bg-teal-600"
                  : profileStatus === "Profile not set up"
                    ? "bg-amber-500"
                    : "bg-slate-400"
              }`}
            />
            {profileStatus}
          </span>
        </div>
        <Button fullWidth onClick={() => openOptions("personal-profile")} variant="secondary">
          <PersonIcon />
          Open Profile
        </Button>
      </Panel>

      <Button fullWidth className="min-h-11" disabled={scanning} onClick={() => void scanForm()} variant="primary">
        <ScanIcon />
        {scanning ? "Scanning…" : "Scan Form"}
      </Button>

      <p aria-live="polite" className="mt-3 min-h-5 text-center text-xs text-slate-500">
        {scanMessage || "Your information stays on this device."}
      </p>
      {scanResult && (
        <ScanResults
          adapterResolution={adapterResolution}
          additionalExperienceRows={additionalExperienceRows}
          ndrExperienceRows={ndrExperienceRows}
          fillCount={fillInstructions.length}
          mappingError={mappingError}
          mappingLoading={mappingLoading}
          mappingMessage={mappingMessage}
          mappingSaving={mappingSaving}
          onApproveReview={(proposal, choice) => {
            setReviewChoices((current) => ({ ...current, [proposal.id]: choice }));
            setRememberChoices((current) => ({ ...current, [proposal.id]: false }));
          }}
          onFill={() => void fillMatchedFields()}
          onPrepareExperienceRows={() => void prepareNdrExperienceRows(Math.min(additionalExperienceRows, 10))}
          onRemember={(proposal, remember) =>
            setRememberChoices((current) => ({ ...current, [proposal.id]: remember }))
          }
          onSaveMappings={() => void saveWebsiteMappings()}
          onUndo={() => void undoLastFill()}
          operationBusy={operationBusy}
          operationErrors={operationErrors}
          operationMessage={operationMessage}
          proposals={proposals}
          result={scanResult}
          rememberChoices={rememberChoices}
          reviewChoices={reviewChoices}
          undoAvailable={undoAvailable}
        />
      )}
    </main>
  );
}

function ScanResults({
  result,
  proposals,
  reviewChoices,
  rememberChoices,
  onApproveReview,
  onRemember,
  fillCount,
  onFill,
  onPrepareExperienceRows,
  onSaveMappings,
  onUndo,
  adapterResolution,
  additionalExperienceRows,
  ndrExperienceRows,
  mappingError,
  mappingLoading,
  mappingMessage,
  mappingSaving,
  undoAvailable,
  operationBusy,
  operationMessage,
  operationErrors,
}: {
  result: FormDetectionResult;
  proposals: MatchProposal[];
  reviewChoices: Record<string, ReviewChoice>;
  rememberChoices: Record<string, boolean>;
  onApproveReview: (proposal: MatchProposal, choice: ReviewChoice) => void;
  onRemember: (proposal: MatchProposal, remember: boolean) => void;
  fillCount: number;
  onFill: () => void;
  onPrepareExperienceRows: () => void;
  onSaveMappings: () => void;
  onUndo: () => void;
  adapterResolution: AdapterResolution | null;
  additionalExperienceRows: number;
  ndrExperienceRows: number;
  mappingError: string;
  mappingLoading: boolean;
  mappingMessage: string;
  mappingSaving: boolean;
  undoAvailable: boolean;
  operationBusy: boolean;
  operationMessage: string;
  operationErrors: string[];
}) {
  const highConfidence = proposals.filter((proposal) => proposal.status === "high");
  const reviewRequired = proposals.filter((proposal) => proposal.status === "review");
  const unknown = proposals.filter((proposal) => proposal.status === "unknown");
  const unsupported = proposals.filter((proposal) => proposal.status === "unsupported");
  const saveableMappingCount = proposals.filter((proposal) => {
    if (!rememberChoices[proposal.id]) {
      return false;
    }
    return proposal.status === "high"
      ? Boolean(proposal.selectedProfileKey)
      : Boolean(reviewChoices[proposal.id]?.approved);
  }).length;
  const canRememberMappings = adapterResolution !== null;

  return (
    <Panel aria-label="Form scan results" className="mt-4 max-h-[420px] overflow-y-auto p-4">
      <h2 className="text-sm font-semibold text-slate-900">Fill preview</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <ScanMetric label="Detected fields" value={result.totalDetectedFields} />
        <ScanMetric label="Required fields" value={result.requiredFields} />
        <ScanMetric label="High confidence" value={highConfidence.length} />
        <ScanMetric label="Needs review" value={reviewRequired.length} />
        <ScanMetric label="Unknown fields" value={unknown.length} />
        <ScanMetric label="Unsupported fields" value={unsupported.length} />
        <ScanMetric label="Detection errors" value={result.detectionErrors.length} />
      </dl>

      <p className="mt-3 text-xs leading-5 text-slate-500">
        Matches are computed locally. High-confidence suggestions are eligible to fill; other
        suggestions need your approval. Unknown fields can only be filled after a manual mapping
        and explicit approval. Protected fields stay unchanged.
      </p>

      {adapterResolution && (
        <p
          className={`mt-3 rounded-lg px-3 py-2 text-xs leading-5 ${
            adapterResolution.status === "matched"
              ? "bg-teal-50 text-teal-800"
              : "bg-amber-50 text-amber-900"
          }`}
          role="status"
        >
          {adapterResolution.status === "matched"
            ? `Website adapter active: ${adapterResolution.adapter.id} v${adapterResolution.adapter.version}. The Currently Working choice may change the portal's end-date field; verify it before submitting.`
            : adapterResolution.reason}
        </p>
      )}
      {mappingError && (
        <p className="mt-2 text-xs text-amber-800" role="alert">
          {mappingError}
        </p>
      )}

      <ProposalList
        label="Eligible high-confidence suggestions"
        proposals={highConfidence}
        reviewChoices={reviewChoices}
        rememberChoices={rememberChoices}
        canRememberMappings={canRememberMappings}
        onRemember={onRemember}
        onApproveReview={onApproveReview}
      />
      <ProposalList
        label="Suggestions requiring review"
        proposals={reviewRequired}
        reviewChoices={reviewChoices}
        rememberChoices={rememberChoices}
        canRememberMappings={canRememberMappings}
        onRemember={onRemember}
        onApproveReview={onApproveReview}
      />
      <ProposalList
        label="Unknown fields (manual mapping only)"
        proposals={unknown}
        reviewChoices={reviewChoices}
        rememberChoices={rememberChoices}
        canRememberMappings={canRememberMappings}
        onRemember={onRemember}
        onApproveReview={onApproveReview}
      />
      <ProposalList
        label="Unsupported or protected fields"
        proposals={unsupported}
        reviewChoices={reviewChoices}
        rememberChoices={rememberChoices}
        canRememberMappings={canRememberMappings}
        onRemember={onRemember}
        onApproveReview={onApproveReview}
      />

      {adapterResolution?.status === "matched" &&
        adapterResolution.adapter.id === "teletalk.ndr" &&
        additionalExperienceRows > 0 && (
          <div className="mt-3 rounded-lg border border-sky-100 bg-sky-50 p-3">
            <p className="text-xs leading-5 text-sky-900">
              {additionalExperienceRows} profile employment record
              {additionalExperienceRows === 1 ? " needs" : "s need"} an additional NDR row.
              No rows are added until you choose this action.
            </p>
            {ndrExperienceRows > 0 ? (
              <Button
                className="mt-2 w-full text-xs"
                disabled={operationBusy}
                onClick={onPrepareExperienceRows}
                type="button"
                variant="secondary"
              >
                Prepare {Math.min(additionalExperienceRows, 10)} NDR experience row
                {Math.min(additionalExperienceRows, 10) === 1 ? "" : "s"}
              </Button>
            ) : (
              <p className="mt-2 text-[10px] text-sky-800">
                Enable the experience section using its profile-backed checkbox, then scan again.
              </p>
            )}
          </div>
        )}

      <div className="mt-3 flex gap-2">
        <Button
          className="min-w-0 flex-1 px-2 text-xs"
          disabled={operationBusy || mappingLoading || fillCount === 0}
          onClick={onFill}
          type="button"
          variant="primary"
        >
          {operationBusy ? "Working…" : `Fill Matched Fields (${fillCount})`}
        </Button>
        <Button
          className="min-w-0 px-3 text-xs"
          disabled={operationBusy || !undoAvailable}
          onClick={onUndo}
          type="button"
          variant="secondary"
        >
          Undo Last Fill
        </Button>
      </div>

      {saveableMappingCount > 0 && (
        <Button
          className="mt-2 w-full text-xs"
          disabled={mappingSaving || operationBusy || mappingLoading}
          onClick={onSaveMappings}
          type="button"
          variant="secondary"
        >
          {mappingSaving
            ? "Saving mappings…"
            : `Save ${saveableMappingCount} approved mapping${saveableMappingCount === 1 ? "" : "s"} for this form`}
        </Button>
      )}
      {mappingMessage && (
        <p aria-live="polite" className="mt-2 text-xs text-teal-800" role="status">
          {mappingMessage}
        </p>
      )}

      {operationMessage && (
        <p aria-live="polite" className="mt-3 text-xs text-teal-800" role="status">
          {operationMessage}
        </p>
      )}
      {operationErrors.length > 0 && (
        <ul aria-label="Fill warnings" className="mt-2 space-y-1 text-xs text-amber-800">
          {operationErrors.map((error, index) => (
            <li key={`${error}-${index}`}>{error}</li>
          ))}
        </ul>
      )}

      {result.detectionErrors.length > 0 && (
        <ul aria-label="Detection errors" className="mt-3 space-y-1 text-xs text-amber-800">
          {result.detectionErrors.map((error) => (
            <li key={error.code}>{error.message}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ProposalList({
  label,
  proposals,
  reviewChoices,
  rememberChoices,
  canRememberMappings,
  onApproveReview,
  onRemember,
}: {
  label: string;
  proposals: MatchProposal[];
  reviewChoices: Record<string, ReviewChoice>;
  rememberChoices: Record<string, boolean>;
  canRememberMappings: boolean;
  onApproveReview: (proposal: MatchProposal, choice: ReviewChoice) => void;
  onRemember: (proposal: MatchProposal, remember: boolean) => void;
}) {
  if (proposals.length === 0) {
    return null;
  }

  return (
    <section className="mt-4">
      <h3 className="text-xs font-semibold text-slate-700">{label} ({proposals.length})</h3>
      <ul className="mt-2 divide-y divide-slate-100">
        {proposals.slice(0, 20).map((proposal) => (
          <ProposalRow
            key={proposal.id}
            onApprove={(choice) => onApproveReview(proposal, choice)}
            onRemember={(remember) => onRemember(proposal, remember)}
            proposal={proposal}
            remembered={Boolean(rememberChoices[proposal.id])}
            canRememberMappings={canRememberMappings}
            reviewChoice={reviewChoices[proposal.id]}
          />
        ))}
        {proposals.length > 20 && (
          <li className="py-2 text-xs text-slate-500">And {proposals.length - 20} more fields.</li>
        )}
      </ul>
    </section>
  );
}

function ProposalRow({
  proposal,
  reviewChoice,
  remembered,
  canRememberMappings,
  onApprove,
  onRemember,
}: {
  proposal: MatchProposal;
  reviewChoice?: ReviewChoice;
  remembered: boolean;
  canRememberMappings: boolean;
  onApprove: (choice: ReviewChoice) => void;
  onRemember: (remember: boolean) => void;
}) {
  const defaultProfileKey =
    proposal.status === "high" ? proposal.selectedProfileKey : undefined;
  const candidate =
    proposal.candidates.find(
      (item) => item.profileKey === (reviewChoice?.profileKey ?? defaultProfileKey),
    ) ??
    (proposal.status === "review" ? proposal.candidates[0] : undefined);
  const needsOption = candidate?.optionMatchStatus === "ambiguous";
  const optionChoices =
    candidate?.optionMatchStatus === "unavailable"
      ? proposal.matchingOptions
      : (candidate?.matchingOptions ?? []);
  const displayedOptions = optionChoices.filter(
    (option) => option.value.trim() && option.label.trim(),
  );
  const selectedOption = displayedOptions.find(
    (option) =>
      option.value === reviewChoice?.optionValue &&
      (option.fieldKey ?? "") === (reviewChoice?.optionFieldKey ?? ""),
  );
  const canApprove =
    (proposal.status === "review" || proposal.status === "unknown") &&
    Boolean(candidate) &&
    (candidate?.optionMatchStatus !== "unavailable" || Boolean(selectedOption)) &&
    (!needsOption || Boolean(selectedOption));
  const canRemember =
    canRememberMappings &&
    Boolean(candidate) &&
    (proposal.status === "high" || canApprove);

  return (
    <li className="py-2">
      <p className="break-words text-xs font-medium text-slate-800">{proposal.fieldLabel}</p>
      <p className="mt-1 text-[10px] text-slate-500">
        {proposal.fieldType} · {Math.round(proposal.confidence * 100)}% · {proposal.reason}
      </p>

      {(proposal.status === "review" || proposal.status === "unknown") && (
        <label className="mt-2 block text-[10px] font-medium text-slate-600">
          {proposal.status === "unknown" ? "Choose a profile field manually" : "Profile field"}
          <select
            className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs"
            onChange={(event) =>
              onApprove({
                profileKey: event.currentTarget.value,
                approved: false,
              })
            }
            value={candidate?.profileKey ?? ""}
          >
            <option value="">Choose a profile field</option>
            {proposal.candidates.map((item) => (
              <option key={item.profileKey} value={item.profileKey}>
                {item.profileLabel}
              </option>
            ))}
          </select>
        </label>
      )}

      {candidate ? (
        <>
          {proposal.status === "high" && (
            <p className="mt-1 break-all text-[10px] text-teal-800">
              {candidate.profileKey} · {candidate.profileLabel}
            </p>
          )}
          {(proposal.status === "review" || proposal.status === "unknown") && (
            <p className="mt-1 break-all text-[10px] text-slate-500">
              Uses {candidate.profileKey}
            </p>
          )}

          {(proposal.status === "review" || proposal.status === "unknown") &&
            (candidate.optionMatchStatus === "ambiguous" ||
              candidate.optionMatchStatus === "unavailable") &&
            displayedOptions.length > 0 && (
            <label className="mt-2 block text-[10px] font-medium text-slate-600">
              {candidate.optionMatchStatus === "ambiguous"
                ? "Select an exact matching option"
                : "Select the form option manually"}
              <select
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs"
                onChange={(event) => {
                  const option =
                    event.currentTarget.value === ""
                      ? undefined
                      : displayedOptions[Number(event.currentTarget.value)];
                  onApprove({
                    profileKey: candidate.profileKey,
                    approved: false,
                    ...(option ? { optionValue: option.value } : {}),
                    ...(option?.fieldKey ? { optionFieldKey: option.fieldKey } : {}),
                  });
                }}
                value={selectedOption ? String(displayedOptions.indexOf(selectedOption)) : ""}
              >
                <option value="">Choose an option</option>
                {displayedOptions.map((option, index) => (
                  <option key={`${option.fieldKey ?? ""}-${option.value}-${index}`} value={index}>
                    {option.label || option.value}
                  </option>
                  ))}
              </select>
            </label>
          )}

          {(proposal.status === "review" || proposal.status === "unknown") && (
            <label className="mt-2 flex items-start gap-1.5 text-[10px] text-slate-600">
              <input
                checked={Boolean(reviewChoice?.approved) && canApprove}
                disabled={!canApprove}
                onChange={(event) =>
                  onApprove({
                    profileKey: candidate.profileKey,
                    approved: event.currentTarget.checked,
                    ...(reviewChoice?.optionValue !== undefined
                      ? { optionValue: reviewChoice.optionValue }
                      : {}),
                    ...(reviewChoice?.optionFieldKey
                      ? { optionFieldKey: reviewChoice.optionFieldKey }
                      : {}),
                  })
                }
                type="checkbox"
              />
              I approve this mapping
            </label>
          )}
          {canRemember && (
            <label className="mt-2 flex items-start gap-1.5 text-[10px] text-slate-600">
              <input
                checked={remembered}
                onChange={(event) => onRemember(event.currentTarget.checked)}
                type="checkbox"
              />
              Remember this mapping for this form
            </label>
          )}
        </>
      ) : (
        <p className="mt-1 text-[10px] text-slate-500">{proposal.reason}</p>
      )}
    </li>
  );
}

function ScanMetric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-semibold text-slate-800">{value}</dd>
    </div>
  );
}

function getSiteLabel(url: string | undefined): string {
  if (!url) {
    return "Current page unavailable";
  }

  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return "This page cannot be scanned";
    }
    return parsedUrl.hostname;
  } catch {
    return "Current page unavailable";
  }
}

function SettingsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
      <path
        d="M12 15.25a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="m19.4 15 .1.1a1.8 1.8 0 1 1-2.55 2.55l-.1-.1a1.8 1.8 0 0 0-3.06 1.27v.28a1.8 1.8 0 1 1-3.6 0v-.15a1.8 1.8 0 0 0-3.06-1.27l-.1.1a1.8 1.8 0 1 1-2.55-2.55l.1-.1a1.8 1.8 0 0 0-1.27-3.06h-.28a1.8 1.8 0 1 1 0-3.6h.15a1.8 1.8 0 0 0 1.27-3.06l-.1-.1A1.8 1.8 0 1 1 6.9 2.63l.1.1a1.8 1.8 0 0 0 3.06-1.27v-.28a1.8 1.8 0 1 1 3.6 0v.15a1.8 1.8 0 0 0 3.06 1.27l.1-.1a1.8 1.8 0 1 1 2.55 2.55l-.1.1a1.8 1.8 0 0 0 1.27 3.06h.28a1.8 1.8 0 1 1 0 3.6h-.15A1.8 1.8 0 0 0 19.4 15Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
      <circle cx="10" cy="6.25" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M4.5 16.25a5.5 5.5 0 0 1 11 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ScanIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
      <path
        d="M3.5 7V4.5h2.5M14 4.5h2.5V7M16.5 13v2.5H14M6 15.5H3.5V13M4 10h12"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
