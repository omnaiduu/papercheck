/**
 * The shape of a workflow and of what a run finds, written once. shared/types.ts takes its types from here,
 * shared/validate.ts and worker/chat.ts their checks, and worker/schema.ts what a stored row must look like.
 */
import { z } from "zod"
import type { Expr as ExprType, ValueExpr as ValueExprType } from "./types"

export const FieldType = z.enum(["text", "number", "money", "date", "boolean"])
export const Verdict = z.enum(["pass", "problem", "not_sure"])
export const ActionType = z.enum(["email", "webhook", "workflow"])

// ---------------------------------------------------------------- the formula
// Getters, because the operations sit inside each other. validate.ts says in plain words what is wrong with a formula.
const FieldRef = z.object({ field: z.string() })
/** Of the current row, inside every / some / count.where / sum.where. */
const ColRef = z.object({ col: z.string() })
const Ref = z.union([FieldRef, ColRef])
export const Tolerance = z.object({
  abs: z.number().optional(),
  pct: z.number().optional(),
})

const valueExpr = z.union([
  z.object({
    const: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
  }),
  FieldRef,
  ColRef,
  z.object({ today: z.literal(true) }),
  /** Whole days from the first date to the second. */
  z.object({
    get days() {
      return z.tuple([ValueExpr, ValueExpr])
    },
  }),
  z.object({
    get add() {
      return z.array(ValueExpr)
    },
  }),
  z.object({
    get sub() {
      return z.tuple([ValueExpr, ValueExpr])
    },
  }),
  z.object({
    get mul() {
      return z.array(ValueExpr)
    },
  }),
  z.object({
    get div() {
      return z.tuple([ValueExpr, ValueExpr])
    },
  }),
  z.object({
    get min() {
      return z.array(ValueExpr)
    },
  }),
  z.object({
    get max() {
      return z.array(ValueExpr)
    },
  }),
  z.object({
    get taken_off() {
      return ValueExpr
    },
  }),
  z.object({
    sum: z.object({
      table: z.string(),
      col: z.string(),
      get where() {
        return Expr.optional()
      },
    }),
  }),
  z.object({
    count: z.object({
      table: z.string(),
      get where() {
        return Expr.optional()
      },
    }),
  }),
  /** Column of the row(s) in another table that name the same item as the current row. Several rows: numbers are added. */
  z.object({ matched: z.object({ table: z.string(), col: z.string() }) }),
])

const expr = z.union([
  z.object({
    get and() {
      return z.array(Expr)
    },
  }),
  z.object({
    get or() {
      return z.array(Expr)
    },
  }),
  z.object({
    get not() {
      return Expr
    },
  }),
  /** If the first holds, the second must hold. */
  z.object({
    get if() {
      return z.tuple([Expr, Expr])
    },
  }),
  z.object({
    get eq() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get ne() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get lt() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get le() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get gt() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get ge() {
      return z.tuple([ValueExpr, ValueExpr])
    },
    allow: Tolerance.optional(),
  }),
  z.object({
    get in() {
      return z.tuple([ValueExpr, ValueExpr])
    },
  }),
  z.object({
    get contains() {
      return z.tuple([ValueExpr, ValueExpr])
    },
  }),
  z.object({ present: Ref }),
  z.object({ missing: Ref }),
  z.object({ is_true: Ref }),
  z.object({
    every: z.object({
      table: z.string(),
      get check() {
        return Expr
      },
    }),
  }),
  z.object({
    some: z.object({
      table: z.string(),
      get check() {
        return Expr
      },
    }),
  }),
  /** The current row names an item that is also in this table. */
  z.object({ has_match: z.object({ table: z.string() }) }),
  /** A narrow yes/no question for the model, for what no fixed operation can decide. Labelled as an AI opinion. */
  z.object({
    ask: z.object({
      id: z.string(),
      documents: z.array(z.string()),
      question: z.string(),
    }),
  }),
])

