# papercheck

Checks papers of any kind against rules written in plain English. The app is in `app/`
(TypeScript, Cloudflare Workers). `eval/` holds the model tests (Python).

## Run and check

All commands run in `app/`. Node.js 22 or newer.

```bash
npm ci
npm run check      # build, types, lint, all tests. Must pass before a change is done
npm run dev        # http://localhost:5173. Copy .dev.vars.example to .dev.vars first
npm run db:local   # creates the local tables, then: npm run seed -- --key <OWNER_KEY>
npx vitest run test/engine   # one part only; also test/worker, test/web
```

- On a new checkout run `npx cf build` once before `npx tsc -b`: it writes the types of the bindings.
- Local runs use saved answers instead of the real model, and only know the papers in `public/samples`.
- A failing property test prints the smallest failing case. `SEED=1 npx vitest run properties` tries other cases.

## Rules

1. **AI reads, code decides.** The model reads values, matches names and answers narrow yes/no questions.
   Code does the maths and gives `pass`, `problem` or `not_sure`.
2. **Never a wrong pass.** When something is hidden, unclear, missing or odd, the answer is `not_sure`.
3. **Visitors are private from each other.** One person's papers and results are never shown to another.
   Run `test/worker/privacy`, `attacks` and `guests` after touching queries or routes, and do not edit them
   to make a change pass.
4. **The repo is public.** No keys, no real papers, no personal data, in files or commit messages.
5. **Ask first** before spending money, calling the real model, deploying, touching live data or publishing.
6. **Failing test first** for a change of behaviour, and update `app/docs/CONTRACT.md`. Never weaken,
   skip or delete a test to get green.

## Where things are

| Path | What |
|---|---|
| `app/docs/CONTRACT.md` | What the app must do. Read it first |
| `app/shared/` | The rules: types, `engine.ts` (decides), validation, reading printed values |
| `app/worker/` | Server: tRPC and Hono routes, model calls, reading papers, database (Drizzle, `orm.ts`), email, limits |
| `app/src/` | Website (React, TanStack Router and Query) |
| `app/test/` | `engine`, `worker`, `web` |
| `app/migrations/`, `app/seed/` | Database tables and demo workflows |
| `docs/HANDOFF.md` | Where things stand and what comes next |
| `docs/ENGINEERING_LOG.md` | What was done and why. The end has the latest |

## Library guides

Some packages ship guides that fit the installed version, the router most of all. In `app/`:

```bash
npx @tanstack/intent@0.5.7 list
npx @tanstack/intent@0.5.7 load @tanstack/router-core#<skill from the list>
```
