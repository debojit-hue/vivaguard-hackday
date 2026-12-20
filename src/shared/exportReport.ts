import type { VivaDifficulty, VivaMode } from "./viva";

export interface ExportableTurn {
  question: string;
  line: number;
  answer: string;
  score: number;
  verdict: string;
  missed: string[];
  model_answer: string;
}

export interface VivaReportOptions {
  mode: VivaMode;
  subjectOrLanguage: string;
  difficulty: VivaDifficulty;
  turns: ExportableTurn[];
  overallLabel?: string;
}

export function formatVivaReportText(opts: VivaReportOptions): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toLocaleString();

  const avg =
    opts.turns.length > 0
      ? (opts.turns.reduce((acc, t) => acc + t.score, 0) / opts.turns.length).toFixed(1)
      : "0.0";
  const avgNum = Number(avg);
  const derivedVerdict = avgNum >= 7 ? "Pass" : avgNum >= 4.5 ? "Borderline" : "Fail";

  const lines: string[] = [
    "============================================================",
    "VivaGuard Session Report",
    "============================================================",
    `Mode:               ${opts.mode === "theory" ? "Theory Viva" : "Code Viva"}`,
    `${opts.mode === "theory" ? "Subject / Topic" : "Language"}:    ${opts.subjectOrLanguage}`,
    `Difficulty:         ${opts.difficulty === "strict" ? "Strict" : "Easy"}`,
    `Date/Time:          ${timeStr} (${dateStr})`,
    `Overall Average:    ${avg}/10 (${opts.overallLabel ?? derivedVerdict})`,
    "============================================================",
    "",
  ];

  opts.turns.forEach((turn, idx) => {
    const scopeLabel =
      opts.mode === "theory"
        ? `Topic: ${opts.subjectOrLanguage}`
        : `Targeted Line: ${turn.line}`;

    lines.push(`--- Q${idx + 1} (${scopeLabel}) ---`);
    lines.push(`Question:        ${turn.question}`);
    lines.push(`Your Answer:     ${turn.answer}`);
    lines.push(`Score & Verdict: ${turn.score}/10 — ${turn.verdict}`);
    lines.push("Missed Points:");
    if (turn.missed.length > 0) {
      for (const point of turn.missed) {
        lines.push(`  - ${point}`);
      }
    } else {
      lines.push("  - None noted.");
    }
    lines.push(`Model Answer:    ${turn.model_answer}`);
    lines.push("");
  });

  return lines.join("\n");
}

export function downloadVivaReportTxt(opts: VivaReportOptions): void {
  if (opts.turns.length === 0 || typeof window === "undefined") return;
  const content = formatVivaReportText(opts);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `vivaguard-report-${dateStamp}.txt`;

  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
