import type {
  VivaDifficulty,
  VivaGradeRequest,
  VivaGradeResponse,
  VivaHistoryTurn,
  VivaLanguage,
  VivaMode,
  VivaQuestionResponse,
  VivaRequest,
} from "../shared/viva";

export interface Env {
  ASSETS: Fetcher;
  AI: {
    run: (
      model: string,
      input: {
        messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
        temperature?: number;
        max_tokens?: number;
      }
    ) => Promise<{ response?: unknown } | string>;
  };
}

const MODEL_ID = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MAX_HISTORY_TURNS = 4;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function numberCodeLines(code: string): { numbered: string; totalLines: number } {
  const lines = code.replace(/\r\n/g, "\n").split("\n");
  const numbered = lines.map((line, idx) => `${idx + 1}: ${line}`).join("\n");
  return { numbered, totalLines: Math.max(1, lines.length) };
}

function trimHistory(history?: VivaHistoryTurn[]): VivaHistoryTurn[] {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
    question: String(turn.question ?? "").slice(0, 300),
    line: Number(turn.line) || 1,
    answer: String(turn.answer ?? "").slice(0, 300),
    score: Number(turn.score) || 0,
    verdict: String(turn.verdict ?? "").slice(0, 120),
  }));
}

function formatHistoryBlock(history: VivaHistoryTurn[]): string {
  if (history.length === 0) return "None yet.";
  return history
    .map(
      (h, i) =>
        `Turn ${i + 1} (Line ${h.line}): Q: ${h.question} | Student: ${h.answer} | Score: ${h.score}/10 (${h.verdict})`
    )
    .join("\n");
}

function stripMarkdownAndParseJson<T>(raw: string): T | null {
  if (typeof raw !== "string") {
    return null;
  }
  const withoutFences = raw
    .replace(/```(?:json)?\s*/gi, "")
    .replace(/```/g, "")
    .trim();

  const firstBrace = withoutFences.indexOf("{");
  const lastBrace = withoutFences.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const candidate = withoutFences.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate) as T;
  } catch {
    return null;
  }
}

async function runLlamaJson<T>(
  env: Env,
  systemPrompt: string,
  userPrompt: string
): Promise<T | null> {
  const aiResult = await env.AI.run(MODEL_ID, {
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.25,
    max_tokens: 512,
  });

  if (typeof aiResult === "object" && aiResult !== null && "response" in aiResult) {
    const resp = aiResult.response;
    if (typeof resp === "object" && resp !== null && !Array.isArray(resp)) {
      return resp as T;
    }
    const text = typeof resp === "string" ? resp : JSON.stringify(resp ?? aiResult);
    return stripMarkdownAndParseJson<T>(text);
  }

  const text = typeof aiResult === "string" ? aiResult : JSON.stringify(aiResult ?? "");
  return stripMarkdownAndParseJson<T>(text);
}

function getDifficultyInstruction(difficulty: VivaDifficulty): string {
  if (difficulty === "easy") {
    return [
      "Mode: EASY (Supportive Coach).",
      "Questions: Ask clear, foundational 'what does this line do?' or 'why is this line needed?' questions.",
      "Grading: Grade forgivingly. Reward core intuition even if formal terminology is omitted, and use encouraging verdicts (e.g., 'Good intuition', 'Solid start', 'Almost there').",
    ].join(" ");
  }
  return [
    "Mode: STRICT (Adversarial Examiner).",
    "Questions: Ask probing, high-bar questions targeting subtle edge cases, memory/pointer aliasing or undefined behavior, time/space complexity, concurrency/visibility, or SQL tie-breaking/NULL semantics.",
    "Grading: Grade harshly. Deduct points for vague answers, hand-waving, or missing exact technical terminology, and use blunt verdicts (e.g., 'Vague explanation', 'Missed edge case', 'Precise defense').",
  ].join(" ");
}

function normalizeLanguage(lang?: VivaLanguage): string {
  switch (lang) {
    case "python":
      return "Python";
    case "sql":
      return "SQL";
    case "java":
      return "Java";
    default:
      return "C";
  }
}

