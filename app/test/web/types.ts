/** Nothing here runs. `tsc -b` fails when one of these mistakes between website and server compiles again. */
import type { QueryClient } from "@tanstack/react-query"
import { runQuery } from "@/lib/queries"
import { client } from "@/lib/trpc"

export async function mistakes(cache: QueryClient) {
  // @ts-expect-error A status that does not exist
  await client.workflows.setStatus.mutate({ id: "x", status: "archived" })
  // @ts-expect-error A call that does not exist
  await client.workflows.rename.mutate({ id: "x" })
  // @ts-expect-error A rule that is not whole
  await client.workflows.create.mutate({ definition: { name: "x" } })
  const run = await client.runs.get.query({ id: "x" })
  // @ts-expect-error A field that the answer does not have
  void run.verdictText
  // @ts-expect-error The same for what is kept in the cache
  void cache.getQueryData(runQuery("x").queryKey)?.verdictText
  // @ts-expect-error A key written by hand refreshes nothing
  void cache.invalidateQueries({ queryKey: ["workflow", "x"] })
  // @ts-expect-error The globals of the server are not part of the website
  void process.env
}
