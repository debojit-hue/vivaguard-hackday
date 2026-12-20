import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Code2,
  HelpCircle,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Trophy,
  X,
} from "lucide-react";
import { LANGUAGE_LABELS, PRESET_SNIPPETS } from "./shared/snippets";
import { detectLanguageMismatch } from "./shared/detectLanguage";
import type {
  VivaDifficulty,
  VivaGradeResponse,
  VivaHistoryTurn,
  VivaLanguage,
  VivaQuestionResponse,
} from "./shared/viva";

const ROUND_SECONDS = 30;
const LANGUAGES: VivaLanguage[] = ["c", "python", "java", "sql"];

type VivaPhase = "idle" | "loading_question" | "answering" | "grading" | "graded";

interface SessionTurn extends VivaHistoryTurn {
  missed: string[];
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export default function App() {
  const defaultSnippet = PRESET_SNIPPETS[0];

  const [language, setLanguage] = useState<VivaLanguage>(defaultSnippet.language);
  const [selectedSnippetId, setSelectedSnippetId] = useState<string>(defaultSnippet.id);
  const [code, setCode] = useState<string>(defaultSnippet.code);
  const [difficulty, setDifficulty] = useState<VivaDifficulty>("strict");
  const [sessionLength, setSessionLength] = useState<3 | 5>(3);

  const [phase, setPhase] = useState<VivaPhase>("idle");
  const [currentQuestion, setCurrentQuestion] = useState<string>("");
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(ROUND_SECONDS);
  const [timedOutThisRound, setTimedOutThisRound] = useState<boolean>(false);
  const [answer, setAnswer] = useState<string>("");
  const [gradeResult, setGradeResult] = useState<VivaGradeResponse | null>(null);
  const [history, setHistory] = useState<SessionTurn[]>([]);
  const [showScorecard, setShowScorecard] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice input state
  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [interimTranscript, setInterimTranscript] = useState<string>("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const languageSnippets = useMemo(
    () => PRESET_SNIPPETS.filter((s) => s.language === language),
    [language]
  );

  const codeLines = useMemo(() => code.replace(/\r\n/g, "\n").split("\n"), [code]);

  const detectedMismatch = useMemo(
    () => detectLanguageMismatch(code, language),
    [code, language]
  );

  const runningAverage = useMemo(() => {
    if (history.length === 0) return null;
    const sum = history.reduce((acc, item) => acc + item.score, 0);
    return Number((sum / history.length).toFixed(1));
  }, [history]);

  const currentQuestionNumber = useMemo(() => {
    if (phase === "idle") return 0;
    if (phase === "graded") return Math.min(sessionLength, history.length);
    return Math.min(sessionLength, history.length + 1);
  }, [phase, history.length, sessionLength]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimTranscript("");
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  // Keep targeted line visible inside code editor
  useEffect(() => {
    if (activeLine === null || !textareaRef.current) return;
    const lineHeight = 24; // leading-6
    const targetTop = (activeLine - 1) * lineHeight;
    const editor = textareaRef.current;
    const viewTop = editor.scrollTop;
    const viewBottom = viewTop + editor.clientHeight - 48;
    if (targetTop < viewTop || targetTop > viewBottom) {
      editor.scrollTo({
        top: Math.max(0, targetTop - editor.clientHeight / 3),
        behavior: "smooth",
      });
    }
  }, [activeLine]);

  const toggleListening = () => {
    if (!speechSupported || phase !== "answering") return;
    if (isListening) {
      stopListening();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? "";
        if (res.isFinal) {
          finalChunk += text;
        } else {
          interimChunk += text;
        }
      }
      if (finalChunk.trim()) {
        setAnswer((prev) => {
          const trimmedPrev = prev.trimEnd();
          const trimmedChunk = finalChunk.trim();
          return trimmedPrev ? `${trimmedPrev} ${trimmedChunk}` : trimmedChunk;
        });
      }
      setInterimTranscript(interimChunk.trim());
    };

    recognition.onerror = () => {
      setIsListening(false);
      setInterimTranscript("");
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript("");
      recognitionRef.current = null;
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setIsListening(true);
    } catch {
      setIsListening(false);
      setInterimTranscript("");
    }
  };

  const syncScroll = () => {
    if (!textareaRef.current) return;
    const { scrollTop, scrollLeft } = textareaRef.current;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = scrollTop;
      backdropRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  function resetSession() {
    stopListening();
    setPhase("idle");
    setCurrentQuestion("");
    setActiveLine(null);
    setSecondsLeft(ROUND_SECONDS);
    setTimedOutThisRound(false);
    setAnswer("");
    setGradeResult(null);
    setHistory([]);
    setShowScorecard(false);
    setErrorMsg(null);
  }

  const handleLanguageChange = (nextLang: VivaLanguage) => {
    setLanguage(nextLang);
    const first = PRESET_SNIPPETS.find((s) => s.language === nextLang);
    if (first) {
      setSelectedSnippetId(first.id);
      setCode(first.code);
      resetSession();
    }
  };

  const handleSnippetSelect = (snippetId: string) => {
    const found = PRESET_SNIPPETS.find((s) => s.id === snippetId);
    if (!found) return;
    setSelectedSnippetId(found.id);
    setCode(found.code);
    resetSession();
  };

  const switchToDetectedLanguage = (targetLang: VivaLanguage) => {
    setLanguage(targetLang);
    setSelectedSnippetId("");
    setErrorMsg(null);
  };

  const startViva = async () => {
    if (!code.trim()) {
      setErrorMsg("Enter or select a code snippet before starting.");
      return;
    }
    if (detectedMismatch) {
      return;
    }
    stopListening();
    setErrorMsg(null);
    setGradeResult(null);
    setHistory([]);
    setShowScorecard(false);
    setTimedOutThisRound(false);
    setAnswer("");
    setPhase("loading_question");

    try {
      const res = await fetch("/api/viva", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "question",
          code,
          language,
          difficulty,
          history: [],
        }),
      });
      const data = (await res.json()) as VivaQuestionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate viva question.");
      }
      setCurrentQuestion(data.question);
      setActiveLine(data.line);
      setSecondsLeft(ROUND_SECONDS);
      setPhase("answering");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
      setPhase("idle");
    }
  };

  const submitAnswer = useCallback(
    async (overrideAnswer?: string, isTimeout = false) => {
      if (phase !== "answering" || activeLine === null) return;
      stopListening();
      setTimedOutThisRound(isTimeout);
      const finalAnswer = (overrideAnswer ?? answer).trim() || "No answer provided before timeout.";
      setErrorMsg(null);
      setPhase("grading");

      const apiHistory: VivaHistoryTurn[] = history.map(({ missed: _m, ...rest }) => rest);

      try {
        const res = await fetch("/api/viva", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "grade",
            code,
            language,
            difficulty,
            question: currentQuestion,
            line: activeLine,
            answer: finalAnswer,
            history: apiHistory,
          }),
        });
        const data = (await res.json()) as VivaGradeResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || "Failed to grade answer.");
        }

        const clampedScore = Math.min(10, Math.max(0, Math.round(data.score)));
        const normalized: VivaGradeResponse = {
          ...data,
          score: clampedScore,
        };

        const nextHistory: SessionTurn[] = [
          ...history,
          {
            question: currentQuestion,
            line: activeLine,
            answer: finalAnswer,
            score: clampedScore,
            verdict: normalized.verdict,
            missed: normalized.missed ?? [],
          },
        ];

        setGradeResult(normalized);
        setHistory(nextHistory);
        setPhase("graded");

        if (nextHistory.length >= sessionLength) {
          setShowScorecard(true);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Network error while grading.");
        setPhase("answering");
      }
    },
    [
      phase,
      activeLine,
      stopListening,
      answer,
      history,
      code,
      language,
      difficulty,
      currentQuestion,
      sessionLength,
    ]
  );

  const handleNextQuestion = () => {
    if (history.length >= sessionLength) {
      setShowScorecard(true);
      return;
    }
    if (!gradeResult) {
      void startViva();
      return;
    }
    stopListening();
    setCurrentQuestion(gradeResult.next_question);
    setActiveLine(gradeResult.next_line);
    setAnswer("");
    setGradeResult(null);
    setTimedOutThisRound(false);
    setSecondsLeft(ROUND_SECONDS);
    setErrorMsg(null);
    setPhase("answering");
  };

  useEffect(() => {
    if (phase !== "answering") return;
    if (secondsLeft <= 0) {
      const spokenOrTyped = answer.trim();
      if (spokenOrTyped) {
        void submitAnswer(spokenOrTyped, true);
      } else {
        void submitAnswer("No answer provided before timeout.", true);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [phase, secondsLeft, answer, submitAnswer]);

  const timerStage =
    phase !== "answering"
      ? "idle"
      : secondsLeft > 15
      ? "safe"
      : secondsLeft > 8
      ? "warn"
      : "urgent";

  const timerProgressPct = Math.max(0, Math.min(100, (secondsLeft / ROUND_SECONDS) * 100));

  const scorecardSummary = useMemo(() => {
    if (history.length === 0) return null;
    const avg = history.reduce((acc, t) => acc + t.score, 0) / history.length;
    const avgFormatted = avg.toFixed(1);
    const status = avg >= 7 ? "Pass" : avg >= 4.5 ? "Borderline" : "Fail";

    const sortedByScore = [...history].sort((a, b) => a.score - b.score);
    const weakestTurn = sortedByScore[0];
    const topTakeaway =
      weakestTurn?.missed?.[0] ||
      `Review Line ${weakestTurn?.line ?? 1} (${weakestTurn?.verdict ?? "core behavior"}).`;

    return { avg, avgFormatted, status, weakestTurn, topTakeaway };
  }, [history]);

  return (
    <div className="min-h-screen lg:h-screen bg-[#060911] text-slate-100 flex flex-col lg:overflow-hidden">
      {/* Compact Top Bar */}
      <header className="shrink-0 border-b border-slate-800/90 bg-[#0B1120]/95 backdrop-blur px-4 sm:px-5 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-white">
                VivaGuard
              </h1>
              <span className="hidden sm:inline text-xs text-slate-400">
                Timed oral code defense
              </span>
            </div>
          </div>

          {/* Right Controls: Session Length, Easy/Strict, Progress Pill, Avg Badge */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Session Length */}
            <div
              className="flex items-center bg-[#060911] border border-slate-800 rounded-md p-0.5 text-xs font-mono"
              title="Questions per session"
            >
              {([3, 5] as const).map((len) => (
                <button
                  key={len}
                  type="button"
                  disabled={phase !== "idle"}
                  onClick={() => setSessionLength(len)}
                  className={`px-2 py-1 rounded transition ${
                    sessionLength === len
                      ? "bg-slate-800 text-slate-100 border border-slate-700"
                      : "text-slate-400 hover:text-slate-200 disabled:opacity-45"
                  }`}
                >
                  {len}Q
                </button>
              ))}
            </div>

            {/* Easy / Strict Toggle */}
            <div className="flex items-center bg-[#060911] border border-slate-800 rounded-md p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDifficulty("easy")}
                className={`px-2.5 py-1 rounded font-medium transition ${
                  difficulty === "easy"
                    ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Easy
              </button>
              <button
                type="button"
                onClick={() => setDifficulty("strict")}
                className={`px-2.5 py-1 rounded font-medium transition ${
                  difficulty === "strict"
                    ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Strict
              </button>
            </div>

            {/* Session Progress Pill */}
            <div className="px-2.5 py-1 rounded-md bg-[#060911] border border-slate-800 font-mono tabular-nums text-xs text-slate-200">
              Q {currentQuestionNumber > 0 ? currentQuestionNumber : 0} / {sessionLength}
            </div>

            {/* Running Average Badge */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#060911] border border-slate-800 text-xs">
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-slate-400">Avg</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {runningAverage !== null ? `${runningAverage}/10` : "—"}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main 2-Column Split */}
      <main className="flex-1 min-h-0 max-w-[1440px] w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Panel: Code Editor */}
        <section className="lg:col-span-7 min-h-[440px] lg:min-h-0 flex flex-col rounded-lg border border-slate-800 bg-[#0B1120] overflow-hidden">
          {/* Language Tabs & Preset Snippets */}
          <div className="shrink-0 border-b border-slate-800 bg-slate-900/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Code2 className="w-4 h-4 text-slate-500 mr-1" />
              {LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleLanguageChange(lang)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                    language === lang
                      ? "bg-slate-800 text-white border border-slate-700"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
                  }`}
                >
                  {LANGUAGE_LABELS[lang]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {languageSnippets.map((snippet) => (
                <button
                  key={snippet.id}
                  type="button"
                  onClick={() => handleSnippetSelect(snippet.id)}
                  className={`px-2.5 py-1 rounded text-xs transition cursor-pointer ${
                    selectedSnippetId === snippet.id
                      ? "bg-amber-500/15 text-amber-300 border border-amber-500/35 font-medium"
                      : "bg-[#060911] text-slate-400 border border-slate-800 hover:text-slate-200"
                  }`}
                >
                  {snippet.label}
                </button>
              ))}
            </div>
          </div>

          {/* Editor Status Strip */}
          <div className="shrink-0 px-3.5 py-1.5 bg-[#060911]/80 border-b border-slate-800/80 flex items-center justify-between text-xs">
            <span className="font-mono text-[11px] text-slate-500">
              {codeLines.length} lines
            </span>
            {activeLine !== null ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 font-mono text-[11px] font-medium shadow-[0_0_12px_-3px_rgba(245,158,11,0.5)]">
                Target Line {activeLine}
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">
                Editable buffer — start viva to target a line
              </span>
            )}
          </div>

          {/* Line-Numbered Dark Code Editor */}
          <div className="relative flex-1 min-h-0 flex bg-[#060911] font-mono text-[13px] leading-6 overflow-hidden">
            {/* Gutter */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 shrink-0 select-none py-3.5 bg-[#080D18] border-r border-slate-800/90 text-right overflow-hidden"
            >
              {codeLines.map((_, idx) => {
                const lineNum = idx + 1;
                const isActive = activeLine === lineNum;
                return (
                  <div
                    key={lineNum}
                    className={`pr-3 h-6 text-xs leading-6 tabular-nums transition-colors ${
                      isActive
                        ? "bg-amber-500/20 text-amber-300 font-bold border-l-[3px] border-amber-400 shadow-[inset_3px_0_10px_-2px_rgba(251,191,36,0.55)]"
                        : "text-slate-600"
                    }`}
                  >
                    {lineNum}
                  </div>
                );
              })}
            </div>

            {/* Code + Glowing Line Highlight Overlay */}
            <div className="relative flex-1 min-w-0 overflow-hidden">
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="absolute inset-0 py-3.5 pointer-events-none overflow-hidden whitespace-pre"
              >
                {codeLines.map((_, idx) => {
                  const lineNum = idx + 1;
                  const isActive = activeLine === lineNum;
                  return (
                    <div
                      key={lineNum}
                      className={`h-6 px-4 transition-colors ${
                        isActive
                          ? "bg-amber-500/12 border-l-[3px] border-amber-400 shadow-[inset_4px_0_14px_-3px_rgba(251,191,36,0.45)]"
                          : ""
                      }`}
                    />
                  );
                })}
              </div>

              <textarea
                ref={textareaRef}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (phase !== "idle") {
                    setActiveLine(null);
                  }
                }}
                onScroll={syncScroll}
                spellCheck={false}
                className="relative z-10 w-full h-full resize-none bg-transparent text-slate-200 px-4 py-3.5 font-mono text-[13px] leading-6 focus:outline-none whitespace-pre overflow-auto"
                aria-label="Code editor"
              />
            </div>
          </div>
        </section>

        {/* Right Panel: Examiner Console */}
        <section className="lg:col-span-5 min-h-0 flex flex-col rounded-lg border border-slate-800 bg-[#0B1120] overflow-hidden">
          {/* Console Header */}
          <div className="shrink-0 border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">Examiner Console</span>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={resetSession}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 px-2 py-0.5 rounded border border-slate-800 bg-[#060911] transition cursor-pointer"
                  title="Reset session"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>

            {/* Monospace Countdown Pill */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-mono tabular-nums text-xs font-semibold border transition-colors ${
                timerStage === "urgent"
                  ? "bg-rose-500/15 text-rose-300 border-rose-500/45 animate-pulse"
                  : timerStage === "warn"
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : timerStage === "safe"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                  : "bg-[#060911] text-slate-400 border-slate-800"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{String(secondsLeft).padStart(2, "0")}s</span>
            </div>
          </div>

          {/* Smooth 30s Horizontal Timer Bar (emerald -> amber -> rose) */}
          <div className="shrink-0 h-1.5 w-full bg-[#060911] border-b border-slate-800/70 overflow-hidden">
            <div
              className={`h-full transition-[width,background-color] duration-500 ease-linear ${
                timerStage === "urgent"
                  ? "bg-rose-500"
                  : timerStage === "warn"
                  ? "bg-amber-400"
                  : timerStage === "safe"
                  ? "bg-emerald-400"
                  : "bg-slate-800"
              }`}
              style={{ width: phase === "answering" ? `${timerProgressPct}%` : "0%" }}
            />
          </div>

          {/* Console Body */}
          <div className="flex-1 min-h-0 p-4 flex flex-col gap-3.5 overflow-y-auto">
            {errorMsg && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {phase === "idle" && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4">
                <div className="h-11 w-11 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-3.5">
                  <Play className="w-5 h-5" />
                </div>
                <h2 className="text-base font-semibold text-white mb-1.5">
                  {sessionLength}-question {LANGUAGE_LABELS[language]} oral defense
                </h2>
                <p className="text-xs text-slate-400 max-w-xs mb-5 leading-relaxed">
                  The examiner highlights one line at a time and gives you 30 seconds to defend it in{" "}
                  <span className="text-slate-200 font-medium">
                    {difficulty === "strict" ? "Strict" : "Easy"}
                  </span>{" "}
                  mode.
                </p>

                {detectedMismatch && (
                  <div className="w-full max-w-sm mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-left flex flex-col gap-2">
                    <div className="flex items-start gap-2 text-xs text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        This looks like{" "}
                        <strong className="font-semibold text-amber-100">
                          {LANGUAGE_LABELS[detectedMismatch]}
                        </strong>{" "}
                        code, but{" "}
                        <strong className="font-semibold text-amber-100">
                          {LANGUAGE_LABELS[language]}
                        </strong>{" "}
                        is selected.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchToDetectedLanguage(detectedMismatch)}
                      className="self-start px-2.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-xs font-medium transition cursor-pointer"
                    >
                      Switch to {LANGUAGE_LABELS[detectedMismatch]}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void startViva()}
                  disabled={detectedMismatch !== null}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Start Viva
                </button>
              </div>
            )}

            {phase === "loading_question" && (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-slate-400 text-sm gap-3">
                <div className="h-5 w-5 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
                <span>Inspecting code and selecting target line...</span>
              </div>
            )}

            {(phase === "answering" || phase === "grading" || phase === "graded") && (
              <>
                {/* Question Card */}
                <div className="rounded-lg border border-slate-800 bg-[#060911] p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-amber-400">
                      Examiner prompt
                    </span>
                    {activeLine !== null && (
                      <span className="text-[11px] font-mono tabular-nums text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                        Line {activeLine}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-100 leading-relaxed">{currentQuestion}</p>
                </div>

                {/* Answer Input & Voice Controls */}
                {(phase === "answering" || phase === "grading") && (
                  <div className="flex flex-col gap-3">
                    {timedOutThisRound && phase === "grading" && (
                      <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>Time expired — auto-submitting response for grading.</span>
                      </div>
                    )}

                    <div className="relative">
                      <textarea
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        disabled={phase === "grading" || secondsLeft <= 0}
                        rows={5}
                        placeholder="Type or click the mic to speak your defense before 30s runs out..."
                        className="w-full rounded-lg border border-slate-800 bg-[#060911] px-3.5 py-2.5 pr-12 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 resize-none disabled:opacity-60"
                      />

                      <button
                        type="button"
                        onClick={toggleListening}
                        disabled={!speechSupported || phase !== "answering" || secondsLeft <= 0}
                        title={
                          !speechSupported
                            ? "Voice input is not supported in this browser"
                            : isListening
                            ? "Stop voice recording"
                            : "Start voice recording"
                        }
                        aria-label={isListening ? "Stop voice input" : "Start voice input"}
                        className={`absolute right-2.5 bottom-2.5 h-8 w-8 rounded-md flex items-center justify-center border transition ${
                          !speechSupported
                            ? "bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed opacity-50"
                            : isListening
                            ? "bg-rose-500/20 text-rose-300 border-rose-500/60 ring-2 ring-rose-500/30 animate-pulse cursor-pointer"
                            : "bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-700 cursor-pointer"
                        }`}
                      >
                        {speechSupported ? (
                          <Mic className="w-4 h-4" />
                        ) : (
                          <MicOff className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {isListening && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200">
                        <span className="h-2 w-2 rounded-full bg-rose-400 animate-ping" />
                        <span className="font-medium">Listening...</span>
                        {interimTranscript && (
                          <span className="text-rose-300/80 truncate italic">
                            “{interimTranscript}”
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={phase === "grading"}
                        onClick={() => void submitAnswer()}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-semibold text-sm transition cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {phase === "grading" ? "Grading..." : "Submit Answer"}
                      </button>
                      <button
                        type="button"
                        disabled={phase === "grading"}
                        onClick={() => void submitAnswer("I don't know.")}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-slate-200 text-sm font-medium transition cursor-pointer"
                      >
                        <HelpCircle className="w-4 h-4 text-slate-400" />
                        I don&apos;t know
                      </button>
                    </div>
                  </div>
                )}

                {/* Grading Card */}
                {phase === "graded" && gradeResult && (
                  <div className="flex flex-col gap-3">
                    {/* Score + Color-Coded Verdict Pill */}
                    <div className="rounded-lg border border-slate-800 bg-[#060911] p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 ${
                            gradeResult.score >= 7
                              ? "text-emerald-400"
                              : gradeResult.score >= 4
                              ? "text-amber-400"
                              : "text-rose-400"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 mb-0.5">
                            Examiner verdict {timedOutThisRound ? "• Timed out" : ""}
                          </div>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                              gradeResult.score >= 7
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                                : gradeResult.score >= 4
                                ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                                : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                            }`}
                          >
                            {gradeResult.verdict}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`px-3 py-1.5 rounded-lg font-mono tabular-nums text-lg font-bold border shrink-0 ${
                          gradeResult.score >= 7
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                            : gradeResult.score >= 4
                            ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                            : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                        }`}
                      >
                        {gradeResult.score}/10
                      </div>
                    </div>

                    {/* Scannable Missed Points */}
                    {gradeResult.missed.length > 0 && (
                      <div className="rounded-lg border border-slate-800 bg-[#060911]/85 p-3.5">
                        <div className="text-xs font-semibold text-slate-300 mb-2">
                          Missed points
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4 leading-relaxed">
                          {gradeResult.missed.map((point, idx) => (
                            <li key={idx}>{point}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Distinct Model Answer Block */}
                    <div className="rounded-lg border border-emerald-500/25 border-l-[3px] border-l-emerald-400 bg-emerald-500/5 p-3.5">
                      <div className="text-xs font-semibold text-emerald-300 mb-1">
                        Model answer
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {gradeResult.model_answer}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleNextQuestion}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition cursor-pointer"
                    >
                      {history.length >= sessionLength ? (
                        <>
                          <Trophy className="w-4 h-4" />
                          View Scorecard
                        </>
                      ) : (
                        <>
                          Next Question
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </main>

      {/* End-of-Session Scorecard Modal */}
      {showScorecard && scorecardSummary && (
        <div
          className="fixed inset-0 z-50 bg-[#060911]/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scorecard-title"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#0B1120] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Trophy className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="scorecard-title" className="text-sm font-semibold text-white">
                    Session Scorecard
                  </h2>
                  <p className="text-xs text-slate-400">
                    {LANGUAGE_LABELS[language]} • {difficulty === "strict" ? "Strict" : "Easy"} mode
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowScorecard(false)}
                className="p-1.5 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                aria-label="Close scorecard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-lg border border-slate-800 bg-[#060911] p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400 mb-0.5">Final average</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {scorecardSummary.avgFormatted}
                    <span className="text-sm text-slate-500 font-normal"> / 10</span>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                    scorecardSummary.status === "Pass"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                      : scorecardSummary.status === "Borderline"
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                      : "bg-rose-500/15 text-rose-300 border-rose-500/35"
                  }`}
                >
                  {scorecardSummary.status}
                </span>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#060911]/85 p-3.5">
                <div className="text-xs font-semibold text-slate-300 mb-2.5">
                  Question breakdown
                </div>
                <div className="space-y-2">
                  {history.map((turn, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 text-xs py-1.5 px-2.5 rounded-md bg-slate-900/80 border border-slate-800/80"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-slate-400">Q{idx + 1}</span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[11px]">
                          Line {turn.line}
                        </span>
                        <span className="text-slate-300 truncate">{turn.verdict}</span>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          turn.score >= 7
                            ? "text-emerald-300"
                            : turn.score >= 4
                            ? "text-amber-300"
                            : "text-rose-300"
                        }`}
                      >
                        {turn.score}/10
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-amber-500/25 border-l-[3px] border-l-amber-400 bg-amber-500/5 p-3.5">
                <div className="text-xs font-semibold text-amber-300 mb-1">
                  Top takeaway (Line {scorecardSummary.weakestTurn?.line ?? 1})
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {scorecardSummary.topTakeaway}
                </p>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={resetSession}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Start New Viva
                </button>
                <button
                  type="button"
                  onClick={() => setShowScorecard(false)}
                  className="px-4 py-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-sm font-medium transition cursor-pointer"
                >
                  Review Last
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
