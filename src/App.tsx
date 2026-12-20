import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Code2,
  Download,
  FileText,
  HelpCircle,
  Lock,
  Mic,
  MicOff,
  Moon,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sun,
  Trophy,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { LANGUAGE_LABELS, PRESET_SNIPPETS } from "./shared/snippets";
import { detectLanguageMismatch } from "./shared/detectLanguage";
import { CODE_THEMES, CODE_THEME_LIST, type CodeThemeId } from "./shared/codeThemes";
import { tokenizeCodeLines, type SyntaxTokenType } from "./shared/syntaxHighlighter";
import { THEORY_SUBJECTS } from "./shared/theoryTopics";
import { extractPdfText } from "./shared/extractPdfText";
import { downloadVivaReportTxt } from "./shared/exportReport";
import type {
  VivaDifficulty,
  VivaGradeResponse,
  VivaHistoryTurn,
  VivaLanguage,
  VivaMode,
  VivaQuestionResponse,
} from "./shared/viva";

const ROUND_SECONDS = 60;
const MAX_NOTES_CHARS = 12000;
const THEME_STORAGE_KEY = "vivaguard-theme";
const CODE_THEME_STORAGE_KEY = "vivaguard-code-theme";
const LANGUAGES: VivaLanguage[] = ["c", "python", "java", "sql"];

type VivaPhase = "idle" | "loading_question" | "answering" | "grading" | "graded";
type ThemeMode = "dark" | "light";

interface SessionTurn extends VivaHistoryTurn {
  missed: string[];
  model_answer: string;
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

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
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

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function getInitialCodeTheme(appTheme: ThemeMode): CodeThemeId {
  const fallback: CodeThemeId = appTheme === "light" ? "github-light" : "dark-plus";
  if (typeof window === "undefined") return fallback;
  try {
    const saved = window.localStorage.getItem(CODE_THEME_STORAGE_KEY);
    if (saved && saved in CODE_THEMES) {
      return saved as CodeThemeId;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const defaultSnippet = PRESET_SNIPPETS[0];

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [codeTheme, setCodeTheme] = useState<CodeThemeId>(() => getInitialCodeTheme(getInitialTheme()));
  const [mode, setMode] = useState<VivaMode>("code");
  const [language, setLanguage] = useState<VivaLanguage>(defaultSnippet.language);
  const [selectedSnippetId, setSelectedSnippetId] = useState<string>(defaultSnippet.id);
  const [code, setCode] = useState<string>(defaultSnippet.code);

  // Theory Viva state
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(THEORY_SUBJECTS[0].id);
  const [selectedTopic, setSelectedTopic] = useState<string>(THEORY_SUBJECTS[0].topics[0]);
  const [customTopic, setCustomTopic] = useState<string>("");
  const [theoryNotes, setTheoryNotes] = useState<string>("");
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [notesUploadNotice, setNotesUploadNotice] = useState<string | null>(null);
  const [isExtractingPdf, setIsExtractingPdf] = useState<boolean>(false);
  const [isDraggingNotes, setIsDraggingNotes] = useState<boolean>(false);
  const notesFileInputRef = useRef<HTMLInputElement | null>(null);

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
  const [micError, setMicError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef<string>("");
  const micStartTimerRef = useRef<number | null>(null);

  // Question Text-to-Speech (speechSynthesis) state
  const ttsSupported = useMemo(
    () =>
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof SpeechSynthesisUtterance !== "undefined",
    []
  );
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [autoReadQuestions, setAutoReadQuestions] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.classList.toggle("dark", theme === "dark");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CODE_THEME_STORAGE_KEY, codeTheme);
    } catch {
      // Ignore storage errors
    }
  }, [codeTheme]);

  const toggleTheme = () => {
    const nextTheme: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    if (nextTheme === "light") {
      setCodeTheme("github-light");
    } else if (codeTheme === "github-light") {
      setCodeTheme("dark-plus");
    }
  };

  const activeCodeTheme = CODE_THEMES[codeTheme];

  const getTokenColor = (type: SyntaxTokenType): string => {
    if (type === "plain") return activeCodeTheme.textColor;
    return activeCodeTheme.tokens[type];
  };

  const languageSnippets = useMemo(
    () => PRESET_SNIPPETS.filter((s) => s.language === language),
    [language]
  );

  const codeLines = useMemo(() => code.replace(/\r\n/g, "\n").split("\n"), [code]);

  const highlightedLines = useMemo(
    () => tokenizeCodeLines(codeLines, language),
    [codeLines, language]
  );

  const activeTheorySubject = useMemo(
    () => THEORY_SUBJECTS.find((s) => s.id === selectedSubjectId) ?? THEORY_SUBJECTS[0],
    [selectedSubjectId]
  );

  const activeTheoryTopic = customTopic.trim() || selectedTopic;

