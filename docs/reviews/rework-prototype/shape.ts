import { z } from "zod"
import type * as T from "../shared/types"
const pair = <S extends z.ZodType>(s: S) => z.tuple([s, s])
const FieldType = z.enum(["text", "number", "money", "date", "boolean"])
const Verdict = z.enum(["pass", "problem", "not_sure"])
const Ref = z.union([z.strictObject({ field: z.string() }), z.strictObject({ col: z.string() })])
const Tolerance = z.strictObject({ abs: z.number().min(0).optional(), pct: z.number().min(0).optional() })
const Value: z.ZodType<T.ValueExpr> = z.lazy(() => z.union([
  z.strictObject({ const: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]) }),
  z.strictObject({ field: z.string() }), z.strictObject({ col: z.string() }), z.strictObject({ today: z.literal(true) }),
  z.strictObject({ days: pair(Value) }), z.strictObject({ add: z.array(Value) }), z.strictObject({ sub: pair(Value) }), z.strictObject({ mul: z.array(Value) }),
  z.strictObject({ div: pair(Value) }), z.strictObject({ min: z.array(Value) }), z.strictObject({ max: z.array(Value) }),
  z.strictObject({ sum: z.strictObject({ table: z.string(), col: z.string(), where: Expr.optional() }) }),
  z.strictObject({ count: z.strictObject({ table: z.string(), where: Expr.optional() }) }),
  z.strictObject({ matched: z.strictObject({ table: z.string(), col: z.string() }) }),
]))
const allow = Tolerance.optional()
export const Expr: z.ZodType<T.Expr> = z.lazy(() => z.union([
  z.strictObject({ and: z.array(Expr) }), z.strictObject({ or: z.array(Expr) }), z.strictObject({ not: Expr }), z.strictObject({ if: pair(Expr) }),
  z.strictObject({ eq: pair(Value), allow }), z.strictObject({ ne: pair(Value), allow }), z.strictObject({ lt: pair(Value), allow }),
  z.strictObject({ le: pair(Value), allow }), z.strictObject({ gt: pair(Value), allow }), z.strictObject({ ge: pair(Value), allow }),
  z.strictObject({ in: pair(Value) }), z.strictObject({ contains: pair(Value) }), z.strictObject({ present: Ref }), z.strictObject({ missing: Ref }), z.strictObject({ is_true: Ref }),
  z.strictObject({ every: z.strictObject({ table: z.string(), check: Expr }) }), z.strictObject({ some: z.strictObject({ table: z.string(), check: Expr }) }),
  z.strictObject({ has_match: z.strictObject({ table: z.string() }) }),
  z.strictObject({ ask: z.strictObject({ id: z.string(), documents: z.array(z.string()).min(1), question: z.string() }) }),
]))
const Scalar = z.object({ name: z.string(), type: FieldType, description: z.string() })
export const Workflow = z.object({
  name: z.string(), sentence: z.string(),
  documents: z.array(z.object({ key: z.string(), label: z.string(), description: z.string() })).min(1),
  fields: z.array(z.union([z.object({ name: z.string(), type: z.literal("table"), description: z.string(), columns: z.array(Scalar).min(1), itemColumn: z.string().optional() }), Scalar])),
  formula: Expr,
  actions: z.array(z.object({ id: z.string(), when: z.array(Verdict).min(1), type: z.enum(["email", "webhook", "workflow"]), target: z.string(), name: z.string().optional(), subject: z.string().optional(), body: z.string().optional() })),
})
type Same<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false
export const both: [T.WorkflowDefinition] extends [z.infer<typeof Workflow>] ? ([z.infer<typeof Workflow>] extends [T.WorkflowDefinition] ? true : "zod wider") : "types wider" = true
export type S = Same<1, 1>
