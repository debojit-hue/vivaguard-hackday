export type VivaMode = "code" | "theory";

export type VivaLanguage = "c" | "python" | "sql" | "java";

export type VivaDifficulty = "easy" | "strict";

export interface VivaHistoryTurn {
  question: string;
  line: number;
  answer: string;
  score: number;
  verdict: string;
}

export interface VivaQuestionRequest {
  action: "question";
  mode?: VivaMode;
  code?: string;
  topic?: string;
  notes?: string;
  language?: VivaLanguage;
  difficulty?: VivaDifficulty;
  history?: VivaHistoryTurn[];
}

export interface VivaGradeRequest {
  action: "grade";
  mode?: VivaMode;
  code?: string;
  topic?: string;
  notes?: string;
  language?: VivaLanguage;
  difficulty?: VivaDifficulty;
  question: string;
  line: number;
  answer: string;
  history?: VivaHistoryTurn[];
}

export type VivaRequest = VivaQuestionRequest | VivaGradeRequest;

export interface VivaQuestionResponse {
  question: string;
  line: number;
}

export interface VivaGradeResponse {
  score: number;
  verdict: string;
  missed: string[];
  model_answer: string;
  next_question: string;
  next_line: number;
}

export interface VivaApiError {
  error: string;
}
