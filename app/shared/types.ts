/** The one source of truth for every shape shared by the engine, the Worker and the website. */

// ---------------------------------------------------------------- workflow
export type FieldType = "text" | "number" | "money" | "date" | "boolean"
export interface DocumentKind {
  /** Short key used as the prefix of field names, such as "form" or "bill". Lowercase letters, digits, underscore. */
  key: string
  label: string
  /** How to recognise this paper. Used when nobody said which file is which. */
  description: string
}
export interface ScalarField {
  /** "<document key>.<name>", such as "form.start_date". */
  name: string
  type: FieldType
  description: string
}
export interface TableField {
  name: string
  type: "table"
  description: string
  columns: { name: string; type: FieldType; description: string }[]
  /** The column that names the item. Needed when rows are matched with another paper. */
  itemColumn?: string
}
export type Field = ScalarField | TableField

/** Values. The answer of one operation is the input of the next. */
export type ValueExpr =
  | { const: string | number | boolean | string[] }
  | { field: string }
  | { col: string } // the current row, inside every / some / count.where / sum.where
  | { today: true }
  | { days: [ValueExpr, ValueExpr] } // whole days from the first date to the second
  | { add: ValueExpr[] }
  | { sub: [ValueExpr, ValueExpr] }
  | { mul: ValueExpr[] }
  | { div: [ValueExpr, ValueExpr] }
  | { min: ValueExpr[] }
  | { max: ValueExpr[] }
  | { sum: { table: string; col: string; where?: Expr } }
  | { count: { table: string; where?: Expr } }
  /** Column of the row(s) in another table that name the same item as the current row. Several rows: numbers are added. */
  | { matched: { table: string; col: string } }

export type Tolerance = { abs?: number; pct?: number }
export type CompareOp = "eq" | "ne" | "lt" | "le" | "gt" | "ge"

