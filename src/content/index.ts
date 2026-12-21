import { createFormDetector } from "../detection/form-detector";
import { createFormFiller } from "../filling/form-filler";
import type { FillFormResponse } from "../matching/types";
import type { FormDetectionResult } from "../detection/types";
import {
  isFillFormMessage,
  isUndoFillMessage,
  isPrepareNdrExperienceRowsContentMessage,
  type ScanFormMessage,
  type ScanFormUpdateMessage,
} from "../shared/messages";
import { createSiteMappingContext } from "../adapters/website-context";
import { resolveWebsiteAdapter, websiteAdapters } from "../adapters/registry";
import { startProfileLearningCapture } from "../learning/content-learning";

declare global {
  interface Window {
    __myJobAutofillContentScriptLoaded?: boolean;
  }
}

const SCAN_CACHE_MAX_AGE_MS = 25 * 60 * 1000;

if (!window.__myJobAutofillContentScriptLoaded) {
  window.__myJobAutofillContentScriptLoaded = true;

  const pageContext = createSiteMappingContext(window.location.href);
  const conditionallyHiddenFieldNames =
    pageContext === null
      ? []
      : websiteAdapters.find(
          (adapter) =>
            adapter.hostnames.includes(pageContext.hostname) &&
            adapter.pathPatterns.some((pattern) => pattern.test(pageContext.pathname)),
        )?.conditionallyHiddenFieldNames ?? [];
  const detector = createFormDetector(document, {
    includeConditionallyHiddenControl(element) {
      return (
        element.tagName.toLowerCase() === "input" &&
        element.closest("form")?.id === "applicationForm" &&
        element.classList.contains("gpaVal") &&
        conditionallyHiddenFieldNames.includes(element.getAttribute("name") ?? element.id)
      );
    },
  });
  const filler = createFormFiller(document, detector);
  let stopObserving: (() => void) | undefined;
  let stopLearningCapture: (() => void) | undefined;
  let latestScanResult: FormDetectionResult | null = null;
  let latestScanUrl = "";
  let latestScanAt = 0;

  chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    if (isFillFormMessage(message)) {
      void filler
        .fill(message.scanId, message.instructions)
        .then((result) => sendResponse(result))
        .catch(() => sendResponse(operationFailure("The fill operation could not be completed.")));
      return true;
    }

    if (isUndoFillMessage(message)) {
      try {
        sendResponse(filler.undo(message.scanId));
      } catch {
        sendResponse(operationFailure("The undo operation could not be completed."));
      }
      return;
    }

    if (isPrepareNdrExperienceRowsContentMessage(message)) {
      try {
        const context = createSiteMappingContext(window.location.href);
        const resolution = context
          ? resolveWebsiteAdapter(context, detector.scan().fields)
          : null;
        if (resolution?.status !== "matched" || resolution.adapter.id !== "teletalk.ndr") {
          throw new Error("The current form no longer matches the supported NDR structure.");
        }
        const rowsAdded = resolution.adapter.prepareRepeatedRows(
          document,
          message.sectionId,
          message.additionalRows,
        );
        sendResponse({ success: true, rowsAdded });
      } catch (error) {
        sendResponse({
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "NDR experience rows could not be prepared.",
        });
      }
      return;
    }

    if (!isScanFormMessage(message)) {
      return;
    }

    if (
      !message.force &&
      latestScanResult &&
      latestScanUrl === window.location.href &&
      Date.now() - latestScanAt < SCAN_CACHE_MAX_AGE_MS
    ) {
      sendResponse({
        result: latestScanResult,
        undoAvailable: filler.hasUndo(latestScanResult.scanId),
      });
      return;
    }

    stopObserving?.();
    const result = detector.scan();
    latestScanResult = result;
    latestScanUrl = window.location.href;
    latestScanAt = Date.now();
    stopLearningCapture?.();
    const learningCapture = startProfileLearningCapture({
      document,
      detector,
      initialResult: result,
    });
    stopLearningCapture = learningCapture.dispose;
    stopObserving = detector.observe((updatedResult) => {
      latestScanResult = updatedResult;
      latestScanAt = Date.now();
      learningCapture.updateFields(updatedResult);
      const update: ScanFormUpdateMessage = {
        type: "SCAN_FORM_UPDATE",
        result: updatedResult,
        undoAvailable: filler.hasUndo(updatedResult.scanId),
      };
      void chrome.runtime.sendMessage(update).catch(() => {
        stopObserving?.();
        stopObserving = undefined;
      });
    }, { maxDurationMs: 30 * 60 * 1000, debounceMs: 500 });
    sendResponse({ result, undoAvailable: filler.hasUndo(result.scanId) });
  });
}

function isScanFormMessage(message: unknown): message is ScanFormMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === "SCAN_FORM" &&
    (!("force" in message) || typeof message.force === "boolean")
  );
}

function operationFailure(error: string): FillFormResponse {
  return {
    success: false,
    filledFieldCount: 0,
    skippedFieldCount: 0,
    errors: [error],
    undoAvailable: false,
  };
}
