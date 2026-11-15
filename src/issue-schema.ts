import { Schema } from "firebase/ai";

/** Synthetic FieldProof issue proposal schema for GATE 2 structured-output tests. */
export const ISSUE_JSON_SCHEMA = Schema.object({
  properties: {
    title: Schema.string(),
    description: Schema.string(),
    category: Schema.string(),
    location: Schema.string(),
    blocker: Schema.boolean(),
    suggestedNextAction: Schema.string(),
    requiresHumanReview: Schema.boolean(),
  },
});

export const ISSUE_REQUIRED_FIELDS = [
  "title",
  "description",
  "category",
  "location",
  "blocker",
  "suggestedNextAction",
  "requiresHumanReview",
] as const;

export type IssueProposal = {
  title: string;
  description: string;
  category: string;
  location: string;
  blocker: boolean;
  suggestedNextAction: string;
  requiresHumanReview: boolean;
};

export interface IssueJsonValidation {
  parsed: boolean;
  schemaValid: boolean;
  missingFields: string[];
  typeErrors: string[];
  value: IssueProposal | null;
  note: string;
}

export function validateIssueJson(rawText: string): IssueJsonValidation {
  const note =
    "AI output is an unverified proposal only — never treat as confirmed field evidence.";

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawText);
  } catch {
    return {
      parsed: false,
      schemaValid: false,
      missingFields: [...ISSUE_REQUIRED_FIELDS],
      typeErrors: ["JSON.parse failed"],
      value: null,
      note,
    };
  }

  if (parsedUnknown === null || typeof parsedUnknown !== "object") {
    return {
      parsed: true,
      schemaValid: false,
      missingFields: [...ISSUE_REQUIRED_FIELDS],
      typeErrors: ["Root value is not an object"],
      value: null,
      note,
    };
  }

  const obj = parsedUnknown as Record<string, unknown>;
  const missingFields: string[] = [];
  const typeErrors: string[] = [];

  for (const field of ISSUE_REQUIRED_FIELDS) {
    if (!(field in obj) || obj[field] === undefined || obj[field] === null) {
      missingFields.push(field);
    }
  }

  const stringFields = [
    "title",
    "description",
    "category",
    "location",
    "suggestedNextAction",
  ] as const;
  for (const field of stringFields) {
    if (field in obj && obj[field] != null && typeof obj[field] !== "string") {
      typeErrors.push(`${field} must be string`);
    }
  }
  for (const field of ["blocker", "requiresHumanReview"] as const) {
    if (field in obj && obj[field] != null && typeof obj[field] !== "boolean") {
      typeErrors.push(`${field} must be boolean`);
    }
  }

  const schemaValid = missingFields.length === 0 && typeErrors.length === 0;

  return {
    parsed: true,
    schemaValid,
    missingFields,
    typeErrors,
    value: schemaValid
      ? {
          title: String(obj.title),
          description: String(obj.description),
          category: String(obj.category),
          location: String(obj.location),
          blocker: Boolean(obj.blocker),
          suggestedNextAction: String(obj.suggestedNextAction),
          requiresHumanReview: Boolean(obj.requiresHumanReview),
        }
      : null,
    note,
  };
}