/** These two do not compile when a type in types.ts and its schema here differ. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
export const ValueExpr: z.ZodType<ValueExprType> =
  valueExpr satisfies z.ZodType<
    Same<z.infer<typeof valueExpr>, ValueExprType> extends never
      ? never
      : unknown
  >
export const Expr: z.ZodType<ExprType> = expr satisfies z.ZodType<
  Same<z.infer<typeof expr>, ExprType> extends never ? never : unknown
>

// ---------------------------------------------------------------- everything around it
/** What a person or a model must keep to when they write a rule. */
export const RULES = {
  text: z.string().refine((s) => s.trim() !== "", "must not be empty"),
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, "may only have small letters, digits and _"),
  column: z
    .string()
    .regex(/^[a-z]\w*$/i, "may only have letters, digits and _"),
  field: z
    .string()
    .regex(
      /^[a-z][a-z0-9_]*\.[a-z]\w*$/i,
      'must be written as "paper.name", such as "form.total"'
    ),
}
const NO_RULES: Record<keyof typeof RULES, z.ZodString> = {
  text: z.string(),
  key: z.string(),
  column: z.string(),
  field: z.string(),
}
const partsOf = ({ text, key, column, field }: typeof RULES) => {
  const DocumentKind = z.object({
    /** Short key used as the prefix of field names, such as "form" or "bill". Lowercase letters, digits, underscore. */
    key,
    label: text,
    /** How to recognise this paper. Used when nobody said which file is which. */
    description: z.string(),
  })
  const ScalarField = z.object({
    /** "<document key>.<name>", such as "form.start_date". */
    name: field,
    type: FieldType,
    description: text,
  })
  const TableField = z.object({
    name: field,
    type: z.literal("table"),
    description: text,
    columns: z
      .array(z.object({ name: column, type: FieldType, description: text }))
      .min(1, "needs at least one column"),
    /** The column that names the item. Needed when rows are matched with another paper. */
    itemColumn: z.string().optional(),
  })
  const Action = z.object({
    id: text,
    when: z.array(Verdict).min(1, "needs at least one answer to act on"),
    type: ActionType,
    /** Email address, https URL, or the id of another workflow that gets the same papers. */
    target: z.string(),
    /** Workflow only: what that workflow was called when this was saved. Set by the server. */
    name: z.string().optional(),
    /** Email only. May use {{workflow}}, {{verdict}}, {{reason}}, {{link}}. */
    subject: z.string().optional(),
    body: z.string().optional(),
  })
  const WorkflowDefinition = z.object({
    name: text,
    /** The rule in the person's own words, after the questions were answered. */
    sentence: text,
    documents: z.array(DocumentKind).min(1, "needs at least one paper"),
    fields: z.array(z.union([TableField, ScalarField])),
    formula: Expr,
    actions: z.array(Action),
  })
  return { DocumentKind, ScalarField, TableField, Action, WorkflowDefinition }
}
/** For what is stored, without the rules for writing: a rule that we add later must not lock away older workflows. */
export const {
  DocumentKind,
  ScalarField,
  TableField,
  Action,
  WorkflowDefinition,
} = partsOf(NO_RULES)
/** For what somebody has just written. The formula is checked by validate.ts, with clearer messages than Zod's. */
export const WrittenDefinition = partsOf(RULES).WorkflowDefinition.extend({
  formula: z.unknown(),
})

// ---------------------------------------------------------------- what a run finds
export const CellStatus = z.enum([
  "found",
  "missing",
  "unreadable",
  "ambiguous",
])
const reading = {
  status: CellStatus,
  /** Parsed value: number for number/money, YYYY-MM-DD for date. Null unless status is "found". */
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  /** The text exactly as printed, or null. */
  source: z.string().nullable(),
}
export const Cell = z.object({
  ...reading,
  page: z.number().optional(),
  /** Set when a person typed the value. The first reading stays in `original`. */
  correctedBy: z.literal("person").optional(),
  original: z.object(reading).optional(),
})
export const TableReading = z.object({
  rows: z.array(z.record(z.string(), Cell)),
  /** False when a row of this table may be hidden, on a page that could not be read, or read twice. An incomplete table can never prove that something is absent. */
  complete: z.boolean(),
  note: z.string().optional(),
})
export const Readings = z.object({
  /** Keys are field names. A document that was not sent has every field missing and is listed in missingDocuments. */
  cells: z.record(z.string(), Cell),
  tables: z.record(z.string(), TableReading),
  missingDocuments: z.array(z.string()),
})
/** Rows of one table joined to rows of another. Row numbers start at 0. */
export const MatchSet = z.object({
  from: z.string(),
  to: z.string(),
  pairs: z.array(
    z.object({ from: z.number(), to: z.array(z.number()), sure: z.boolean() })
  ),
})
export const AskAnswer = z.object({
  id: z.string(),
  answer: z.enum(["yes", "no", "not_sure"]),
  reason: z.string(),
  evidence: z.string(),
})
export const Finding = z.object({
  verdict: Verdict,
  /** One plain sentence, such as "Cement bag: billed 100, delivered 90." */
  text: z.string(),
  /** Field names or "table[row].col" that led to it. */
  refs: z.array(z.string()),
  opinion: z.boolean().optional(),
})
export const Evaluation = z.object({
  verdict: Verdict,
  reason: z.string(),
  findings: z.array(Finding),
})
export const Review = z.object({
  verdict: Verdict,
  note: z.string(),
  at: z.string(),
})
/** Code finds the kind of failure. The model only puts it into words. */
export const FailureKind = z.enum([
  "none",
  "reading",
  "matching",
  "rule",
  "judgement",
  "unreadable",
  "missing_document",
  "system",
])
export const Explanation = z.object({
  kind: FailureKind,
  summary: z.string(),
  suggestion: z.string(),
})
