export type CodeThemeId = "dark-plus" | "monokai" | "dracula" | "github-light";

export interface SyntaxTokenPalette {
  keyword: string;
  type: string;
  function: string;
  string: string;
  number: string;
  comment: string;
  directive: string;
  operator: string;
  bracket0: string;
  bracket1: string;
  bracket2: string;
}

export interface CodeThemePreset {
  id: CodeThemeId;
  label: string;
  editorBg: string;
  gutterBg: string;
  gutterBorder: string;
  lineNumberColor: string;
  textColor: string;
  activeGutterBg: string;
  activeGutterColor: string;
  activeLineBg: string;
  activeAccentColor: string;
  lockBadgeBg: string;
  lockBadgeBorder: string;
  lockBadgeText: string;
  tokens: SyntaxTokenPalette;
}

export const CODE_THEMES: Record<CodeThemeId, CodeThemePreset> = {
  "dark-plus": {
    id: "dark-plus",
    label: "Dark+",
    editorBg: "#1E1E1E",
    gutterBg: "#181818",
    gutterBorder: "#2B2B2B",
    lineNumberColor: "#858585",
    textColor: "#D4D4D4",
    activeGutterBg: "rgba(245, 158, 11, 0.16)",
    activeGutterColor: "#FCD34D",
    activeLineBg: "rgba(245, 158, 11, 0.11)",
    activeAccentColor: "#F59E0B",
    lockBadgeBg: "rgba(245, 158, 11, 0.18)",
    lockBadgeBorder: "rgba(251, 191, 36, 0.45)",
    lockBadgeText: "#FDE68A",
    tokens: {
      keyword: "#C586C0",
      type: "#569CD6",
      function: "#DCDCAA",
      string: "#CE9178",
      number: "#B5CEA8",
      comment: "#6A9955",
      directive: "#C586C0",
      operator: "#D4D4D4",
      bracket0: "#FFD700",
      bracket1: "#DA70D6",
      bracket2: "#179FFF",
    },
  },
  monokai: {
    id: "monokai",
    label: "Monokai",
    editorBg: "#272822",
    gutterBg: "#21221D",
    gutterBorder: "#3B3A32",
    lineNumberColor: "#75715E",
    textColor: "#F8F8F2",
    activeGutterBg: "rgba(253, 151, 31, 0.2)",
    activeGutterColor: "#FD971F",
    activeLineBg: "rgba(253, 151, 31, 0.13)",
    activeAccentColor: "#FD971F",
    lockBadgeBg: "rgba(253, 151, 31, 0.2)",
    lockBadgeBorder: "rgba(253, 151, 31, 0.5)",
    lockBadgeText: "#FFE0B2",
    tokens: {
      keyword: "#F92672",
      type: "#66D9EF",
      function: "#A6E22E",
      string: "#E6DB74",
      number: "#AE81FF",
      comment: "#75715E",
      directive: "#F92672",
      operator: "#F8F8F2",
      bracket0: "#FFD866",
      bracket1: "#FF6188",
      bracket2: "#78DCE8",
    },
  },
  dracula: {
    id: "dracula",
    label: "Dracula",
    editorBg: "#282A36",
    gutterBg: "#21222C",
    gutterBorder: "#383A4B",
    lineNumberColor: "#6272A4",
    textColor: "#F8F8F2",
    activeGutterBg: "rgba(189, 147, 249, 0.2)",
    activeGutterColor: "#8BE9FD",
    activeLineBg: "rgba(189, 147, 249, 0.14)",
    activeAccentColor: "#BD93F9",
    lockBadgeBg: "rgba(189, 147, 249, 0.22)",
    lockBadgeBorder: "rgba(139, 233, 253, 0.45)",
    lockBadgeText: "#8BE9FD",
    tokens: {
      keyword: "#FF79C6",
      type: "#8BE9FD",
      function: "#50FA7B",
      string: "#F1FA8C",
      number: "#BD93F9",
      comment: "#6272A4",
      directive: "#FF79C6",
      operator: "#FF79C6",
      bracket0: "#F1FA8C",
      bracket1: "#FF79C6",
      bracket2: "#8BE9FD",
    },
  },
  "github-light": {
    id: "github-light",
    label: "GitHub Light",
    editorBg: "#FFFFFF",
    gutterBg: "#F6F8FA",
    gutterBorder: "#D0D7DE",
    lineNumberColor: "#6E7781",
    textColor: "#24292F",
    activeGutterBg: "#FEF3C7",
    activeGutterColor: "#B45309",
    activeLineBg: "#FFF8C5",
    activeAccentColor: "#D97706",
    lockBadgeBg: "#FEF3C7",
    lockBadgeBorder: "#F59E0B",
    lockBadgeText: "#92400E",
    tokens: {
      keyword: "#CF222E",
      type: "#0550AE",
      function: "#8250DF",
      string: "#0A3069",
      number: "#0550AE",
      comment: "#6E7781",
      directive: "#CF222E",
      operator: "#24292F",
      bracket0: "#B45309",
      bracket1: "#9333EA",
      bracket2: "#0284C7",
    },
  },
};

export const CODE_THEME_LIST: CodeThemePreset[] = [
  CODE_THEMES["dark-plus"],
  CODE_THEMES.monokai,
  CODE_THEMES.dracula,
  CODE_THEMES["github-light"],
];