  const detectedMismatch = useMemo(
    () => (mode === "code" ? detectLanguageMismatch(code, language) : null),
    [mode, code, language]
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
    if (micStartTimerRef.current !== null) {
      window.clearTimeout(micStartTimerRef.current);
      micStartTimerRef.current = null;
    }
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

  const stopSpeaking = useCallback(() => {
    if (ttsSupported) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, [ttsSupported]);

  const speakQuestion = useCallback(
    (text: string) => {
      if (!ttsSupported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported]
  );

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  useEffect(() => {
    if (autoReadQuestions && phase === "answering" && currentQuestion) {
      speakQuestion(currentQuestion);
    }
  }, [autoReadQuestions, phase, currentQuestion, speakQuestion]);

  // Keep targeted line visible inside code editor
  useEffect(() => {
    if (activeLine === null || !textareaRef.current) return;
    const lineHeight = 24;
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

  const startRecognitionWithLang = useCallback(
    (langCode: "en-IN" | "en-US", seedText: string) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) return;

      finalTranscriptRef.current = seedText.trimEnd();

      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = langCode;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let newFinal = "";
        let interimChunk = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript ?? "";
          if (res.isFinal) {
            newFinal += text;
          } else {
            interimChunk += text;
          }
        }

        if (newFinal.trim()) {
          const prev = finalTranscriptRef.current.trimEnd();
          const appended = prev ? `${prev} ${newFinal.trim()}` : newFinal.trim();
          finalTranscriptRef.current = appended;
          setAnswer(appended);
        }
        setInterimTranscript(interimChunk.trim());
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        const err = event?.error ?? "";
        if (err === "aborted") {
          return;
        }
        if (err === "language-not-supported" && langCode === "en-IN") {
          recognitionRef.current = null;
          startRecognitionWithLang("en-US", finalTranscriptRef.current);
          return;
        }

        if (err === "not-allowed" || err === "service-not-allowed") {
          setMicError("Microphone permission blocked. Allow mic access in browser settings.");
        } else if (err === "no-speech") {
          setMicError("No speech detected. Speak clearly near your mic and try again.");
        } else if (err === "audio-capture") {
          setMicError("No microphone found. Check your audio input device.");
        } else if (err === "network") {
          setMicError("Speech recognition network error. Check your connection or type your answer.");
        } else {
          setMicError("Voice input stopped unexpectedly. You can continue typing.");
        }

        setIsListening(false);
        setInterimTranscript("");
        recognitionRef.current = null;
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
        setMicError(null);
      } catch {
        setMicError("Could not start microphone. Try again or type your answer.");
        setIsListening(false);
        setInterimTranscript("");
        recognitionRef.current = null;
      }
    },
    []
  );

  const toggleListening = () => {
    if (!speechSupported || phase !== "answering") return;
    if (isListening || micStartTimerRef.current !== null) {
      stopListening();
      return;
    }

    setMicError(null);
    stopSpeaking();

    const seed = answer;
    micStartTimerRef.current = window.setTimeout(() => {
      micStartTimerRef.current = null;
      startRecognitionWithLang("en-IN", seed);
    }, 150);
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
    stopSpeaking();
    setPhase("idle");
    setCurrentQuestion("");
    setActiveLine(null);
    setSecondsLeft(ROUND_SECONDS);
    setTimedOutThisRound(false);
    setAnswer("");
    finalTranscriptRef.current = "";
    setMicError(null);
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

  const handleNotesFile = async (file: File) => {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".pdf")) {
      setIsExtractingPdf(true);
      setNotesUploadNotice(null);
      try {
        const result = await extractPdfText(file, MAX_NOTES_CHARS);
        if (!result.text) {
          setNotesUploadNotice(
            "This appears to be a scanned/image-only PDF (0 extractable characters). Paste key excerpts below or export as .txt / .md."
          );
          return;
        }
        setTheoryNotes(result.text);
        setUploadedFileName(file.name);
        if (result.truncated) {
          setNotesUploadNotice(
            `Extracted first ${MAX_NOTES_CHARS.toLocaleString()} characters from ${file.name} (${result.pageCount} pages) for fast grading.`
          );
        } else {
          setNotesUploadNotice(null);
        }
      } catch {
        setNotesUploadNotice(
          "Could not extract text from this PDF. Try pasting key excerpts below or exporting as .txt / .md."
        );
      } finally {
        setIsExtractingPdf(false);
      }
      return;
    }

    const isSupportedText =
      lowerName.endsWith(".txt") || lowerName.endsWith(".md") || lowerName.endsWith(".csv");
    if (!isSupportedText) {
      setNotesUploadNotice(
        "Unsupported file type. Drop a .pdf, .txt, .md, or .csv file, or paste excerpts below."
      );
      return;
    }

    try {
      const raw = await file.text();
      const normalized = raw.replace(/\r\n/g, "\n").trim();
      if (!normalized) {
        setNotesUploadNotice("Selected file is empty.");
        return;
      }
      if (normalized.length > MAX_NOTES_CHARS) {
        setTheoryNotes(normalized.slice(0, MAX_NOTES_CHARS));
        setUploadedFileName(file.name);
        setNotesUploadNotice(
          `Loaded first ${MAX_NOTES_CHARS.toLocaleString()} characters of ${file.name} for fast grading.`
        );
      } else {
        setTheoryNotes(normalized);
        setUploadedFileName(file.name);
        setNotesUploadNotice(null);
      }
    } catch {
      setNotesUploadNotice("Could not read file. Try pasting your notes directly below.");
    }
  };

  const clearTheoryNotes = () => {
    setTheoryNotes("");
    setUploadedFileName(null);
    setNotesUploadNotice(null);
    if (notesFileInputRef.current) {
      notesFileInputRef.current.value = "";
    }
  };

  const handleModeChange = (nextMode: VivaMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    resetSession();
  };

