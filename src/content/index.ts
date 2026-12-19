import { createFormDetector } from "../detection/form-detector";
import { createFormFiller } from "../filling/form-filler";
import type { FillFormResponse } from "../matching/types";
import {
  isFillFormMessage,
  isUndoFillMessage,
  isPrepareNdrExperienceRowsContentMessage,
  type ScanFormMessage,
  type ScanFormUpdateMessage,
} from "../shared/messages";
import { createSiteMappingContext } from "../adapters/website-context";
import { resolveWebsiteAdapter } from "../adapters/registry";

declare global {
  interface Window {
    __myJobAutofillContentScriptLoaded?: boolean;
  }
}

if (!window.__myJobAutofillContentScriptLoaded) {
  window.__myJobAutofillContentScriptLoaded = true;

  const detector = createFormDetector(document);
  const filler = createFormFiller(document, detector);
  let stopObserving: (() => void) | undefined;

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

    stopObserving?.();
    const result = detector.scan();
    stopObserving = detector.observe((updatedResult) => {
      const update: ScanFormUpdateMessage = {
        type: "SCAN_FORM_UPDATE",
        result: updatedResult,
        undoAvailable: filler.hasUndo(updatedResult.scanId),
      };
      void chrome.runtime.sendMessage(update).catch(() => {
        stopObserving?.();
        stopObserving = undefined;
      });
    });
    sendResponse({ result, undoAvailable: filler.hasUndo(result.scanId) });
  });
}

function isScanFormMessage(message: unknown): message is ScanFormMessage {
  return (
    typeof message === "object" &&
    message !== null &&
    "type" in message &&
    message.type === "SCAN_FORM"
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
