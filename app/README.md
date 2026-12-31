# Papercheck app

Online: https://papercheck.omnaidu.com

You make a rule in a chat, in plain English, with a few papers if you like. The AI asks and suggests, and code tries the rule on your papers. Nothing is saved until you click. Then you send papers (PDF, JPG, PNG or WebP) and get **pass**, **problem** or **not sure**, with the reason.

The model reads values from the papers, matches item names and answers narrow yes/no questions. Code does the maths and decides.

Papers come in through the website, by email, or through `POST /workflows/{id}/run`. Each workflow has a "Send papers" tab with all three. Results can go out as an email or a signed webhook.

## Visitors

Nobody needs a login to try it. A visitor can write a rule, save it, send papers to any workflow on the site, run tests and see the results. They can also get an email address and an API key of their own.

- Everyone sees the workflows that visitors make. Papers and results are only for the browser that sent them, and for the owner.
- Visitors' things are deleted after 24 hours, by a cron trigger every 15 minutes.
- Visitors cannot send emails or call webhooks. Results of papers they email in appear in the app, because Cloudflare's free plan only sends to verified addresses.
- What they may use in a day is set in `worker/limits.ts`. The whole app stops at the 10,000 free neurons of Workers AI, and visitors at 6,000 of them. Other apps in the same Cloudflare account use the same 10,000, and this app cannot see that.

The owner signs in with `OWNER_KEY` for settings, email replies, webhooks and private workflows.

## Run it on your computer

You need Node.js 22 or newer. No Cloudflare account is needed.

```bash
npm ci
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
npm run check      # build, types, lint and all tests
npm test           # the tests only
```

`test/engine` covers the rules, `test/worker` the server and `test/web` the website. All of them run without the network.

## Deploy

The app is online at https://papercheck.omnaidu.com, with email. That address and `papers.omnaidu.com` are set in `cloudflare.config.ts`: for your own copy, change `domains` and `EMAIL_DOMAIN` first. Later versions may bring new files in `migrations/`: apply them (step 3) before you deploy.

1. In `cloudflare.config.ts`, set `domains`, `PAGES_PER_DAY` and, for email, `EMAIL_DOMAIN`. Values in `.dev.vars` do not override these.
2. Put `OWNER_KEY=...` in a file outside the repository and run `npm run deploy -- --secrets-file <file>`.
3. Create the tables: `npx cf d1 migrations apply <database id>`.
4. Load the demo: `npm run seed -- --url <address of the app> --key <OWNER_KEY>`.
5. For email, set up sending for the domain, turn on subaddressing, and route `check@<domain>` to this Worker. Workflow addresses look like `check+abc@<domain>`, so one rule serves all. Then add approved senders on the Settings page. On the free plan, replies reach only addresses that are verified in Cloudflare under Email Routing. The Settings page lists the last emails and what became of the replies.

## Limits

- 10 files, 10 MB each and 20 pages a run. By default 40 pages a day for the whole app.
- One owner, with one key. There are no user accounts: a visitor who clears the cookies loses sight of their things.
- A rule sees only the papers of one run and today's date. It cannot compare with earlier runs.
- An action can send an email or a webhook, or start another workflow. A chain stops after three runs.
- Not proven yet: accuracy on real photos and new papers, email from programs other than Gmail, and behaviour with many people at once.

## Where things are

`shared/` holds the formula engine, `worker/` the server, `src/` the website and `seed/` the demo data. [docs/CONTRACT.md](docs/CONTRACT.md) describes how the parts behave.
