# VivaGuard

Timed, adversarial oral code-defense simulator (C, Python, SQL, Java) built for HackDay TIU.

## Stack

- **Frontend:** React, Vite, TypeScript, Tailwind CSS
- **Backend:** Cloudflare Workers (`ASSETS` + Workers AI `AI` binding with `@cf/meta/llama-3.3-70b-instruct-fp8-fast`)
- **Shared Contract:** Type-safe request/response types in [`src/shared/viva.ts`](src/shared/viva.ts)

## Features

- **Code & Line Highlights:** Line-numbered dark code editor with presets for C (Pointers Swap, Recursive Factorial, String Reversal), Python, SQL, and Java, plus live highlighting of the examiner's active 1-based line number.
- **Timed Oral Defense:** 30-second countdown per question, Easy/Strict examiner modes, "I don't know" fallback, 0–10 scoring, verdict, missed points, 2-sentence model answer, and running average badge.
- **Grounded Worker API:** `POST /api/viva` numbers code lines (`1: ...`) in the prompt, trims conversation history, strips markdown fences, safely parses JSON with fallback defaults, and clamps `score` (`0..10`) and `line` (`1..totalLines`).

## Local Development

```bash
npm install
npm run build
npx wrangler dev
```

## AI Assistance Disclosure

- Built with **Google Antigravity** and **Cloudflare Workers AI** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`).
