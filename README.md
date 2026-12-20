# VivaGuard

Timed, adversarial oral viva defense studio for code and theory exams, built for HackDay TIU.

**Live Demo:** https://vivaguard.debojit.workers.dev

## Stack
- **Frontend:** React, Vite, TypeScript, Tailwind CSS
- **Backend:** Cloudflare Workers (`ASSETS` + Workers AI binding with `@cf/meta/llama-3.3-70b-instruct-fp8-fast`)
- **Client APIs:** Web Speech API (Mic input & TTS question reader), `pdfjs-dist` (client-side PDF note extraction)
- **Shared Contract:** Type-safe request/response types in `src/shared/viva.ts`

## Features
- **Code Viva:** Line-numbered editor with VS Code-style syntax highlighting, rainbow brackets, presets for C, Python, SQL, and Java, targeted 1-based line highlighting, and automatic **language-mismatch detection**.
- **Theory Viva:** Conceptual oral exam mode covering Programming, DSA, DBMS & SQL, OS, Computer Networks, OOPs, and custom topics—with drag-and-drop **PDF / TXT / MD / CSV notes upload**.
- **Timed Oral Defense:** **60-second countdown** per question, Easy/Strict examiner modes, Text-to-Speech question reader, microphone voice input, "I don't know" fallback, 0–10 scoring, verdict, missed points, model answer, and running average badge.
- **Export & Themes:** One-click **Export Q&A (`.txt`)** report download and **Light/Dark theme toggle**.
- **Grounded Worker API:** `POST /api/viva` numbers code lines, trims conversation history, strips markdown fences, safely parses JSON with fallback defaults, and clamps score/line bounds.

## AI Assistance Disclosure
- **LLM / Inference:** Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) powers viva question generation, answer grading, and theory evaluation.
- **Coding & UI Polish:** Google Antigravity and Gemini assisted with frontend refactoring, syntax highlighting/rainbow brackets, Theory Viva UI, and documentation drafts.
- **Verification:** All changes were reviewed, tested locally (`npm run build`), deployed via Wrangler to `vivaguard.debojit.workers.dev`, and committed to `main`.

## Local Development
```bash
npm install
npm run build
npx wrangler dev