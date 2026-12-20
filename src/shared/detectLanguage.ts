import type { VivaLanguage } from "./viva";

const JAVA_CUES = [
  "public class ",
  "System.out.",
  "public static void main",
  "int[] ",
  "StringBuilder",
];

const C_CUES = ["#include", "printf(", "scanf(", "int main("];

const SQL_CUES = ["select ", "from ", "where ", "insert into", "create table"];

const PYTHON_CUES = ["def ", "print(", "elif ", "import "];

function countMatches(haystack: string, needles: string[]): number {
  let count = 0;
  for (const needle of needles) {
    if (haystack.includes(needle)) count++;
  }
  return count;
}

/**
 * Detects if a multi-line code snippet clearly belongs to a different language
 * than `selected`. Returns the detected language on a clear mismatch, or null.
 */
export function detectLanguageMismatch(
  code: string,
  selected: VivaLanguage
): VivaLanguage | null {
  const trimmed = code.trim();
  if (!trimmed) return null;

  const nonEmptyLines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length < 2 && trimmed.length < 40) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  const hasBracesOrSemicolons =
    trimmed.includes(";") || trimmed.includes("{") || trimmed.includes("}");

  const scores: Record<VivaLanguage, number> = {
    java: countMatches(trimmed, JAVA_CUES),
    c: countMatches(trimmed, C_CUES),
    sql: countMatches(lower, SQL_CUES) >= 2 ? countMatches(lower, SQL_CUES) : 0,
    python: hasBracesOrSemicolons ? 0 : countMatches(trimmed, PYTHON_CUES),
  };

  if (scores[selected] > 0) {
    return null;
  }

  let bestLang: VivaLanguage | null = null;
  let bestScore = 0;
  for (const lang of ["java", "c", "sql", "python"] as const) {
    if (lang === selected) continue;
    if (scores[lang] > bestScore) {
      bestScore = scores[lang];
      bestLang = lang;
    }
  }

  return bestScore > 0 ? bestLang : null;
}
