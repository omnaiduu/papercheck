/** What became of incoming emails, so that none is lost without a trace. No address, file name or text is kept. */
import type { EmailLog, EmailNote } from "../../shared/types"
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
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO emails (id, workflow_id, guest, run_id, reason, reply, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      e.id,
      e.workflowId,
      guest,
      e.runId ?? null,
      e.reason ?? null,
      e.answered ? "pending" : null,
      now()
    ),
    env.DB.prepare(
      `DELETE FROM emails WHERE guest IS ?1 AND rowid NOT IN
         (SELECT rowid FROM emails WHERE guest IS ?1 ORDER BY created_at DESC, rowid DESC LIMIT ?2)`
    ).bind(guest, guest ? KEEP.guest : KEEP.owner),
  ])
}
export const saveReply = (
  env: Env,
  id: string,
  status: string,
  attempts: number,
  response: string
) =>
  env.DB.prepare(
    "UPDATE emails SET reply = ?, attempts = ?, response = ? WHERE id = ?"
  )
    .bind(status, attempts, response, id)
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
  await env.DB.prepare(
    `INSERT INTO email_counts (reason, count, last_at) VALUES (?1, 1, ?2)
     ON CONFLICT (reason) DO UPDATE SET count = count + 1, last_at = ?2`
  )
    .bind(reason, now())
    .run()
}

interface NoteRow {
  id: string
  workflow_id: string
  name: string
  run_id: string | null
  reason: string | null
  reply: NonNullable<EmailNote["reply"]>["status"] | null
  attempts: number
  response: string | null
  created_at: string
}
export async function emailLog(
  env: Env,
  { owner, guest }: Viewer
): Promise<EmailLog> {
  if (!owner && !guest) return { emails: [], refused: [] }
  // The answer to papers that were taken is a delivery of their run
  const notes = await env.DB.prepare(
    `SELECT e.id, e.workflow_id, json_extract(w.definition, '$.name') AS name, e.run_id, e.reason,
       coalesce(d.status, e.reply) AS reply, coalesce(d.attempts, e.attempts) AS attempts,
       coalesce(d.response, e.response) AS response, e.created_at
     FROM emails e JOIN workflows w ON w.id = e.workflow_id
       LEFT JOIN deliveries d ON d.run_id = e.run_id AND d.action_id = '${REPLY}'
     WHERE e.guest IS ? ORDER BY e.created_at DESC, e.rowid DESC`
  )
    .bind(owner ? null : guest)
    .all<NoteRow>()
  const refused = owner
    ? (
        await env.DB.prepare(
          "SELECT reason, count, last_at AS lastAt FROM email_counts ORDER BY last_at DESC"
        ).all<EmailLog["refused"][number]>()
      ).results
    : []
  return {
    emails: notes.results.map((e) => ({
      id: e.id,
      workflowId: e.workflow_id,
      workflowName: e.name,
      at: e.created_at,
      runId: e.run_id,
      reason: e.reason,
      reply: e.reply && {
        status: e.reply,
        attempts: e.attempts,
        response: e.response,
      },
    })),
    refused,
  }
}