async function handleQuestion(
  env: Env,
  code: string,
  language: VivaLanguage,
  difficulty: VivaDifficulty,
  history: VivaHistoryTurn[]
): Promise<VivaQuestionResponse & { mismatch?: string }> {
  const { numbered, totalLines } = numberCodeLines(code);
  const langLabel = normalizeLanguage(language);

  const systemPrompt = [
    `You are VivaGuard, a timed ${langLabel} oral code-defense examiner.`,
    getDifficultyInstruction(difficulty),
    `First check if the submitted code is clearly written in a different language than ${langLabel}. If so, do NOT pretend it is ${langLabel}; instead respond ONLY with: {"mismatch": "This code appears to be <DetectedLanguage>, not ${langLabel}."}`,
    `Otherwise, pick one meaningful non-empty line between 1 and ${totalLines} and ask one concise oral question (max 2 sentences) grounded in that exact line.`,
    `Avoid repeating lines or questions already covered in recent history.`,
    `Respond ONLY with valid JSON matching: {"question": string, "line": number} or {"mismatch": string}`,
  ].join("\n");

  const userPrompt = [
    `Recent history:\n${formatHistoryBlock(history)}`,
    `\nNumbered ${langLabel} code (1..${totalLines}):\n${numbered}`,
  ].join("\n");

  const parsed = await runLlamaJson<Partial<VivaQuestionResponse> & { mismatch?: string }>(
    env,
    systemPrompt,
    userPrompt
  );

  if (typeof parsed?.mismatch === "string" && parsed.mismatch.trim().length > 0) {
    return { question: "", line: 1, mismatch: parsed.mismatch.trim() };
  }

  const fallbackLine = Math.min(totalLines, Math.max(1, Math.ceil(totalLines / 2)));
  const question =
    typeof parsed?.question === "string" && parsed.question.trim().length > 0
      ? parsed.question.trim()
      : `Explain the purpose and behavior of line ${fallbackLine} in this ${langLabel} snippet.`;
  const line = clampNumber(parsed?.line, 1, totalLines, fallbackLine);

  return { question, line };
}

async function handleGrade(
  env: Env,
  req: VivaGradeRequest,
  language: VivaLanguage,
  difficulty: VivaDifficulty,
  history: VivaHistoryTurn[]
): Promise<VivaGradeResponse> {
  const { numbered, totalLines } = numberCodeLines(req.code ?? "");
  const langLabel = normalizeLanguage(language);
  const askedLine = clampNumber(req.line, 1, totalLines, 1);
  const studentAnswer = req.answer.trim() || "No answer provided before timeout.";
  const isTimeoutOrBlank =
    studentAnswer.toLowerCase().includes("no answer provided before timeout") ||
    studentAnswer.toLowerCase().includes("don't know");

  const systemPrompt = [
    `You are VivaGuard, a timed ${langLabel} oral code-defense examiner grading a student's spoken/typed answer.`,
    getDifficultyInstruction(difficulty),
    `Evaluate the student's answer against the code and the asked line (${askedLine}).`,
    `If the student timed out, gave no answer, or said "I don't know", score 0 and explain clearly what was expected.`,
    `Also generate the next follow-up question on a different line between 1 and ${totalLines}.`,
    `Respond ONLY with valid JSON matching:`,
    `{"score": number (integer 0-10), "verdict": string (2-5 words), "missed": string[] (1-3 concise bullet points), "model_answer": string (exactly 2 concise sentences), "next_question": string, "next_line": number (integer 1..${totalLines})}`,
  ].join("\n");

  const userPrompt = [
    `Recent history:\n${formatHistoryBlock(history)}`,
    `\nNumbered ${langLabel} code (1..${totalLines}):\n${numbered}`,
    `\nAsked line: ${askedLine}`,
    `Question: ${req.question}`,
    `Student answer: ${studentAnswer}`,
  ].join("\n");

  const parsed = await runLlamaJson<Partial<VivaGradeResponse>>(env, systemPrompt, userPrompt);

  const score = isTimeoutOrBlank
    ? 0
    : clampNumber(parsed?.score, 0, 10, 5);
  const verdict =
    typeof parsed?.verdict === "string" && parsed.verdict.trim().length > 0
      ? parsed.verdict.trim()
      : isTimeoutOrBlank
      ? "Timed out — 0/10"
      : score >= 7
      ? "Solid defense"
      : score >= 4
      ? "Partial understanding"
      : "Needs review";

  const missed = Array.isArray(parsed?.missed)
    ? parsed.missed
        .map((item) => String(item).trim())
        .filter(Boolean)
        .slice(0, 4)
    : ["Review the exact semantics and edge cases on the highlighted line."];

  const model_answer =
    typeof parsed?.model_answer === "string" && parsed.model_answer.trim().length > 0
      ? parsed.model_answer.trim()
      : `Line ${askedLine} directly controls the execution state of this ${langLabel} routine. A strong defense explains both its immediate effect and what edge cases it guards against.`;

  const fallbackNextLine = askedLine < totalLines ? askedLine + 1 : 1;
  const next_line = clampNumber(parsed?.next_line, 1, totalLines, fallbackNextLine);
  const next_question =
    typeof parsed?.next_question === "string" && parsed.next_question.trim().length > 0
      ? parsed.next_question.trim()
      : `Walk through what happens on line ${next_line} and what could go wrong if inputs are unexpected.`;

  return {
    score,
    verdict,
    missed,
    model_answer,
    next_question,
    next_line,
  };
}

