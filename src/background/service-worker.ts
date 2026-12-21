import type {
  ScanActiveTabResponse,
  ScanFormMessage,
  ScanFormResponse,
  PrepareNdrExperienceRowsMessage,
  PrepareNdrExperienceRowsResponse,
} from "../shared/messages";
import {
  isFormDetectionResult,
  isFillActiveTabMessage,
  isFillFormResponse,
  isScanFormUpdateMessage,
  isUndoActiveTabMessage,
  isPrepareNdrExperienceRowsMessage,
  isPrepareNdrExperienceRowsResponse,
  isProfileLearningPreviewMessage,
  isProfileLearningSaveMessage,
  isScanActiveTabMessage,
  type ProfileLearningResponse,
} from "../shared/messages";
import type {
  FillActiveTabResponse,
  FillFormMessage,
  UndoFillMessage,
} from "../matching/types";
import { resolveWebsiteAdapter } from "../adapters/registry";
import { createSiteMappingContext } from "../adapters/website-context";
import { ndrAdapter } from "../adapters/teletalk/ndr";
import { createLearningPreview, saveLearnedProfileValues } from "../learning/profile-learning";
import { profileStore, websiteMappingStore } from "../storage/chrome-profile-store";
import type { FormFieldDescriptor } from "../detection/types";
import type { LearningFieldInput } from "../learning/profile-learning";
import type { MatchingRuleOverrides } from "../matching/types";

chrome.runtime.onInstalled.addListener(() => {
  // Keep the worker ready for extension lifecycle events without storing user data here.
  void chrome.storage.local
    .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
    .catch(() => console.error("Could not restrict local profile storage access."));
});

const inFlightScans = new Map<
  number,
  Promise<Extract<ScanActiveTabResponse, { success: true }>>
>();

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender,
    sendResponse: (
      response:
        | ScanActiveTabResponse
        | FillActiveTabResponse
        | PrepareNdrExperienceRowsResponse
        | ProfileLearningResponse,
    ) => void,
  ) => {
    if (sender.id !== chrome.runtime.id) {
      return;
    }
    if (isScanFormUpdateMessage(message)) {
      return;
    }

    if (isFillActiveTabMessage(message)) {
      void fillActiveTab(message)
        .then((response) => sendResponse(response))
        .catch((error: unknown) => sendResponse(toOperationFailure(error)));
      return true;
    }

    if (isUndoActiveTabMessage(message)) {
      void undoActiveTab(message)
        .then((response) => sendResponse(response))
        .catch((error: unknown) => sendResponse(toOperationFailure(error)));
      return true;
    }

    if (isPrepareNdrExperienceRowsMessage(message)) {
      void prepareNdrExperienceRows(message)
        .then((response) => sendResponse(response))
        .catch((error: unknown) => sendResponse(toOperationFailure(error)));
      return true;
    }

    if (isProfileLearningPreviewMessage(message)) {
      if (!isLearningSender(sender)) {
        sendResponse({
          success: false,
          error: "Profile learning is available only from the active page after a form scan.",
        });
        return;
      }
      void previewLearnedValues(message, sender.url ?? "")
        .then((response) => sendResponse(response))
        .catch(() =>
          sendResponse({
            success: false,
            error: "The local profile could not be reviewed. No information was saved.",
          }),
        );
      return true;
    }

    if (isProfileLearningSaveMessage(message)) {
      if (!isLearningSender(sender)) {
        sendResponse({
          success: false,
          error: "Profile learning is available only from the active page after a form scan.",
        });
        return;
      }
      void saveLearnedValues(message, sender.url ?? "")
        .then((response) => sendResponse(response))
        .catch(() =>
          sendResponse({
            success: false,
            error: "The local profile could not be updated. No information was saved.",
          }),
        );
      return true;
    }

    if (isScanActiveTabMessage(message)) {
      void scanActiveTab(message.force === true)
        .then((response) => sendResponse(response))
        .catch((error: unknown) => {
          sendResponse({
            success: false,
            error: error instanceof Error ? error.message : "The active page could not be scanned.",
          });
        });
      return true;
    }

    return;
  },
);