  const startViva = async () => {
    if (mode === "code") {
      if (!code.trim()) {
        setErrorMsg("Enter or select a code snippet before starting.");
        return;
      }
      if (detectedMismatch) {
        return;
      }
    } else if (!activeTheoryTopic && !theoryNotes.trim()) {
      setErrorMsg("Select a topic or paste lecture notes before starting.");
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
      const payload =
        mode === "theory"
          ? {
              action: "question",
              mode: "theory",
              topic: activeTheoryTopic,
              notes: theoryNotes,
              difficulty,
              history: [],
            }
          : {
              action: "question",
              mode: "code",
              code,
              language,
              difficulty,
              history: [],
            };

      const res = await fetch("/api/viva", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as VivaQuestionResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Failed to generate viva question.");
      }
      setCurrentQuestion(data.question);
      setActiveLine(mode === "theory" ? null : data.line);
      setSecondsLeft(ROUND_SECONDS);
      setPhase("answering");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
      setPhase("idle");
    }
  };

  const submitAnswer = useCallback(
    async (overrideAnswer?: string, isTimeout = false) => {
      if (phase !== "answering" || (mode === "code" && activeLine === null)) return;
      stopListening();
      stopSpeaking();
      setMicError(null);
      setTimedOutThisRound(isTimeout);
      const finalAnswer = (overrideAnswer ?? answer).trim() || "No answer provided before timeout.";
      setErrorMsg(null);
      setPhase("grading");

      const apiHistory: VivaHistoryTurn[] = history.map(
        ({ missed: _m, model_answer: _ma, ...rest }) => rest
      );

      try {
        const payload =
          mode === "theory"
            ? {
                action: "grade",
                mode: "theory",
                topic: activeTheoryTopic,
                notes: theoryNotes,
                difficulty,
                question: currentQuestion,
                line: 1,
                answer: finalAnswer,
                history: apiHistory,
              }
            : {
                action: "grade",
                mode: "code",
                code,
                language,
                difficulty,
                question: currentQuestion,
                line: activeLine ?? 1,
                answer: finalAnswer,
                history: apiHistory,
              };

        const res = await fetch("/api/viva", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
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
            line: activeLine ?? 1,
            answer: finalAnswer,
            score: clampedScore,
            verdict: normalized.verdict,
            missed: normalized.missed ?? [],
            model_answer: normalized.model_answer,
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
      mode,
      activeLine,
      stopListening,
      answer,
      history,
      activeTheoryTopic,
      theoryNotes,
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
    setActiveLine(mode === "theory" ? null : gradeResult.next_line);
    setAnswer("");
    finalTranscriptRef.current = "";
    setMicError(null);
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
      : secondsLeft > 25
      ? "safe"
      : secondsLeft > 10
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
    <div className="min-h-screen lg:h-screen bg-slate-100 dark:bg-[#05070E] text-slate-900 dark:text-slate-100 flex flex-col lg:overflow-hidden transition-colors duration-200">
      {/* 1. Command Strip Header */}
      <header className="shrink-0 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0A0F1C]/95 backdrop-blur px-4 sm:px-5 py-2 transition-colors">
        <div className="max-w-[1460px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Live Emerald Dot + Segmented Language Tabs */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-md bg-amber-500/15 dark:bg-amber-500/10 border border-amber-500/35 dark:border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
                  VivaGuard
                </span>
                <span
                  className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-[10px] font-mono text-emerald-700 dark:text-emerald-300"
                  title="Workers AI Examiner Online"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.75)]" />
                  STUDIO
                </span>
              </div>
            </div>

            <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-800" />

            {/* Mode Switcher: Code Viva | Theory Viva */}
            <div
              role="tablist"
              aria-label="Viva mode"
              className="flex items-center bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 rounded-md p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "code"}
                onClick={() => handleModeChange("code")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                  mode === "code"
                    ? "bg-amber-500 text-slate-950 font-semibold shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Code Viva
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "theory"}
                onClick={() => handleModeChange("theory")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                  mode === "theory"
                    ? "bg-amber-500 text-slate-950 font-semibold shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Theory Viva
              </button>
            </div>

            {/* Segmented Language Tabs (Code Viva only) */}
            {mode === "code" && (
              <nav
                aria-label="Programming language"
                className="flex items-center bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 rounded-md p-0.5"
              >
                {LANGUAGES.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => handleLanguageChange(lang)}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition cursor-pointer ${
                      language === lang
                        ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    {LANGUAGE_LABELS[lang]}
                  </button>
                ))}
              </nav>
            )}
          </div>

          {/* Right Command Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* 3Q / 5Q Length */}
            <div
              className="flex items-center bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 rounded-md p-0.5 text-xs font-mono"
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
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 disabled:opacity-40"
                  }`}
                >
                  {len}Q
                </button>
              ))}
            </div>

            {/* Easy / Strict Pill Toggle */}
            <div className="flex items-center bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 rounded-md p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDifficulty("easy")}
                className={`px-2.5 py-1 rounded font-medium transition cursor-pointer ${
                  difficulty === "easy"
                    ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent"
                }`}
              >
                Easy
              </button>
              <button
                type="button"
                onClick={() => setDifficulty("strict")}
                className={`px-2.5 py-1 rounded font-medium transition cursor-pointer ${
                  difficulty === "strict"
                    ? "bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent"
                }`}
              >
                Strict
              </button>
            </div>

            {/* Tabular Progress Pill */}
            <div className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 font-mono tabular-nums text-xs text-slate-700 dark:text-slate-200">
              Q {currentQuestionNumber}/{sessionLength}
            </div>

            {/* Tabular Avg Pill */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 text-xs">
              <Award className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span className="text-slate-500 dark:text-slate-400">Avg</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                {runningAverage !== null ? `${runningAverage}/10` : "—"}
              </span>
            </div>

            {/* Light / Dark Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#05070E] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 transition cursor-pointer"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-slate-600" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main 2-Column Studio Workspace */}
      <main className="flex-1 min-h-0 max-w-[1460px] w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 2. Left Panel: Code Defense Canvas OR Theory Viva Setup */}
        {mode === "code" ? (
        <section className="lg:col-span-7 min-h-[440px] lg:min-h-0 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0A0F1C] overflow-hidden shadow-sm dark:shadow-2xl transition-colors">
          {/* Preset Snippet Bar */}
          <div className="shrink-0 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50 dark:bg-[#0D1322] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Code2 className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              <span className="font-medium text-slate-800 dark:text-slate-300">
                {LANGUAGE_LABELS[language]}
              </span>
              <span className="text-slate-300 dark:text-slate-600">•</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {codeLines.length} lines
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {languageSnippets.map((snippet) => (
                  <button
                    key={snippet.id}
                    type="button"
                    onClick={() => handleSnippetSelect(snippet.id)}
                    className={`px-2.5 py-1 rounded text-xs transition cursor-pointer ${
                      selectedSnippetId === snippet.id
                        ? "bg-amber-100 dark:bg-amber-500/15 text-amber-900 dark:text-amber-300 border border-amber-400/70 dark:border-amber-500/40 font-medium shadow-xs dark:shadow-[0_0_12px_-4px_rgba(245,158,11,0.5)]"
                        : "bg-white dark:bg-[#05070E] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    {snippet.label}
                  </button>
                ))}
              </div>

              <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-800" />

              {/* Code Theme Selector */}
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="hidden md:inline font-medium">Code Theme</span>
                <select
                  aria-label="Code Theme"
                  value={codeTheme}
                  onChange={(e) => setCodeTheme(e.target.value as CodeThemeId)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#05070E] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500/60 cursor-pointer"
                >
                  {CODE_THEME_LIST.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Line-Numbered Code Editor (Scoped VS Code Theme + Syntax Highlighting) */}
          <div
            className="relative flex-1 min-h-0 flex font-mono text-[13px] leading-6 overflow-hidden transition-colors"
            style={{ backgroundColor: activeCodeTheme.editorBg }}
          >
            {/* Contrast Gutter */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-12 shrink-0 select-none py-4 border-r text-right overflow-hidden transition-colors"
              style={{
                backgroundColor: activeCodeTheme.gutterBg,
                borderRightColor: activeCodeTheme.gutterBorder,
              }}
            >
              {codeLines.map((_, idx) => {
                const lineNum = idx + 1;
                const isActive = activeLine === lineNum;
                return (
                  <div
                    key={lineNum}
                    className={`pr-3 h-6 text-xs leading-6 tabular-nums transition-colors ${
                      isActive ? "font-bold border-l-[3px]" : ""
                    }`}
                    style={
                      isActive
                        ? {
                            backgroundColor: activeCodeTheme.activeGutterBg,
                            color: activeCodeTheme.activeGutterColor,
                            borderLeftColor: activeCodeTheme.activeAccentColor,
                          }
                        : { color: activeCodeTheme.lineNumberColor }
                    }
                  >
                    {lineNum}
                  </div>
                );
              })}
            </div>

            {/* Code + Syntax Highlighting + Rainbow Brackets + Floating "Line N Locked" Tag */}
            <div className="relative flex-1 min-w-0 overflow-hidden">
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="absolute inset-0 py-4 pointer-events-none overflow-hidden whitespace-pre"
              >
                {codeLines.map((lineText, idx) => {
                  const lineNum = idx + 1;
                  const isActive = activeLine === lineNum;
                  const tokens = highlightedLines[idx] ?? [];
                  return (
                    <div
                      key={lineNum}
                      className={`relative h-6 px-4 leading-6 transition-colors ${
                        isActive ? "border-l-[3px]" : ""
                      }`}
                      style={
                        isActive
                          ? {
                              backgroundColor: activeCodeTheme.activeLineBg,
                              borderLeftColor: activeCodeTheme.activeAccentColor,
                            }
                          : undefined
                      }
                    >
                      {tokens.length > 0 ? (
                        tokens.map((tok, tIdx) => (
                          <span
                            key={tIdx}
                            className={tok.type === "comment" ? "italic" : undefined}
                            style={{ color: getTokenColor(tok.type) }}
                          >
                            {tok.text}
                          </span>
                        ))
                      ) : (
                        <span>{lineText || " "}</span>
                      )}
                      {isActive && (
                        <span
                          className="absolute right-4 top-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold shadow-xs"
                          style={{
                            backgroundColor: activeCodeTheme.lockBadgeBg,
                            borderColor: activeCodeTheme.lockBadgeBorder,
                            color: activeCodeTheme.lockBadgeText,
                          }}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          Line {lineNum} Locked
                        </span>
                      )}
                    </div>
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
                style={{
                  color: "transparent",
                  caretColor: activeCodeTheme.activeAccentColor,
                }}
                className="relative z-10 w-full h-full resize-none bg-transparent px-4 py-4 font-mono text-[13px] leading-6 focus:outline-none whitespace-pre overflow-auto selection:bg-sky-500/25"
                aria-label="Code editor"
              />
            </div>
          </div>
        </section>
        ) : (
        <section className="lg:col-span-7 min-h-[440px] lg:min-h-0 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0A0F1C] overflow-hidden shadow-sm dark:shadow-2xl transition-colors">
          {/* Theory Setup Header */}
          <div className="shrink-0 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50 dark:bg-[#0D1322] px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span className="font-semibold text-slate-900 dark:text-white">
                Theory Viva Setup
              </span>
              <span className="text-slate-300 dark:text-slate-600">•</span>
              <span className="text-slate-500 dark:text-slate-400">
                CS &amp; Engineering Oral Exam
              </span>
            </div>
            <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/35 text-[11px] font-medium text-amber-900 dark:text-amber-200">
              {activeTheoryTopic || "Custom Notes"}
            </span>
          </div>

          {/* Theory Setup Body */}
          <div className="flex-1 min-h-0 p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto">
            {/* Subject Selector */}
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                1. Choose Subject
              </div>
              <div className="flex flex-wrap gap-2">
                {THEORY_SUBJECTS.map((subj) => {
                  const isSelected = subj.id === activeTheorySubject.id;
                  return (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => {
                        setSelectedSubjectId(subj.id);
                        setSelectedTopic(subj.topics[0]);
                        setCustomTopic("");
                        resetSession();
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                        isSelected
                          ? "bg-amber-100 dark:bg-amber-500/15 border-amber-400 dark:border-amber-500/45 text-amber-950 dark:text-amber-200 shadow-xs"
                          : "bg-slate-50 dark:bg-[#05070E] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      {subj.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Focus Topic Chips */}
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                2. Focus Topic ({activeTheorySubject.label})
              </div>
              <div className="flex flex-wrap gap-2">
                {activeTheorySubject.topics.map((topic) => {
                  const isActive = !customTopic.trim() && selectedTopic === topic;
                  return (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => {
                        setSelectedTopic(topic);
                        setCustomTopic("");
                        resetSession();
                      }}
                      className={`px-3 py-1.5 rounded-md border text-xs transition cursor-pointer ${
                        isActive
                          ? "bg-amber-500 text-slate-950 border-amber-500 font-semibold shadow-xs"
                          : "bg-slate-50 dark:bg-[#05070E] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      {topic}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Topic Input */}
            <div>
              <label
                htmlFor="custom-topic-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Or enter a custom topic
              </label>
              <input
                id="custom-topic-input"
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="e.g., Virtual Memory, Red-Black Trees, BCNF vs 3NF, TCP Handshake..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-amber-500 dark:focus:border-amber-500/60"
              />
            </div>

            {/* Combined Drag-and-Drop Notes Upload + Textarea */}
            <div className="flex-1 flex flex-col min-h-[170px] gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="theory-notes-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  3. Syllabus or lecture notes (optional)
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  {(uploadedFileName || theoryNotes.length > 0) && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      <FileText className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                      <span className="max-w-[140px] truncate">
                        {uploadedFileName ?? "Pasted notes"}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span>{theoryNotes.length.toLocaleString()} chars</span>
                    </span>
                  )}

                  {(uploadedFileName || theoryNotes.length > 0 || notesUploadNotice) && (
                    <button
                      type="button"
                      onClick={clearTheoryNotes}
                      className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}

                  <input
                    ref={notesFileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleNotesFile(file);
                    }}
                  />
                  <button
                    type="button"
                    disabled={isExtractingPdf}
                    onClick={() => notesFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#05070E] hover:border-amber-400 dark:hover:border-amber-500/50 disabled:opacity-50 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                    Browse .pdf / .txt / .md / .csv
                  </button>
                </div>
              </div>

              {isExtractingPdf && (
                <div className="rounded-md border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <span className="h-3.5 w-3.5 rounded-full border-2 border-amber-500 border-t-transparent animate-spin shrink-0" />
                  <span>Extracting text from PDF...</span>
                </div>
              )}

              {notesUploadNotice && (
                <div className="rounded-md border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>{notesUploadNotice}</span>
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingNotes(true);
                }}
                onDragLeave={() => setIsDraggingNotes(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingNotes(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleNotesFile(file);
                }}
                className={`relative flex-1 flex flex-col rounded-lg border-2 border-dashed transition ${
                  isDraggingNotes
                    ? "border-amber-500 bg-amber-50/70 dark:bg-amber-500/10"
                    : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E]"
                }`}
              >
                <textarea
                  id="theory-notes-input"
                  value={theoryNotes}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.length > MAX_NOTES_CHARS) {
                      setTheoryNotes(val.slice(0, MAX_NOTES_CHARS));
                      setNotesUploadNotice(
                        `Capped at ${MAX_NOTES_CHARS.toLocaleString()} characters for fast grading.`
                      );
                    } else {
                      setTheoryNotes(val);
                    }
                  }}
                  placeholder="Drag & drop a .pdf, .txt, .md, or .csv file here — or paste short lecture notes / syllabus bullets..."
                  className="flex-1 w-full bg-transparent px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none resize-none"
                />
              </div>
            </div>

            {phase === "idle" && (
              <div className="pt-1 flex items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800/80">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Ready:{" "}
                  <strong className="font-medium text-slate-800 dark:text-slate-200">
                    {activeTheoryTopic || "Custom Notes"}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void startViva()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs sm:text-sm transition cursor-pointer shadow-xs"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Start Theory Viva
                </button>
              </div>
            )}
          </div>
        </section>
        )}

        {/* 3. Examiner Console (Right) */}
        <section className="lg:col-span-5 min-h-0 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0A0F1C] overflow-hidden shadow-sm dark:shadow-2xl transition-colors">
          {/* Console Header */}
          <div className="shrink-0 border-b border-slate-200 dark:border-slate-800/90 bg-slate-50 dark:bg-[#0D1322] px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                Examiner Console
              </span>
              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => setAutoReadQuestions((prev) => !prev)}
                  title="Automatically read new questions aloud"
                  className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border transition cursor-pointer ${
                    autoReadQuestions
                      ? "bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/35"
                      : "bg-white dark:bg-[#05070E] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <Volume2 className="w-3 h-3" />
                  <span>Auto-read</span>
                </button>
              )}
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={resetSession}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#05070E] transition cursor-pointer"
                  title="Reset session"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>

            {/* Crisp Monospace Countdown Pill */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded font-mono tabular-nums text-xs font-semibold border transition-colors ${
                timerStage === "urgent"
                  ? "bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/50 animate-pulse"
                  : timerStage === "warn"
                  ? "bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40"
                  : timerStage === "safe"
                  ? "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/35"
                  : "bg-white dark:bg-[#05070E] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{String(secondsLeft).padStart(2, "0")}s</span>
            </div>
          </div>

          {/* Smooth 60s Horizontal Timer Bar */}
          <div className="shrink-0 h-1.5 w-full bg-slate-100 dark:bg-[#05070E] border-b border-slate-200 dark:border-slate-800/80 overflow-hidden">
            <div
              className={`h-full transition-[width,background-color] duration-500 ease-linear ${
                timerStage === "urgent"
                  ? "bg-rose-500 animate-pulse"
                  : timerStage === "warn"
                  ? "bg-amber-500 dark:bg-amber-400"
                  : timerStage === "safe"
                  ? "bg-emerald-500 dark:bg-emerald-400"
                  : "bg-slate-200 dark:bg-slate-800"
              }`}
              style={{ width: phase === "answering" ? `${timerProgressPct}%` : "0%" }}
            />
          </div>

          {/* Console Body */}
          <div className="flex-1 min-h-0 p-4 flex flex-col gap-3.5 overflow-y-auto">
            {errorMsg && (
              <div className="animate-panel-enter rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Idle State */}
            {phase === "idle" && (
              <div
                key="idle"
                className="animate-panel-enter flex-1 flex flex-col items-center justify-center text-center py-8 px-4"
              >
                <div className="h-11 w-11 rounded-xl bg-amber-100 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 flex items-center justify-center text-amber-700 dark:text-amber-400 mb-3.5">
                  <Play className="w-5 h-5" />
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white mb-1.5">
                  {sessionLength}-question{" "}
                  {mode === "theory" ? "Theory" : LANGUAGE_LABELS[language]} oral defense
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xs mb-5 leading-relaxed">
                  {mode === "theory" ? (
                    <>
                      The examiner tests{" "}
                      <span className="text-slate-900 dark:text-slate-200 font-medium">
                        {activeTheoryTopic || "your lecture notes"}
                      </span>{" "}
                      with a 60-second clock in{" "}
                      <span className="text-slate-900 dark:text-slate-200 font-medium">
                        {difficulty === "strict" ? "Strict" : "Easy"}
                      </span>{" "}
                      mode.
                    </>
                  ) : (
                    <>
                      The examiner locks onto one line at a time with a 60-second clock in{" "}
                      <span className="text-slate-900 dark:text-slate-200 font-medium">
                        {difficulty === "strict" ? "Strict" : "Easy"}
                      </span>{" "}
                      mode.
                    </>
                  )}
                </p>

                {/* Language Mismatch Warning Banner */}
                {detectedMismatch && (
                  <div className="w-full max-w-sm mb-4 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2.5 text-left flex flex-col gap-2">
                    <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        This looks like{" "}
                        <strong className="font-semibold text-amber-950 dark:text-amber-100">
                          {LANGUAGE_LABELS[detectedMismatch]}
                        </strong>{" "}
                        code, but{" "}
                        <strong className="font-semibold text-amber-950 dark:text-amber-100">
                          {LANGUAGE_LABELS[language]}
                        </strong>{" "}
                        is selected.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchToDetectedLanguage(detectedMismatch)}
                      className="self-start px-2.5 py-1 rounded-md bg-amber-200/70 dark:bg-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/30 text-amber-950 dark:text-amber-200 border border-amber-400/70 dark:border-amber-500/40 text-xs font-medium transition cursor-pointer"
                    >
                      Switch to {LANGUAGE_LABELS[detectedMismatch]}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void startViva()}
                  disabled={detectedMismatch !== null}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition cursor-pointer shadow-sm dark:shadow-lg dark:shadow-amber-500/10"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Start Viva
                </button>
              </div>
            )}

            {/* Loading Question Skeleton */}
            {phase === "loading_question" && (
              <div key="loading_question" className="animate-panel-enter space-y-3 py-4">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] p-4 space-y-2.5 animate-pulse">
                  <div className="flex items-center justify-between">
                    <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                    <div className="h-4 w-14 rounded bg-amber-200 dark:bg-amber-500/20" />
                  </div>
                  <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
                <div className="h-28 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E]/70 animate-pulse" />
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                  Examiner is locking onto a line...
                </p>
              </div>
            )}

            {/* Active Defense & Grading States */}
            {(phase === "answering" || phase === "grading" || phase === "graded") && (
              <div key={phase} className="animate-panel-enter flex flex-col gap-3.5">
                {/* Question Card */}
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                      Examiner prompt
                    </span>
                    <div className="flex items-center gap-1.5">
                      {ttsSupported && (
                        <button
                          type="button"
                          onClick={() =>
                            isSpeaking ? stopSpeaking() : speakQuestion(currentQuestion)
                          }
                          aria-label={isSpeaking ? "Stop reading question" : "Listen to question"}
                          title={isSpeaking ? "Stop reading" : "Read question aloud"}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition cursor-pointer ${
                            isSpeaking
                              ? "bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/40"
                              : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400 dark:hover:border-amber-500/50"
                          }`}
                        >
                          {isSpeaking ? (
                            <>
                              <VolumeX className="w-3 h-3" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      )}
                      {mode === "theory" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-500/35">
                          {activeTheoryTopic || "Theory"}
                        </span>
                      ) : (
                        activeLine !== null && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-500/35">
                            <Lock className="w-2.5 h-2.5" />
                            Line {activeLine}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {currentQuestion}
                  </p>
                </div>

                {/* Answering State */}
                {phase === "answering" && (
                  <div className="flex flex-col gap-2.5">
                    <div className="relative">
                      <textarea
                        value={answer}
                        onChange={(e) => {
                          setAnswer(e.target.value);
                          finalTranscriptRef.current = e.target.value;
                        }}
                        onKeyDown={(e) => {
                          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                            e.preventDefault();
                            void submitAnswer();
                          }
                        }}
                        disabled={secondsLeft <= 0}
                        rows={5}
                        placeholder="Explain your reasoning before the 60s clock hits zero..."
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#05070E] px-3.5 py-2.5 pr-12 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-amber-500 dark:focus:border-amber-500/60 resize-none disabled:opacity-60"
                      />

                      {/* Unmistakable Pulsing Mic Button */}
                      <button
                        type="button"
                        onClick={toggleListening}
                        disabled={!speechSupported || secondsLeft <= 0}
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
                            ? "bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-50"
                            : isListening
                            ? "bg-rose-100 dark:bg-rose-500/25 text-rose-700 dark:text-rose-200 border-rose-400 ring-2 ring-rose-500/40 animate-pulse cursor-pointer"
                            : "bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 cursor-pointer"
                        }`}
                      >
                        {isListening && (
                          <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-rose-500 dark:bg-rose-400 ring-2 ring-white dark:ring-[#05070E]" />
                        )}
                        {speechSupported ? (
                          <Mic className="w-4 h-4" />
                        ) : (
                          <MicOff className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                      <span>Press Ctrl+Enter to submit</span>
                      {speechSupported && (
                        <span>{isListening ? "Mic active" : "Voice ready"}</span>
                      )}
                    </div>

                    {isListening && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/35 text-xs text-rose-800 dark:text-rose-200">
                        <span className="h-2 w-2 rounded-full bg-rose-500 dark:bg-rose-400 animate-ping" />
                        <span className="font-medium">Listening (en-IN)...</span>
                        {interimTranscript && (
                          <span className="text-rose-700/80 dark:text-rose-300/80 truncate italic">
                            “{interimTranscript}”
                          </span>
                        )}
                      </div>
                    )}

                    {micError && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/35 text-xs text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>{micError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => void submitAnswer()}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        Submit Answer
                      </button>
                      <button
                        type="button"
                        onClick={() => void submitAnswer("I don't know.")}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition cursor-pointer"
                      >
                        <HelpCircle className="w-4 h-4 text-slate-400" />
                        I don&apos;t know
                      </button>
                    </div>
                  </div>
                )}

                {/* Grading Skeleton Shimmer */}
                {phase === "grading" && (
                  <div className="space-y-3">
                    {timedOutThisRound && (
                      <div className="rounded-lg border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>Time expired — auto-submitting response for grading.</span>
                      </div>
                    )}
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] p-4 space-y-3 animate-pulse">
                      <div className="flex items-center justify-between">
                        <div className="h-5 w-32 rounded-full bg-slate-200 dark:bg-slate-800" />
                        <div className="h-8 w-16 rounded-lg bg-slate-200 dark:bg-slate-800" />
                      </div>
                      <div className="flex gap-2">
                        <div className="h-6 w-28 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                        <div className="h-6 w-36 rounded bg-slate-200/80 dark:bg-slate-800/80" />
                      </div>
                      <div className="h-16 w-full rounded-lg bg-emerald-100/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20" />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                      Evaluating defense against Line {activeLine}...
                    </p>
                  </div>
                )}

                {/* Executive Rubric Verdict Card */}
                {phase === "graded" && gradeResult && (
                  <div className="flex flex-col gap-3">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 ${
                            gradeResult.score >= 7
                              ? "text-emerald-600 dark:text-emerald-400"
                              : gradeResult.score >= 4
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                            Verdict {timedOutThisRound ? "• Timed out" : ""}
                          </div>
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                              gradeResult.score >= 7
                                ? "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/35"
                                : gradeResult.score >= 4
                                ? "bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/35"
                                : "bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/35"
                            }`}
                          >
                            {gradeResult.verdict}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const latest = history[history.length - 1];
                            if (!latest) return;
                            downloadVivaReportTxt({
                              mode,
                              subjectOrLanguage:
                                mode === "theory"
                                  ? activeTheoryTopic || "Theory Viva"
                                  : LANGUAGE_LABELS[language],
                              difficulty,
                              turns: [latest],
                            });
                          }}
                          title="Export this Q&A (.txt)"
                          aria-label="Export this Q&A (.txt)"
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-amber-400 dark:hover:border-amber-500/50 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                        <div
                          className={`px-3.5 py-1.5 rounded-lg font-mono tabular-nums text-xl font-bold border ${
                            gradeResult.score >= 7
                              ? "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/35"
                              : gradeResult.score >= 4
                              ? "bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/35"
                              : "bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/35"
                          }`}
                        >
                          {gradeResult.score}/10
                        </div>
                      </div>
                    </div>

                    {/* Compact Missed Points Chips */}
                    {gradeResult.missed.length > 0 && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E]/85 p-3.5">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                          Missed Points
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {gradeResult.missed.map((point, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-start gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 leading-snug"
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400 mt-1.5 shrink-0" />
                              <span>{point}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Subtly Tinted Model Answer Block */}
                    <div className="rounded-lg border border-emerald-300 dark:border-emerald-500/25 border-l-[3px] border-l-emerald-500 dark:border-l-emerald-400 bg-emerald-50 dark:bg-emerald-500/5 p-3.5">
                      <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 mb-1">
                        Model Answer
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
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
              </div>
            )}
          </div>
        </section>
      </main>

      {/* 4. End-of-Session Scorecard Modal */}
      {showScorecard && scorecardSummary && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-[#05070E]/85 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scorecard-title"
        >
          <div className="animate-panel-enter w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0A0F1C] shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1322] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-amber-100 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 flex items-center justify-center text-amber-700 dark:text-amber-400">
                  <Trophy className="w-4 h-4" />
                </div>
                <div>
                  <h2 id="scorecard-title" className="text-sm font-semibold text-slate-900 dark:text-white">
                    Session Scorecard
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {mode === "theory"
                      ? activeTheoryTopic || "Theory Viva"
                      : LANGUAGE_LABELS[language]}{" "}
                    • {difficulty === "strict" ? "Strict" : "Easy"} mode
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowScorecard(false)}
                className="p-1.5 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close scorecard"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Overall Average + Pass/Borderline/Fail Stamp */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E] p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                    Overall average
                  </div>
                  <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {scorecardSummary.avgFormatted}
                    <span className="text-sm text-slate-400 dark:text-slate-500 font-normal"> / 10</span>
                  </div>
                </div>
                <span
                  className={`px-3.5 py-1 rounded-md font-mono text-xs font-bold uppercase tracking-wider border ${
                    scorecardSummary.status === "Pass"
                      ? "bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40"
                      : scorecardSummary.status === "Borderline"
                      ? "bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40"
                      : "bg-rose-100 dark:bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/40"
                  }`}
                >
                  {scorecardSummary.status}
                </span>
              </div>

              {/* Per-Question Mini Score Bars */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05070E]/85 p-3.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                  Per-question breakdown
                </div>
                <div className="space-y-2.5">
                  {history.map((turn, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            Q{idx + 1}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-mono text-[11px]">
                            {mode === "theory" ? "Theory" : `Line ${turn.line}`}
                          </span>
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            {turn.verdict}
                          </span>
                        </div>
                        <span
                          className={`font-mono tabular-nums font-semibold shrink-0 ${
                            turn.score >= 7
                              ? "text-emerald-700 dark:text-emerald-300"
                              : turn.score >= 4
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {turn.score}/10
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-900 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            turn.score >= 7
                              ? "bg-emerald-500 dark:bg-emerald-400"
                              : turn.score >= 4
                              ? "bg-amber-500 dark:bg-amber-400"
                              : "bg-rose-500 dark:bg-rose-400"
                          }`}
                          style={{ width: `${Math.max(4, (turn.score / 10) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Weakest Concept Takeaway */}
              <div className="rounded-lg border border-amber-300 dark:border-amber-500/25 border-l-[3px] border-l-amber-500 dark:border-l-amber-400 bg-amber-50 dark:bg-amber-500/5 p-3.5">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 mb-1">
                  Weakest concept (
                  {mode === "theory"
                    ? `Q${history.indexOf(scorecardSummary.weakestTurn) + 1}`
                    : `Line ${scorecardSummary.weakestTurn?.line ?? 1}`}
                  )
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {scorecardSummary.topTakeaway}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={resetSession}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm transition cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Run Another Viva
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadVivaReportTxt({
                      mode,
                      subjectOrLanguage:
                        mode === "theory"
                          ? activeTheoryTopic || "Theory Viva"
                          : LANGUAGE_LABELS[language],
                      difficulty,
                      turns: history,
                      overallLabel: scorecardSummary.status,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition cursor-pointer"
                >
                  <Download className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  Export .txt
                </button>
                <button
                  type="button"
                  onClick={() => setShowScorecard(false)}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium transition cursor-pointer"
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
