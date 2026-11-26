# Forge the Motion Skill

Forge the Motion Skill lets your coding agent build, vary and auto-improve animated websites through the [Forge the Motion](https://forgethemotion.com) API. Give it a one-sentence brief and you get back a complete, cinematic, scroll-animated website: art direction, generated images, optional scroll-driven video, and accessible static HTML and CSS on a tested motion runtime.

## How it works

When you ask your agent for a website or landing page, it doesn't just start generating. First it makes sure it understands the brief, asking at most one or two questions about the business, the main action visitors should take, and any real facts. It never invents reviews or statistics; Forge the Motion leaves bracketed placeholders for proof it doesn't have.

Then it estimates the cost and shows you the credit price and your balance before spending anything. Once you agree, it generates the site, waits for the job, downloads and unzips the files, and reports the live preview URL, where the files are, what it cost, and which placeholders you should fill in.

From there you can improve the site (free checks and small fixes until the page passes) or create variations that keep the brief and media but change the composition.

Generation runs on Forge the Motion's servers and uses your account credits. The result is static files you can host anywhere: Netlify, Vercel, Cloudflare Pages or any web server.

## Installation

### 1. Get an API key

Create an API key in your Forge the Motion dashboard (API keys) and export it:

```bash
export FTM_API_KEY=sk-ftm-your_key_here
```

### 2. Claude Code (plugin marketplace)

```bash
/plugin marketplace add zyadhajaji/forgethemotion-skill
```

```bash
/plugin install forgethemotion@forgethemotion
```

### Codex, Cursor and other agents

Point your agent at `plugins/forgethemotion/skills/forgethemotion/SKILL.md`, or copy that folder into your agent's skills directory.

### Verify installation

Ask your agent something like "Build a landing page for a neighbourhood pasta bar in Leeds." It should show you a credit estimate before generating.

## What's inside

- `plugins/forgethemotion/skills/forgethemotion/SKILL.md`: when and how the agent uses the API.
- `plugins/forgethemotion/skills/forgethemotion/scripts/ftm.mjs`: a zero-dependency Node 18+ helper with `estimate`, `create`, `wait`, `download`, `improve` and `build` commands. Paid creates send idempotency keys, so retries are safe.
- `sdk/typescript`: the JavaScript and TypeScript SDK.
- `sdk/python`: the Python SDK.

This repository contains only the client. The generator runs on Forge the Motion's servers.

## Options

| Flag | Values | Notes |
|---|---|---|
| `--tier` | `fast` (default), `smart`, `max` | Cost and quality |
| `--hero` | `depth` (default), `film`, `type`, `webgl` | `film` implies video |
| `--niche` | `restaurant`, `hospitality`, `beauty`, `fitness`, `health`, `legal`, `realestate`, `luxury`, `saas`, `fintech`, `creative`, `coach`, `trades`, `ecommerce`, `events`, `education` | Detected from the brief if omitted |
| `--theme` | `auto`, `dark`, `light`, `cream`, `mono` | |
| `--style` | free text | A design direction |
| `--video` | flag | Scroll-film video (most expensive) |
| `--no-images` | flag | Typographic sites, cheapest |

## Philosophy

- **Estimate before you spend.** Every paid run is shown and confirmed first.
- **No invented facts.** Placeholders instead of fake proof.
- **Static and portable.** You own the files and host them anywhere.

## Pairs well with

- [forge-genome](https://github.com/zyadhajaji/forge-genome) for designing motion by hand
- [build-awwwards-quality-sites](https://github.com/zyadhajaji/build-awwwards-quality-sites)

API reference: https://forgethemotion.com/docs

## License

MIT License. See the [LICENSE](LICENSE) file for details.