async function previewLearnedValues(
  message: {
    formFields: FormFieldDescriptor[];
    fields: LearningFieldInput[];
    includeSensitiveIds: string[];
  },
  pageUrl: string,
): Promise<ProfileLearningResponse> {
  const profile = await profileStore.getProfile();
  if (!profile) {
    return {
      success: false,
      error: "Save a profile in Options before learning information from a form.",
    };
  }
  const learningContext = await getLearningContext(pageUrl, message.formFields, message.fields);
  return {
    success: true,
    preview: createLearningPreview(
      profile,
      learningContext.fields,
      learningContext.rules,
      new Set(message.includeSensitiveIds),
    ),
  };
}

async function saveLearnedValues(
  message: {
    formFields: FormFieldDescriptor[];
    fields: LearningFieldInput[];
    includeSensitiveIds: string[];
    replaceConflictIds: string[];
  },
  pageUrl: string,
): Promise<ProfileLearningResponse> {
  if (!(await profileStore.getProfile())) {
    return {
      success: false,
      error: "The saved profile is no longer available. Nothing was changed.",
    };
  }
  const learningContext = await getLearningContext(pageUrl, message.formFields, message.fields);
  const result = await saveLearnedProfileValues(
    profileStore,
    learningContext.fields,
    learningContext.rules,
    {
      includeSensitiveIds: message.includeSensitiveIds,
      replaceConflictIds: message.replaceConflictIds,
    },
  );
  return { success: true, result };
}

async function getLearningContext(
  pageUrl: string,
  formFields: FormFieldDescriptor[],
  inputs: LearningFieldInput[],
): Promise<{ fields: LearningFieldInput[]; rules: MatchingRuleOverrides }> {
  const context = createSiteMappingContext(pageUrl);
  if (!context) {
    throw new Error("The page does not have a supported website address.");
  }
  const resolution = resolveWebsiteAdapter(context, formFields);
  const adapter = resolution.status === "matched" ? resolution.adapter : undefined;
  const fields = inputs.map((input) => ({
    ...input,
    fields: adapter ? adapter.applyFieldHints(input.fields) : input.fields,
  }));
  const approvedMappings = await websiteMappingStore.getApprovedMappings(
    context,
    resolution.fingerprint,
  );
  return {
    fields,
    rules: {
      ...(adapter
        ? { fieldAliases: adapter.fieldAliases, optionAliases: adapter.optionAliases }
        : {}),
      ...(adapter ? { reviewProfileFields: adapter.reviewProfileFields } : {}),
      approvedMappings,
    },
  };
}

function isLearningSender(sender: chrome.runtime.MessageSender): boolean {
  return (
    sender.id === chrome.runtime.id &&
    sender.frameId === 0 &&
    typeof sender.url === "string" &&
    createSiteMappingContext(sender.url) !== null
  );
}

async function scanActiveTab(
  force: boolean,
): Promise<Extract<ScanActiveTabResponse, { success: true }>> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) {
    throw new Error("No active tab is available.");
  }
  if (!tab.url || !createSiteMappingContext(tab.url)) {
    throw new Error("This page does not have a supported website address.");
  }

  const existingScan = inFlightScans.get(tab.id);
  if (existingScan) {
    return existingScan;
  }
  const request = performActiveTabScan(tab.id, force);
  inFlightScans.set(tab.id, request);
  try {
    return await request;
  } finally {
    if (inFlightScans.get(tab.id) === request) {
      inFlightScans.delete(tab.id);
    }
  }
}

