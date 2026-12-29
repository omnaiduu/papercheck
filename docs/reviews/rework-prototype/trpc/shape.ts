import { z } from "zod"
export const StoredShape = z.object({ name: z.string().min(1), sentence: z.string().min(1) })