function getTheoryDifficultyInstruction(difficulty: VivaDifficulty): string {
  if (difficulty === "easy") {
    return [
      "Mode: EASY (Supportive College Examiner).",
      "Questions: Focus on core concepts, clear definitions, and fundamental 'what/why' questions.",
      "Grading: Grade forgivingly when the student grasps the core intuition, with encouraging verdicts.",
    ].join(" ");
  }
  return [
    "Mode: STRICT (Adversarial College Examiner).",
    "Questions: Ask sharper 'why/how' questions, technical comparisons (e.g., malloc vs calloc, B-tree vs hash index), internal mechanics, and subtle edge cases.",
    "Grading: Grade harshly. Deduct points for vague explanations or missing exact technical terminology.",
  ].join(" ");
}

async function handleTheoryQuestion(
  env: Env,
  topic: string,
  notes: string,
  difficulty: VivaDifficulty,
  history: VivaHistoryTurn[]
): Promise<VivaQuestionResponse> {
  const systemPrompt = [
    "You are VivaGuard, a college computer science oral viva examiner.",
    getTheoryDifficultyInstruction(difficulty),
    "Ask one crisp, conceptual viva question (max 2 sentences): definitions, comparisons, 'why/how' reasoning, or edge cases. Do NOT reference code line numbers.",
    "Avoid repeating questions already covered in recent history.",
    'Respond ONLY with valid JSON matching: {"question": string, "line": 1}',
  ].join("\n");

  const userPrompt = [
    `Topic: ${topic || "General CS"}`,
    notes ? `\nSyllabus / Lecture Notes:\n${notes.slice(0, 2500)}` : "",
    `\nRecent history:\n${formatHistoryBlock(history)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const parsed = await runLlamaJson<Partial<VivaQuestionResponse>>(env, systemPrompt, userPrompt);
  const question =
    typeof parsed?.question === "string" && parsed.question.trim().length > 0
      ? parsed.question.trim()
      : `Explain the core concept and practical trade-offs of ${topic || "this topic"}.`;

  return { question, line: 1 };
}

async function handleTheoryGrade(
  env: Env,
  question: string,
  answer: string,
  topic: string,
  notes: string,
  difficulty: VivaDifficulty,
  history: VivaHistoryTurn[]
): Promise<VivaGradeResponse> {
  const studentAnswer = answer.trim() || "No answer provided before timeout.";
  const isTimeoutOrBlank =
    studentAnswer.toLowerCase().includes("no answer provided before timeout") ||
    studentAnswer.toLowerCase().includes("don't know");

  const systemPrompt = [
    "You are VivaGuard, a college computer science oral viva examiner grading a student's spoken/typed answer.",
    getTheoryDifficultyInstruction(difficulty),
    "Evaluate the student's answer against the question, topic, and any provided notes.",
    'If the student timed out, gave no answer, or said "I don\'t know", score 0 and explain clearly what was expected.',
    "Also generate one crisp follow-up theory question (no code line numbers).",
    "Respond ONLY with valid JSON matching:",
    '{"score": number (integer 0-10), "verdict": string (2-5 words), "missed": string[] (1-3 concise bullet points), "model_answer": string (exactly 2 concise sentences), "next_question": string, "next_line": 1}',
  ].join("\n");

  const userPrompt = [
    `Topic: ${topic || "General CS"}`,
    notes ? `\nSyllabus / Lecture Notes:\n${notes.slice(0, 2500)}` : "",
    `\nRecent history:\n${formatHistoryBlock(history)}`,
    `\nQuestion: ${question}`,
    `Student answer: ${studentAnswer}`,
  ]
    .filter(Boolean)
    .join("\n");

  const parsed = await runLlamaJson<Partial<VivaGradeResponse>>(env, systemPrompt, userPrompt);

  const score = isTimeoutOrBlank ? 0 : clampNumber(parsed?.score, 0, 10, 5);
  const verdict =
    typeof parsed?.verdict === "string" && parsed.verdict.trim().length > 0
      ? parsed.verdict.trim()
      : isTimeoutOrBlank
      ? "Timed out — 0/10"
      : score >= 7
      ? "Solid defense"
      : score >= 4
      ? "Partial understanding"
      : "Needs review";

  const missed = Array.isArray(parsed?.missed)
    ? parsed.missed
        .map((item) => String(item).trim())
        .filter(Boolean)
        .slice(0, 4)
    : ["Review the core definition, mechanism, and edge cases for this concept."];

  const model_answer =
    typeof parsed?.model_answer === "string" && parsed.model_answer.trim().length > 0
      ? parsed.model_answer.trim()
      : `A complete answer defines ${topic || "the concept"} accurately and explains how it behaves under edge cases. Focusing on the underlying mechanism makes oral defenses much stronger.`;

  const next_question =
    typeof parsed?.next_question === "string" && parsed.next_question.trim().length > 0
      ? parsed.next_question.trim()
      : `What is a common pitfall or trade-off associated with ${topic || "this concept"}?`;

  return {
    score,
    verdict,
    missed,
    model_answer,
    next_question,
    next_line: 1,
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/viva") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
      }

      let body: Partial<VivaRequest>;
      try {
        body = (await request.json()) as Partial<VivaRequest>;
      } catch {
        return jsonResponse({ error: "Invalid JSON body." }, 400);
      }

      const mode: VivaMode = body.mode === "theory" ? "theory" : "code";
      const difficulty: VivaDifficulty = body.difficulty === "easy" ? "easy" : "strict";
      const history = trimHistory(body.history);

      if (mode === "theory") {
        const topic = typeof body.topic === "string" ? body.topic.trim() : "";
        const notes = typeof body.notes === "string" ? body.notes.trim() : "";
        if (!topic && !notes) {
          return jsonResponse(
            { error: "Provide a topic or lecture notes for Theory Viva." },
            400
          );
        }

        if (body.action === "question") {
          try {
            const response = await handleTheoryQuestion(env, topic, notes, difficulty, history);
            return jsonResponse(response, 200);
          } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to generate theory question.";
            return jsonResponse({ error: message }, 500);
          }
        }

        if (body.action === "grade") {
          if (typeof body.question !== "string" || body.question.trim().length === 0) {
            return jsonResponse({ error: "Field 'question' is required for action 'grade'." }, 400);
          }
          if (typeof body.answer !== "string") {
            return jsonResponse({ error: "Field 'answer' must be a string for action 'grade'." }, 400);
          }
          try {
            const response = await handleTheoryGrade(
              env,
              body.question,
              body.answer,
              topic,
              notes,
              difficulty,
              history
            );
            return jsonResponse(response, 200);
          } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to grade theory answer.";
            return jsonResponse({ error: message }, 500);
          }
        }

        return jsonResponse({ error: "Invalid action. Expected 'question' or 'grade'." }, 400);
      }

      if (!body || typeof body.code !== "string" || body.code.trim().length === 0) {
        return jsonResponse({ error: "Field 'code' must be a non-empty string." }, 400);
      }

      const language: VivaLanguage =
        body.language === "python" || body.language === "sql" || body.language === "java"
          ? body.language
          : "c";

      if (body.action === "question") {
        try {
          const response = await handleQuestion(env, body.code, language, difficulty, history);
          if (response.mismatch) {
            return jsonResponse({ error: response.mismatch, mismatch: response.mismatch }, 400);
          }
          return jsonResponse({ question: response.question, line: response.line }, 200);
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to generate question.";
          return jsonResponse({ error: message }, 500);
        }
      }

      if (body.action === "grade") {
        if (typeof body.question !== "string" || body.question.trim().length === 0) {
          return jsonResponse({ error: "Field 'question' is required for action 'grade'." }, 400);
        }
        if (typeof body.answer !== "string") {
          return jsonResponse({ error: "Field 'answer' must be a string for action 'grade'." }, 400);
        }

        const gradeReq: VivaGradeRequest = {
          action: "grade",
          code: body.code,
          language,
          difficulty,
          question: body.question,
          line: typeof body.line === "number" ? body.line : 1,
          answer: body.answer,
          history,
        };

        try {
          const response = await handleGrade(env, gradeReq, language, difficulty, history);
          return jsonResponse(response, 200);
        } catch (err) {
          const message = err instanceof Error ? err.message : "Failed to grade answer.";
          return jsonResponse({ error: message }, 500);
        }
      }

      return jsonResponse({ error: "Invalid action. Expected 'question' or 'grade'." }, 400);
    }

    return env.ASSETS.fetch(request);
  },
};
