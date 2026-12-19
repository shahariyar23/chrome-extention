import type { FormFieldDescriptor } from "../detection/types";

export function createFieldSignature(fields: FormFieldDescriptor[]): string {
  const identity = fields
    .map((field) => [
      field.elementTag,
      field.inputType,
      normalizeName(field.name),
      normalizeName(field.id),
      normalizeText(field.associatedLabel),
      normalizeText(field.parentSectionHeading),
      field.repeatedSection?.index ?? 0,
      field.choiceValue ?? "",
    ])
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return `field-v1-${hash(JSON.stringify(identity))}`;
}

export function createFormFingerprint(fields: FormFieldDescriptor[]): string {
  const identities = new Set(
    fields.map((field) =>
      JSON.stringify([
        field.elementTag,
        field.inputType,
        normalizeName(field.name),
        normalizeName(field.id),
      ]),
    ),
  );
  return `form-v1-${hash([...identities].sort().join("|"))}`;
}

export function createOptionSignature(label: string, value: string): string {
  return `option-v1-${hash(JSON.stringify([normalizeText(label), normalizeText(value)]))}`;
}

function normalizeName(value: string): string {
  return normalizeText(value)
    .replace(/\[\d+\]/gu, "[*]")
    .replace(/\b\d+\b/gu, "#");
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

function hash(value: string): string {
  let state = 0xcbf29ce484222325n;
  const mask = 0xffffffffffffffffn;
  for (let index = 0; index < value.length; index += 1) {
    state = ((state ^ BigInt(value.charCodeAt(index))) * 0x100000001b3n) & mask;
  }
  return state.toString(16).padStart(16, "0");
}
