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
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { LANGUAGE_LABELS, PRESET_SNIPPETS } from "./shared/snippets";
import type {
  VivaDifficulty,
  VivaGradeResponse,
  VivaHistoryTurn,
  VivaLanguage,
  VivaQuestionResponse,
} from "./shared/viva";

const ROUND_SECONDS = 30;
const LANGUAGES: VivaLanguage[] = ["c", "python", "sql", "java"];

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

  const startViva = async () => {
    if (!code.trim()) {
      setErrorMsg("Please enter or select a code snippet first.");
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

  const timerUrgent = phase === "answering" && secondsLeft <= 8;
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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Header */}
      <header className="border-b border-slate-800/80 bg-slate-900/75 backdrop-blur px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white flex items-center gap-2">
                VivaGuard
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-slate-700/80">
                  Oral Code Defense
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                30-second adversarial viva grounded in your exact lines of code
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Session Length Selector */}
            <div
              className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs"
              title="Questions per viva session"
            >
              {([3, 5] as const).map((len) => (
                <button
                  key={len}
                  type="button"
                  disabled={phase !== "idle"}
                  onClick={() => setSessionLength(len)}
                  className={`px-2 py-1 rounded-md font-medium transition ${
                    sessionLength === len
                      ? "bg-slate-800 text-slate-100 border border-slate-700"
                      : "text-slate-400 hover:text-slate-200 disabled:opacity-50"
                  }`}
                >
                  {len} Qs
                </button>
              ))}
            </div>

            {/* Difficulty Toggle */}
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDifficulty("easy")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  difficulty === "easy"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Easy
              </button>
              <button
                type="button"
                onClick={() => setDifficulty("strict")}
                className={`px-2.5 py-1 rounded-md font-medium transition ${
                  difficulty === "strict"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Strict
              </button>
            </div>

            {/* Running Average Badge */}
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
              <Award className="w-4 h-4 text-amber-400" />
              <span className="text-slate-400">Avg:</span>
              <span className="font-semibold text-white">
                {runningAverage !== null ? `${runningAverage}/10` : "—"}
              </span>
              {history.length > 0 && (
                <span className="text-slate-500">({history.length})</span>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Panel: Code + Line Highlights */}
        <section className="lg:col-span-7 flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/60 overflow-hidden shadow-xl">
          {/* Language Tabs & Preset Snippets */}
          <div className="border-b border-slate-800 bg-slate-900/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Code2 className="w-4 h-4 text-slate-400 mr-1" />
              {LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => handleLanguageChange(lang)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                    language === lang
                      ? "bg-slate-800 text-white border border-slate-700"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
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
                  className={`px-2.5 py-1 rounded-md text-xs transition ${
                    selectedSnippetId === snippet.id
                      ? "bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium"
                      : "bg-slate-950/70 text-slate-400 border border-slate-800 hover:text-slate-200"
                  }`}
                >
                  {snippet.label}
                </button>
              ))}
            </div>
          </div>

          {/* Active Line Banner */}
          <div className="px-4 py-1.5 bg-slate-950/80 border-b border-slate-800/80 flex items-center justify-between text-xs">
            <span className="text-slate-400">{codeLines.length} lines • Editable buffer</span>
            {activeLine !== null ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">
                <Sparkles className="w-3 h-3" />
                Target Line {activeLine}
              </span>
            ) : (
              <span className="text-slate-500">Click Start Viva to target a line</span>
            )}
          </div>

          {/* Line-Numbered Dark Code Editor with Active Line Highlight */}
          <div className="relative flex-1 min-h-[430px] flex bg-slate-950 font-mono text-sm leading-6 overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 shrink-0 select-none py-4 bg-slate-950 border-r border-slate-800/80 text-right overflow-hidden"
            >
              {codeLines.map((_, idx) => {
                const lineNum = idx + 1;
                const isActive = activeLine === lineNum;
                return (
                  <div
                    key={lineNum}
                    className={`pr-3 h-6 text-xs leading-6 ${
                      isActive
                        ? "bg-amber-500/20 text-amber-300 font-bold border-r-2 border-amber-400"
                        : "text-slate-600"
                    }`}
                  >
                    {lineNum}
                  </div>
                );
              })}
            </div>

            <div className="relative flex-1 overflow-hidden">
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="absolute inset-0 py-4 pointer-events-none overflow-hidden whitespace-pre"
              >
                {codeLines.map((_, idx) => {
                  const lineNum = idx + 1;
                  const isActive = activeLine === lineNum;
                  return (
                    <div
                      key={lineNum}
                      className={`h-6 px-4 ${
                        isActive ? "bg-amber-500/15 border-l-2 border-amber-400" : ""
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
                className="relative z-10 w-full h-full resize-none bg-transparent text-slate-200 px-4 py-4 font-mono text-sm leading-6 focus:outline-none whitespace-pre overflow-auto"
                aria-label="Code editor"
              />
            </div>
          </div>
        </section>

        {/* Right Panel: Timed Oral Defense */}
        <section className="lg:col-span-5 flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/60 overflow-hidden shadow-xl">
          {/* Console Header */}
          <div className="border-b border-slate-800 bg-slate-900/95 px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">Examiner Console</span>
              {currentQuestionNumber > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-200 border border-slate-700">
                  Q {currentQuestionNumber} / {sessionLength}
                </span>
              )}
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={resetSession}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 px-2 py-0.5 rounded bg-slate-800/70"
                  title="Reset session"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>

            {/* 30-second Countdown Timer */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-xs font-semibold border ${
                timerUrgent
                  ? "bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse"
                  : phase === "answering"
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                  : "bg-slate-950 text-slate-400 border-slate-800"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{String(secondsLeft).padStart(2, "0")}s</span>
            </div>
          </div>

          {/* Timer Progress Bar */}
          <div className="h-1 w-full bg-slate-950 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                timerUrgent
                  ? "bg-rose-500"
                  : phase === "answering"
                  ? "bg-amber-500"
                  : "bg-slate-800"
              }`}
              style={{ width: phase === "answering" ? `${timerProgressPct}%` : "0%" }}
            />
          </div>

          <div className="flex-1 p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto">
            {errorMsg && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {phase === "idle" && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4">
                <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-4">
                  <Play className="w-6 h-6" />
                </div>
                <h2 className="text-base font-semibold text-white mb-1.5">
                  Ready for your {sessionLength}-question oral defense?
                </h2>
                <p className="text-xs text-slate-400 max-w-sm mb-6 leading-relaxed">
                  VivaGuard will lock onto a specific line in your {LANGUAGE_LABELS[language]} code
                  and give you 30 seconds per question ({difficulty === "strict" ? "Strict" : "Easy"} mode).
                </p>
                <button
                  type="button"
                  onClick={() => void startViva()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition shadow-md shadow-amber-500/10 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Start Viva
                </button>
              </div>
            )}

            {phase === "loading_question" && (
              <div className="flex-1 flex flex-col items-center justify-center py-12 text-slate-400 text-sm gap-3">
                <div className="h-6 w-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
                <span>Examiner is inspecting your code...</span>
              </div>
            )}

            {(phase === "answering" || phase === "grading" || phase === "graded") && (
              <>
                {/* Question Card */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/85 p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-amber-400">
                      Examiner Question
                    </span>
                    {activeLine !== null && (
                      <span className="text-xs font-mono text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                        Line {activeLine}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-100 leading-relaxed">{currentQuestion}</p>
                </div>

                {/* Answer Form */}
                {(phase === "answering" || phase === "grading") && (
                  <div className="flex flex-col gap-3">
                    {timedOutThisRound && phase === "grading" && (
                      <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>Time expired — auto-submitting your response for grading...</span>
                      </div>
                    )}

                    <div className="relative">
                      <textarea
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                        disabled={phase === "grading" || secondsLeft <= 0}
                        rows={5}
                        placeholder="Type or use the mic to explain before 30s runs out..."
                        className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 pr-12 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 resize-none disabled:opacity-60"
                      />

                      {/* Voice Input Microphone Button */}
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
                        className={`absolute right-2.5 bottom-2.5 h-8 w-8 rounded-lg flex items-center justify-center border transition ${
                          !speechSupported
                            ? "bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed opacity-50"
                            : isListening
                            ? "bg-rose-500/20 text-rose-300 border-rose-500/50 animate-pulse cursor-pointer"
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

                    {/* Pulsing Listening Indicator */}
                    {isListening && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                        <span className="h-2 w-2 rounded-full bg-rose-400 animate-ping" />
                        <span className="font-medium">Listening...</span>
                        {interimTranscript && (
                          <span className="text-rose-300/80 truncate italic">
                            “{interimTranscript}”
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5">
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
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-800 disabled:opacity-60 text-slate-200 text-sm font-medium transition cursor-pointer"
                      >
                        <HelpCircle className="w-4 h-4 text-slate-400" />
                        I don&apos;t know
                      </button>
                    </div>
                  </div>
                )}

                {/* Grade Result */}
                {phase === "graded" && gradeResult && (
                  <div className="flex flex-col gap-3.5">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2
                          className={`w-5 h-5 ${
                            gradeResult.score >= 7
                              ? "text-emerald-400"
                              : gradeResult.score >= 4
                              ? "text-amber-400"
                              : "text-rose-400"
                          }`}
                        />
                        <div>
                          <div className="text-xs text-slate-400">
                            Verdict {timedOutThisRound ? "• Timed Out" : ""}
                          </div>
                          <div className="text-sm font-semibold text-white">
                            {gradeResult.verdict}
                          </div>
                        </div>
                      </div>

                      <div
                        className={`px-3 py-1.5 rounded-lg font-mono text-base font-bold border ${
                          gradeResult.score >= 7
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                            : gradeResult.score >= 4
                            ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                            : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                        }`}
                      >
                        {gradeResult.score}/10
                      </div>
                    </div>

                    {gradeResult.missed.length > 0 && (
                      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                          Missed Points
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                          {gradeResult.missed.map((point, idx) => (
                            <li key={idx}>{point}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5">
                      <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">
                        Model Answer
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
                          View Final Scorecard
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
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scorecard-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Trophy className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="scorecard-title" className="text-sm font-semibold text-white">
                    End-of-Session Scorecard
                  </h2>
                  <p className="text-xs text-slate-400">
                    {LANGUAGE_LABELS[language]} • {difficulty === "strict" ? "Strict" : "Easy"} Mode
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowScorecard(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                aria-label="Close scorecard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Average + Pass/Borderline/Fail Badge */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400 mb-0.5">Final Average Score</div>
                  <div className="text-2xl font-bold font-mono text-white">
                    {scorecardSummary.avgFormatted}
                    <span className="text-sm text-slate-500 font-normal"> / 10</span>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                    scorecardSummary.status === "Pass"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : scorecardSummary.status === "Borderline"
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                      : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                  }`}
                >
                  {scorecardSummary.status}
                </span>
              </div>

              {/* Per-Question Breakdown */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
                  Question Breakdown
                </div>
                <div className="space-y-2">
                  {history.map((turn, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 text-xs py-1.5 px-2.5 rounded-lg bg-slate-900/80 border border-slate-800/80"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-slate-400">Q{idx + 1}</span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[11px]">
                          Line {turn.line}
                        </span>
                        <span className="text-slate-300 truncate">{turn.verdict}</span>
                      </div>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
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

              {/* Weakest Concept / Top Missed Point */}
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
                  Top Takeaway (Line {scorecardSummary.weakestTurn?.line ?? 1})
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {scorecardSummary.topTakeaway}
                </p>
              </div>

              {/* Actions */}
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
                  className="px-4 py-2.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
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
