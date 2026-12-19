import { createFormFingerprint } from "../matching/field-signatures.ts";
import type { FormFieldDescriptor } from "../detection/types";
import type { AdapterResolution, WebsiteAdapter } from "./types";
import type { SiteMappingContext } from "./website-context";
import { ndrAdapter } from "./teletalk/ndr.ts";

export const websiteAdapters: readonly WebsiteAdapter[] = [ndrAdapter];

export function resolveWebsiteAdapter(
  context: SiteMappingContext,
  fields: FormFieldDescriptor[],
): AdapterResolution {
  const fingerprint = createFormFingerprint(fields);
  const hostAdapters = websiteAdapters.filter((adapter) =>
    adapter.hostnames.includes(context.hostname),
  );

  if (hostAdapters.length === 0) {
    return {
      status: "unregistered",
      context,
      fingerprint,
      reason: "No website adapter is registered for this hostname. Universal matching is active.",
    };
  }

  const pathAdapter = hostAdapters.find((adapter) =>
    adapter.pathPatterns.some((pattern) => pattern.test(context.pathname)),
  );
  if (!pathAdapter) {
    return {
      status: "mismatch",
      context,
      fingerprint,
      reason:
        "This hostname is known, but this URL path is not a registered application form. Universal matching is active.",
    };
  }

  const missingGroups = pathAdapter.fingerprint.requiredNameGroups.filter(
    (nameGroup) =>
      !nameGroup.some((name) =>
        fields.some((field) => field.name === name || field.id === name),
      ),
  );
  const formIdentifierMatches =
    pathAdapter.fingerprint.formIdentifier === undefined ||
    fields.some((field) => field.formIdentifier === pathAdapter.fingerprint.formIdentifier);
  if (
    fields.length < pathAdapter.fingerprint.minimumFieldCount ||
    missingGroups.length > 0 ||
    !formIdentifierMatches
  ) {
    return {
      status: "mismatch",
      context,
      fingerprint,
      reason:
        "The NDR form fingerprint did not match the supported structure. Universal matching is active; confirm every mapping.",
    };
  }

  return {
    status: "matched",
    adapter: pathAdapter,
    context,
    fingerprint,
  };
}