/** Conditions. True means the papers pass. */
export type Expr =
  | { and: Expr[] }
  | { or: Expr[] }
  | { not: Expr }
  | { if: [Expr, Expr] } // if the first holds, the second must hold
  | { eq: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { ne: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { lt: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { le: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { gt: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { ge: [ValueExpr, ValueExpr]; allow?: Tolerance }
  | { in: [ValueExpr, ValueExpr] }
  | { contains: [ValueExpr, ValueExpr] }
  | { present: { field: string } | { col: string } }
  | { missing: { field: string } | { col: string } }
  | { is_true: { field: string } | { col: string } }
  | { every: { table: string; check: Expr } }
  | { some: { table: string; check: Expr } }
  | { has_match: { table: string } } // the current row names an item that is also in this table
  /** A narrow yes/no question for the model, for what no fixed operation can decide. Labelled as an AI opinion. */
  | { ask: { id: string; documents: string[]; question: string } }

export type Verdict = "pass" | "problem" | "not_sure"

export type ActionType = "email" | "webhook" | "workflow"
export interface Action {
  id: string
  when: Verdict[]
  type: ActionType
  /** Email address, https URL, or the id of another workflow that gets the same papers. */
  target: string
  /** Workflow only: what that workflow was called when this was saved. Set by the server. */
  name?: string
  /** Email only. May use {{workflow}}, {{verdict}}, {{reason}}, {{link}}. */
  subject?: string
  body?: string
}

export interface WorkflowDefinition {
  name: string
  /** The rule in the person's own words, after the questions were answered. */
  sentence: string
  documents: DocumentKind[]
  fields: Field[]
  formula: Expr
  actions: Action[]
}
export type WorkflowStatus = "draft" | "live" | "paused"
/** Who made it, and what this person may do with it. */
export interface Made {
  madeBy: "owner" | "visitor"
  canEdit: boolean
  /** Things that visitors made are deleted then. */
  expiresAt: string | null
}
export interface Workflow extends Made {
  id: string
  /** Visitors may see it, with its runs of sample papers. */
  public: boolean
  status: WorkflowStatus
  version: number
  definition: WorkflowDefinition
  /** Written by code from the formula, never by the model. */
  explanation: string[]
  /** This person's own address for sending papers by email, or null. */
  emailAddress: string | null
  /** False when papers cannot come in by email on this server. */
  emailOn: boolean
  createdAt: string
  updatedAt: string
}
export interface WorkflowSummary extends Made {
  id: string
  public: boolean
  name: string
  sentence: string
  status: WorkflowStatus
  version: number
  updatedAt: string
  counts: Counts
}

// ---------------------------------------------------------------- readings
export type CellStatus = "found" | "missing" | "unreadable" | "ambiguous"
export interface Cell {
  status: CellStatus
  /** Parsed value: number for number/money, YYYY-MM-DD for date. Null unless status is "found". */
  value: string | number | boolean | null
  /** The text exactly as printed, or null. */
  source: string | null
  page?: number
  /** Set when a person typed the value. The first reading stays in `original`. */
  correctedBy?: "person"
  original?: { status: CellStatus; value: string | number | boolean | null; source: string | null }
}
export interface TableReading {
  rows: Record<string, Cell>[]
  /** False when a row of this table may be hidden, on a page that could not be read, or read twice. An incomplete table can never prove that something is absent. */
  complete: boolean
  note?: string
}
export interface Readings {
  /** Keys are field names. A document that was not sent has every field missing and is listed in missingDocuments. */
  cells: Record<string, Cell>
  tables: Record<string, TableReading>
  missingDocuments: string[]
}
/** Rows of one table joined to rows of another. Row numbers start at 0. */
export interface MatchSet {
  from: string
  to: string
  pairs: { from: number; to: number[]; sure: boolean }[]
}
export interface AskAnswer {
  id: string
  answer: "yes" | "no" | "not_sure"
  reason: string
  evidence: string
}
export interface EvaluationInput {
  readings: Readings
  matches: MatchSet[]
  answers: AskAnswer[]
  /** YYYY-MM-DD */
  today: string
}
export interface Finding {
  verdict: Verdict
  /** One plain sentence, such as "Cement bag: billed 100, delivered 90." */
  text: string
  /** Field names or "table[row].col" that led to it. */
  refs: string[]
  opinion?: boolean
}
export interface Evaluation {
  verdict: Verdict
  reason: string
  findings: Finding[]
}

// ---------------------------------------------------------------- runs
export type RunMode = "test" | "live"
/** "workflow": started by the action of another run. */
export type RunSource = "website" | "email" | "api" | "workflow"
export type RunStatus = "queued" | "running" | "done" | "failed"
export type StepKind = "prepare" | "sort" | "read" | "match" | "ask" | "decide" | "act"
export interface RunStep {
  seq: number
  kind: StepKind
  title: string
  status: "running" | "done" | "failed"
  ms: number | null
  detail: string | null
}
export interface RunFile {
  id: string
  name: string
  mime: string
  document: string | null
  pages: { url: string; page: number }[]
}
export interface Delivery {
  id: string
  type: ActionType
  target: string
  status: "pending" | "sent" | "failed" | "skipped_test"
  attempts: number
  response: string | null
  /** Webhooks only: the first 1,000 characters of what the address answered. Plain text from outside, for the owner. */
  reply: string | null
  updatedAt: string
}
export interface Review {
  verdict: Verdict
  note: string
  at: string
}
/** `madeBy` says who sent the papers. */
export interface RunSummary extends Made {
  id: string
  workflowId: string
  workflowName: string
  version: number
  mode: RunMode
  source: RunSource
  status: RunStatus
  verdict: Verdict | null
  reason: string | null
  /** Test runs only: the right answer a person gave. */
  expected: Verdict | null
  needsReview: boolean
  createdAt: string
  durationMs: number | null
}
export interface RunLink {
  id: string
  workflowId: string
  workflowName: string
}
export interface RunDetail extends RunSummary {
  definition: WorkflowDefinition
  /** YYYY-MM-DD: the day that the rule took for "today". */
  today: string
  files: RunFile[]
  steps: RunStep[]
  readings: Readings | null
  matches: MatchSet[]
  answers: AskAnswer[]
  evaluation: Evaluation | null
  deliveries: Delivery[]
  /** Runs linked by an action of type "workflow". Visitors get only links to runs they may see. */
  startedBy: RunLink | null
  started: RunLink[]
  review: Review | null
  error: string | null
  explanation: Explanation | null
}
/** Code finds the kind of failure. The model only puts it into words. */
export type FailureKind = "none" | "reading" | "matching" | "rule" | "judgement" | "unreadable" | "missing_document" | "system"
export interface Explanation {
  kind: FailureKind
  summary: string
  suggestion: string
}
export interface TestCase {
  id: string
  name: string
  expected: Verdict
  files: { id: string; name: string; document: string | null }[]
  lastRun: RunSummary | null
}

// ---------------------------------------------------------------- analytics
export interface Counts {
  total: number
  pass: number
  problem: number
  not_sure: number
  failed: number
}
export interface Analytics {
  live: Counts
  /** One entry per day, oldest first, with no gaps. */
  days: ({ day: string } & Counts)[]
  sources: Record<RunSource, number>
  averageMs: number | null
  waitingForReview: number
  topReasons: { text: string; count: number }[]
  tests: { total: number; right: number; wrong: number; unsure: number; failed: number; lastRunAt: string | null }
  /** The last 12 times that all tests were run together and have ended, oldest first. */
  testRounds: TestRound[]
}
export interface TestRound {
  at: string
  version: number
  right: number
  wrong: number
  unsure: number
  failed: number
}

// ---------------------------------------------------------------- chat
export interface ChatMessage {
  role: "user" | "assistant"
  content: string
}
/** Computed by the engine, for the person to approve. The browser does it: it takes longer than a request may. */
export interface WorkedExample {
  description: string
  verdict: Verdict
}
export interface ChatReply {
  message: string
  /** Set only when the rule is clear, uses known operations and passed validation. */
  draft: WorkflowDefinition | null
  explanation: string[]
}
export interface Session {
  owner: boolean
  /** Pages the app may still read today. Null for visitors, who are not told numbers. */
  pagesLeft: number | null
}
export interface EmailNote {
  id: string
  workflowId: string
  workflowName: string
  at: string
  /** The run, or null when the papers were refused for the `reason`. */
  runId: string | null
  reason: string | null
  /** How sending the answer went. Null when none is sent. */
  reply: Pick<Delivery, "status" | "attempts" | "response"> | null
}
export interface EmailLog {
  emails: EmailNote[]
  /** For the owner: emails that got no answer because nobody proved who sent them, or the sender is not approved. */
  refused: { reason: string; count: number; lastAt: string }[]
}
export interface ApiError {
  error: { code: string; message: string }
}
