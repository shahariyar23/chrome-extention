import { z } from "zod";
import type { ApprovedFieldMapping } from "../matching/types";
import type { ProfileStorageArea } from "./profile-store";
import type { SiteMappingContext } from "../adapters/website-context";

export const WEBSITE_MAPPING_STORAGE_KEY = "websiteFieldMappings";
export const WEBSITE_MAPPING_SCHEMA_VERSION = 1;

const approvedMappingSchema = z.object({
  fieldSignature: z.string().regex(/^field-v1-[0-9a-f]{16}$/u),
  optionSignature: z.string().regex(/^option-v1-[0-9a-f]{16}$/u).optional(),
  profileKey: z
    .string()
    .min(1)
    .max(240)
    .regex(/^(personal|contact|addresses|education|employment|otherQualifications)\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9]+)?$/u),
}).strict();

const websiteMappingRecordSchema = z.object({
  hostname: z.string().min(1).max(253).regex(/^[a-z0-9.-]+$/u),
  pathname: z.string().min(1).max(256).startsWith("/").refine(
    (value) => !value.includes("?") && !value.includes("#"),
    "Website mapping paths cannot contain query strings or fragments.",
  ),
  formFingerprint: z.string().regex(/^form-v1-[0-9a-f]{16}$/u),
  mappingVersion: z.number().int().positive(),
  mappings: z.array(approvedMappingSchema).max(500),
  updatedAt: z.iso.datetime(),
}).strict();

const websiteMappingStoreSchema = z.object({
  schemaVersion: z.literal(WEBSITE_MAPPING_SCHEMA_VERSION),
  records: z.array(websiteMappingRecordSchema).max(250),
}).strict();

type WebsiteMappingRecord = z.infer<typeof websiteMappingRecordSchema>;

export function createWebsiteMappingStore(area: ProfileStorageArea) {
  let writeQueue: Promise<void> = Promise.resolve();

  function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(operation);
    writeQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async function getAll(): Promise<WebsiteMappingRecord[]> {
    const stored = await area.get(WEBSITE_MAPPING_STORAGE_KEY);
    if (!Object.hasOwn(stored, WEBSITE_MAPPING_STORAGE_KEY)) {
      return [];
    }

    const parsed = websiteMappingStoreSchema.safeParse(stored[WEBSITE_MAPPING_STORAGE_KEY]);
    if (!parsed.success) {
      throw new Error("Saved website mappings are invalid and were not changed.");
    }
    return parsed.data.records;
  }

  async function getApprovedMappings(
    context: SiteMappingContext,
    formFingerprint: string,
  ): Promise<ApprovedFieldMapping[]> {
    const records = await getAll();
    return (
      records.find(
        (record) =>
          record.hostname === context.hostname &&
          record.pathname === context.pathname &&
          record.formFingerprint === formFingerprint,
      )?.mappings ?? []
    );
  }

  function saveApprovedMappings(
    context: SiteMappingContext,
    formFingerprint: string,
    approvedMappings: ApprovedFieldMapping[],
  ): Promise<number> {
    const mappings = z.array(approvedMappingSchema).max(500).parse(approvedMappings);
    if (mappings.length === 0) {
      throw new Error("There are no approved mappings to save.");
    }

    const identity = {
      hostname: context.hostname,
      pathname: context.pathname,
      formFingerprint,
    };
    const validatedIdentity = websiteMappingRecordSchema.pick({
      hostname: true,
      pathname: true,
      formFingerprint: true,
    }).parse(identity);

    return enqueueWrite(async () => {
      const current = await getAll();
      const existing = current.find(
        (record) =>
          record.hostname === validatedIdentity.hostname &&
          record.pathname === validatedIdentity.pathname &&
          record.formFingerprint === validatedIdentity.formFingerprint,
      );
      const mergedMappings = new Map(
        (existing?.mappings ?? []).map((mapping) => [mapping.fieldSignature, mapping]),
      );
      for (const mapping of mappings) {
        mergedMappings.set(mapping.fieldSignature, mapping);
      }

      const nextRecord = websiteMappingRecordSchema.parse({
        ...validatedIdentity,
        mappingVersion: existing ? existing.mappingVersion + 1 : 1,
        mappings: [...mergedMappings.values()],
        updatedAt: new Date().toISOString(),
      });
      const records = current.filter((record) => record !== existing);
      records.push(nextRecord);
      if (records.length > 250) {
        throw new Error("The website mapping limit has been reached.");
      }
      const nextStore = websiteMappingStoreSchema.parse({
        schemaVersion: WEBSITE_MAPPING_SCHEMA_VERSION,
        records,
      });
      await area.set({ [WEBSITE_MAPPING_STORAGE_KEY]: nextStore });
      return mappings.length;
    });
  }

  function deleteMappings(context: SiteMappingContext, formFingerprint: string): Promise<void> {
    return enqueueWrite(async () => {
      const current = await getAll();
      const records = current.filter(
        (record) =>
          record.hostname !== context.hostname ||
          record.pathname !== context.pathname ||
          record.formFingerprint !== formFingerprint,
      );
      await area.set({
        [WEBSITE_MAPPING_STORAGE_KEY]: {
          schemaVersion: WEBSITE_MAPPING_SCHEMA_VERSION,
          records,
        },
      });
    });
  }

  return { getApprovedMappings, saveApprovedMappings, deleteMappings };
}
