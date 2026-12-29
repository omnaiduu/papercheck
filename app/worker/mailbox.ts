/** What became of incoming emails, so that none is lost without a trace. No address, file name or text is kept. */
import { and, desc, eq, sql } from "drizzle-orm"
import { isValue, orm, statement } from "./orm"
import { deliveries, email_counts, emails, workflows } from "./schema"
import type { EmailLog, EmailNote } from "../shared/types"
import { MAX_TRIES } from "./actions"
import type { Viewer } from "./auth"
import { now } from "./db"
import type { Refusal } from "./errors"
import { REPLY } from "./intake"

/** For the owner, and for each guest. */
const KEEP = { owner: 50, guest: 10 }

/** The reply to an email whose papers were refused. */
export interface Answer {
  id: string
  to: string
  subject: string
  text: string
}
export const mayRetryReply = (tries: number) => tries < MAX_TRIES

export async function noteEmail(
  env: Env,
  e: {
    id: string
    workflowId: string
    guest?: string | null
    runId?: string
    reason?: string
    /** An answer will be sent. */
    answered?: boolean
  }
): Promise<void> {
  const guest = e.guest ?? null
  const db = orm(env)
  await db.batch([
    db.insert(emails).values({
      id: e.id,
      workflow_id: e.workflowId,
      guest,
      run_id: e.runId ?? null,
      reason: e.reason ?? null,
      reply: e.answered ? "pending" : null,
      created_at: now(),
    }),
    statement(
      env,
      sql`DELETE FROM ${emails} WHERE guest IS ${guest} AND rowid NOT IN
        (SELECT rowid FROM ${emails} WHERE guest IS ${guest} ORDER BY created_at DESC, rowid DESC LIMIT ${guest ? KEEP.guest : KEEP.owner})`
    ),
  ])
}
export const saveReply = (
  env: Env,
  id: string,
  status: NonNullable<typeof emails.$inferSelect.reply>,
  attempts: number,
  response: string
) =>
  orm(env)
    .update(emails)
    .set({ reply: status, attempts, response })
    .where(eq(emails.id, id))
    .run()

/** The message to the sender may name a file. The note does not. */
const WITHOUT_NAMES: Record<string, string> = {
  no_files: "No paper was found in the email. Attach a PDF or a photo.",
  too_large: "A file was larger than 10 MB.",
  wrong_type: "A file was not a PDF, JPG, PNG or WebP. Send it as PDF or JPG.",
  heic: "A photo was in the HEIC format. Send it as JPG or PDF.",
  outlook: "Outlook packed the papers into winmail.dat. Send them as PDF.",
}
export const reasonOf = ({
  code,
  message,
}: Pick<Refusal, "code" | "message">) => WITHOUT_NAMES[code] ?? message

/** Emails that nobody answers only count, so that strangers cannot fill the list. */
export async function countRefused(env: Env, reason: string): Promise<void> {
  const at = now()
  await orm(env)
    .insert(email_counts)
    .values({ reason, count: 1, last_at: at })
    .onConflictDoUpdate({
      target: email_counts.reason,
      set: { count: sql`${email_counts.count} + 1`, last_at: at },
    })
    .run()
}

export async function emailLog(
  env: Env,
  { owner, guest }: Viewer
): Promise<EmailLog> {
  if (!owner && !guest) return { emails: [], refused: [] }
  const db = orm(env)
  // The answer to papers that were taken is a delivery of their run
  const notes = await db
    .select({
      id: emails.id,
      workflowId: emails.workflow_id,
      // One broken rule must not hide the whole list
      workflowName: sql<string>`CASE WHEN json_valid(${workflows.definition}) THEN json_extract(${workflows.definition}, '$.name') END`,
      at: emails.created_at,
      runId: emails.run_id,
      reason: emails.reason,
      status: sql<
        NonNullable<EmailNote["reply"]>["status"] | null
      >`coalesce(${deliveries.status}, ${emails.reply})`,
      attempts: sql<number>`coalesce(${deliveries.attempts}, ${emails.attempts})`,
      response: sql<
        string | null
      >`coalesce(${deliveries.response}, ${emails.response})`,
    })
    .from(emails)
    .innerJoin(workflows, eq(workflows.id, emails.workflow_id))
    .leftJoin(
      deliveries,
      and(eq(deliveries.run_id, emails.run_id), eq(deliveries.action_id, REPLY))
    )
    .where(isValue(emails.guest, owner ? null : guest))
    .orderBy(desc(emails.created_at), sql`${emails}.rowid DESC`)
    .all()
  const refused = owner
    ? await db
        .select({
          reason: email_counts.reason,
          count: email_counts.count,
          lastAt: email_counts.last_at,
        })
        .from(email_counts)
        .orderBy(desc(email_counts.last_at))
        .all()
    : []
  return {
    emails: notes.map(({ status, attempts, response, ...note }) => ({
      ...note,
      reply: status && { status, attempts, response },
    })),
    refused,
  }
}
