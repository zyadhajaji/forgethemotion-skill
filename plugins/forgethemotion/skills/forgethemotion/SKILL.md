---
name: forgethemotion
description: Build, vary and auto-improve animated marketing websites (landing pages, portfolios, business sites) with the Forge the Motion API. Use when the user asks to generate a website or landing page, make a new design variation of one, or improve the quality of a site made with Forge the Motion. Needs FTM_API_KEY.
---

# Forge the Motion

Forge the Motion turns a one-sentence brief into a complete animated website (art direction, generated images, optional scroll-driven video, accessible static HTML/CSS on a tested motion runtime). Runs happen on Forge the Motion's servers and are paid with the user's credits. You receive finished static files.

## Setup

- `FTM_API_KEY` must be set (an `sk-ftm-…` key the user creates at `<FTM_API_URL>/app#keys`). If it is missing, ask the user for it; never print it back.
- `FTM_API_URL` defaults to `https://forgethemotion.com`.
- Helper script (Node 18+, no dependencies): `node <this skill folder>/scripts/ftm.mjs <command>`. Every command prints JSON and sends idempotency keys on paid creates, so retrying is safe. Inside application code, prefer the official SDKs (`npm install forgethemotion`, `pip install forgethemotion`). HTTP reference: `<FTM_API_URL>/docs`.

## Workflow

1. **Understand the brief.** Ask at most one or two questions if the brief is vague: what the business is, the main action visitors should take, and any real facts (name, location, prices). Do not invent facts, reviews or statistics; Forge the Motion writes bracketed placeholders for proof it does not have.
2. **Estimate and confirm.** Run `estimate` with the planned options and tell the user the credit cost and their balance before spending:
   `node scripts/ftm.mjs estimate --tier fast --hero depth`
3. **Generate.** Prefer `--tier fast` for drafts (quickest, fewest credits). Use `smart` for a polished result and `max` only when the user asks for the best quality. Only use `--video` (scroll film) when the user wants it; it costs the most.
   `node scripts/ftm.mjs build --prompt "<the brief>" --tier fast --out site`
   `build` creates the site, waits for the job, downloads and unzips it into `--out`, and prints the job result. (Separate steps: `create`, `wait <jobId>`, `download <slug> <dir>`.)
4. **Report.** Give the user the live preview URL (`site.url`), where the files are, the credits spent and token usage (`usage`), and the list of `placeholders` they should fill in with real facts.
5. **Improve.** If the user wants higher quality or the result has issues, run `improve <slug> --passes 2`, then `download` again. It runs free checks and small fixes until the page passes.
6. **Variations.** For a different composition with the same brief and media (cheaper than a new site): `node scripts/ftm.mjs create --from <slug>` then `wait`.

## Options

| Flag | Values | Notes |
|---|---|---|
| `--tier` | `fast` (default), `smart`, `max` | Cost and quality |
| `--hero` | `depth` (default), `film`, `type`, `webgl` | `film` implies video |
| `--niche` | `restaurant`, `hospitality`, `beauty`, `fitness`, `health`, `legal`, `realestate`, `luxury`, `saas`, `fintech`, `creative`, `coach`, `trades`, `ecommerce`, `events`, `education` | Industry playbook; detected from the prompt if omitted |
| `--theme` | `auto`, `dark`, `light`, `cream`, `mono` | |
| `--style` | free text | A design direction, e.g. "Editorial minimal (Aesop, MUJI)" |
| `--video` | flag | Scroll-film video (expensive) |
| `--no-images` | flag | Typographic sites, cheapest |

## Rules

- Always show the estimate before a paid run, and stop if the balance is too low (tell the user how to top up at `<FTM_API_URL>/app#billing`).
- One run per account at a time: if a run is in progress (HTTP 429), wait for it.
- Do not edit files inside the downloaded `kit/` folder; it is the motion runtime the page depends on.
- Generated sites are static: host the downloaded folder anywhere (Netlify, Vercel, Cloudflare Pages, any web server).
