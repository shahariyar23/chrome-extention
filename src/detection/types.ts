export type DetectedFieldMatchStatus = "unknown" | "unsupported";

export interface SelectOptionDescriptor {
  label: string;
  value: string;
}

export interface NormalizedFieldMetadata {
  label: string;
  name: string;
  id: string;
  placeholder: string;
  ariaLabel: string;
  sectionHeading: string;
  nearbyText: string;
  combinedText: string;
  tokens: string[];
}

export interface RepeatedSectionDescriptor {
  groupId: string;
  index: number;
  count: number;
}

export interface FieldDomContext {
  formRole: string;
  regionTag: string;
  regionRole: string;
  ancestorTags: string[];
}

export interface FormFieldDescriptor {
  key: string;
  elementTag: "input" | "textarea" | "select";
  inputType: string;
  name: string;
  id: string;
  placeholder: string;
  associatedLabel: string;
  ariaLabel: string;
  nearbyText: string;
  choiceValue?: string;
  required: boolean;
  currentValueStatus: "empty" | "set" | "not-applicable";
  selectOptions: SelectOptionDescriptor[];
  selectOptionsTruncated: boolean;
  parentSectionHeading: string;
  formIdentifier: string;
  domContext: FieldDomContext;
  normalized: NormalizedFieldMetadata;
  matchStatus: DetectedFieldMatchStatus;
  unsupportedReason?: string;
  repeatedSection?: RepeatedSectionDescriptor;
  dependentDropdown: boolean;
  dependentOnFieldKey?: string;
  dependentOptionTimeoutMs?: number;
  controlsDependentDropdowns: boolean;
}

export interface DetectionError {
  code: "FIELD_LIMIT_REACHED" | "FIELD_INSPECTION_FAILED";
  message: string;
}

export interface FormDetectionResult {
  scanId: string;
  fields: FormFieldDescriptor[];
  totalDetectedFields: number;
  requiredFields: number;
  matchedCandidateFields: number;
  unknownFields: number;
  unsupportedFields: number;
  matchingAvailable: false;
  detectionErrors: DetectionError[];
}
