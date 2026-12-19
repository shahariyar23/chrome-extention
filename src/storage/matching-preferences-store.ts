import { z } from "zod";
import type { ProfileStorageArea } from "./profile-store.ts";
import { DEFAULT_MATCHING_PREFERENCES, type MatchingPreferences } from "../matching/types";

export const MATCHING_PREFERENCES_STORAGE_KEY = "matchingPreferences";

const matchingPreferencesSchema = z
  .object({
    highConfidenceThreshold: z.number().min(0.75).max(0.99),
    reviewConfidenceThreshold: z.number().min(0.5).max(0.9),
  })
  .strict()
  .refine(
    (preferences) =>
      preferences.reviewConfidenceThreshold < preferences.highConfidenceThreshold,
    { message: "The review threshold must be lower than the high-confidence threshold." },
  );

export function createMatchingPreferencesStore(area: ProfileStorageArea) {
  async function get(): Promise<MatchingPreferences> {
    const stored = await area.get(MATCHING_PREFERENCES_STORAGE_KEY);
    if (!Object.hasOwn(stored, MATCHING_PREFERENCES_STORAGE_KEY)) {
      return { ...DEFAULT_MATCHING_PREFERENCES };
    }
    return matchingPreferencesSchema.parse(stored[MATCHING_PREFERENCES_STORAGE_KEY]);
  }

  async function save(value: MatchingPreferences): Promise<MatchingPreferences> {
    const preferences = matchingPreferencesSchema.parse(value);
    await area.set({ [MATCHING_PREFERENCES_STORAGE_KEY]: preferences });
    return preferences;
  }

  return { get, save };
}