async function performActiveTabScan(
  tabId: number,
  force: boolean,
): Promise<Extract<ScanActiveTabResponse, { success: true }>> {
  let tab = await chrome.tabs.get(tabId);
  if (tab.status === "loading") {
    await waitForTabLoad(tabId);
    tab = await chrome.tabs.get(tabId);
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id !== tabId) {
    throw new Error("The active page changed before scanning could start.");
  }
  const siteContext = tab.url ? createSiteMappingContext(tab.url) : null;
  if (!siteContext || !tab.url) {
    throw new Error("This page does not have a supported website address.");
  }
  const pageUrl = tab.url;
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ["content.js"],
  });

  const response = (await chrome.tabs.sendMessage(tabId, {
    type: "SCAN_FORM",
    force,
  } satisfies ScanFormMessage, { frameId: 0 })) as ScanFormResponse;
  if (
    !isFormDetectionResult(response?.result) ||
    typeof response.undoAvailable !== "boolean"
  ) {
    throw new Error("The page did not return valid form detection results.");
  }

  const latestTab = await chrome.tabs.get(tabId);
  if (latestTab.url !== pageUrl) {
    throw new Error("The page changed while scanning. Scan it again on the current page.");
  }
  const result: Extract<ScanActiveTabResponse, { success: true }> = {
    success: true,
    result: response.result,
    tabId,
    undoAvailable: response.undoAvailable,
    siteContext,
  };
  return result;
}

function waitForTabLoad(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(
      () => finish(new Error("The page did not finish loading in time to scan.")),
      30_000,
    );

    const onUpdated = (updatedTabId: number, changeInfo: chrome.tabs.OnUpdatedInfo) => {
      if (updatedTabId === tabId && changeInfo.status === "complete") {
        finish();
      }
    };

    function finish(error?: Error) {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }

    chrome.tabs.onUpdated.addListener(onUpdated);
    void chrome.tabs
      .get(tabId)
      .then((tab) => {
        if (tab.status !== "loading") {
          finish();
        }
      })
      .catch((error: unknown) =>
        finish(error instanceof Error ? error : new Error("The active tab is unavailable.")),
      );
  });
}

async function prepareNdrExperienceRows(
  message: PrepareNdrExperienceRowsMessage,
): Promise<PrepareNdrExperienceRowsResponse> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id !== message.tabId) {
    throw new Error("The active page changed. Scan it again before preparing experience rows.");
  }
  const context = activeTab.url ? createSiteMappingContext(activeTab.url) : null;
  if (
    !context ||
    !ndrAdapter.hostnames.includes(context.hostname) ||
    !ndrAdapter.pathPatterns.some((pattern) => pattern.test(context.pathname))
  ) {
    throw new Error("NDR experience-row preparation is unavailable on this page.");
  }

  await chrome.scripting.executeScript({
    target: { tabId: message.tabId, frameIds: [0] },
    files: ["content.js"],
  });
  const response: unknown = await chrome.tabs.sendMessage(
    message.tabId,
    {
      type: "PREPARE_NDR_EXPERIENCE_ROWS",
      sectionId: message.sectionId,
      additionalRows: message.additionalRows,
    },
    { frameId: 0 },
  );
  if (!isPrepareNdrExperienceRowsResponse(response)) {
    throw new Error("The NDR page did not return valid row preparation results.");
  }
  return response;
}

async function fillActiveTab(message: {
  tabId: number;
  scanId: string;
  instructions: FillFormMessage["instructions"];
}): Promise<FillActiveTabResponse> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id !== message.tabId) {
    throw new Error("The active page changed. Scan it again before filling.");
  }

  const response: unknown = await chrome.tabs.sendMessage(
    message.tabId,
    {
      type: "FILL_FORM",
      scanId: message.scanId,
      instructions: message.instructions,
    } satisfies FillFormMessage,
    { frameId: 0 },
  );
  if (!isFillFormResponse(response)) {
    throw new Error("The page did not return valid fill results.");
  }
  return { success: true, result: response };
}

async function undoActiveTab(message: {
  tabId: number;
  scanId: string;
}): Promise<FillActiveTabResponse> {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id !== message.tabId) {
    throw new Error("The active page changed. Undo is only available on the original page.");
  }

  const response: unknown = await chrome.tabs.sendMessage(
    message.tabId,
    { type: "UNDO_FILL", scanId: message.scanId } satisfies UndoFillMessage,
    { frameId: 0 },
  );
  if (!isFillFormResponse(response)) {
    throw new Error("The page did not return valid undo results.");
  }
  return { success: true, result: response };
}

function toOperationFailure(error: unknown): FillActiveTabResponse {
  return {
    success: false,
    error: error instanceof Error ? error.message : "The form operation could not be completed.",
  };
}
