# Papercheck app

You describe a rule in plain English. The app turns it into a formula and shows what it understood, with worked examples. After you approve it, you send papers (PDF, JPG, PNG or WebP) and get **pass**, **problem** or **not sure**, with the reason.

The model reads values from the papers, matches item names and answers narrow yes/no questions. Code does the maths and decides.

Papers come in through the website, by email, or through `POST /workflows/{id}/run`. Results can go out as an email or a signed webhook.

## Run it on your computer

You need Node.js 22 or newer. No Cloudflare account is needed.

```bash
npm install
cp .dev.vars.example .dev.vars      # then choose your own OWNER_KEY
npm run dev                         # http://localhost:5173, keep it running
```

In a second terminal:

```bash
npm run db:local                    # creates the tables
npm run seed -- --key <OWNER_KEY>   # adds four demo workflows
```

Local runs do **not** use the real model. Saved answers stand in for it, and they know only the papers in `public/samples`. Any other paper comes back as "not sure".

## Test

```bash
npm test
npm run typecheck
npm run lint
```

`test/engine` covers the rules, `test/worker` the server and `test/web` the website. All of them run without the network.

## Deploy

Tried once, on 29 December 2026. Steps 1 to 4 worked; email (step 5) has not been set up.

1. In `cloudflare.config.ts`, set `PAGES_PER_DAY` and, for email, `EMAIL_DOMAIN`. Values in `.dev.vars` do not override these two.
2. Put `OWNER_KEY=...` in a file outside the repository and run `npm run deploy -- --secrets-file <file>`.
3. Create the tables: `npx cf d1 migrations apply <database id>`.
4. Load the demo: `npm run seed -- --url <address of the app> --key <OWNER_KEY>`.
5. For email, set up sending for the domain, turn on subaddressing, and route `check@<domain>` to this Worker. Workflow addresses look like `check+abc@<domain>`, so one rule serves all. Then add approved senders on the Settings page.

## Limits

- 10 files, 10 MB each and 20 pages a run. By default 40 pages a day for the whole app.
- One owner, with one key. There are no user accounts.
- A rule sees only the papers of one run and today's date. It cannot compare with earlier runs.
- An action can send an email or a webhook, or start another workflow. A chain stops after three runs.
- Not proven yet: accuracy on real photos and new papers, real email, and behaviour with many people at once.

## Where things are

`shared/` holds the formula engine, `worker/` the server, `src/` the website and `seed/` the demo data. [docs/CONTRACT.md](docs/CONTRACT.md) describes how the parts behave.
