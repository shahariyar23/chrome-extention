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
} from "../shared/messages";
import type {
  FillActiveTabResponse,
  FillFormMessage,
  UndoFillMessage,
} from "../matching/types";
import { createSiteMappingContext } from "../adapters/website-context";
import { ndrAdapter } from "../adapters/teletalk/ndr";

chrome.runtime.onInstalled.addListener(() => {
  // Keep the worker ready for extension lifecycle events without storing user data here.
  void chrome.storage.local
    .setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
    .catch(() => console.error("Could not restrict local profile storage access."));
});

chrome.runtime.onMessage.addListener(
  (
    message: unknown,
    sender,
    sendResponse: (
      response:
        | ScanActiveTabResponse
        | FillActiveTabResponse
        | PrepareNdrExperienceRowsResponse,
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

    if (isScanActiveTabMessage(message)) {
      void scanActiveTab()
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

async function scanActiveTab(): Promise<ScanActiveTabResponse> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (tab?.id === undefined) {
    throw new Error("No active tab is available.");
  }
  const siteContext = tab.url ? createSiteMappingContext(tab.url) : null;
  if (!siteContext) {
    throw new Error("This page does not have a supported website address.");
  }

  await chrome.scripting.executeScript({
    target: { tabId: tab.id, frameIds: [0] },
    files: ["content.js"],
  });

  const response = (await chrome.tabs.sendMessage(tab.id, {
    type: "SCAN_FORM",
  } satisfies ScanFormMessage, { frameId: 0 })) as ScanFormResponse;
  if (
    !isFormDetectionResult(response?.result) ||
    typeof response.undoAvailable !== "boolean"
  ) {
    throw new Error("The page did not return valid form detection results.");
  }

  return {
    success: true,
    result: response.result,
    tabId: tab.id,
    undoAvailable: response.undoAvailable,
    siteContext,
  };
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

function isScanActiveTabMessage(message: unknown): message is { type: "SCAN_ACTIVE_TAB" } {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === "SCAN_ACTIVE_TAB"
  );
}

function toOperationFailure(error: unknown): FillActiveTabResponse {
  return {
    success: false,
    error: error instanceof Error ? error.message : "The form operation could not be completed.",
  };
}
