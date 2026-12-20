import type { VivaLanguage } from "./viva";

export type SyntaxTokenType =
  | "plain"
  | "keyword"
  | "type"
  | "function"
  | "string"
  | "number"
  | "comment"
  | "directive"
  | "bracket0"
  | "bracket1"
  | "bracket2";

export interface SyntaxToken {
  text: string;
  type: SyntaxTokenType;
}

const C_KEYWORDS = new Set([
  "if",
  "else",
  "for",
  "while",
  "do",
  "switch",
  "case",
  "default",
  "break",
  "continue",
  "return",
  "sizeof",
  "struct",
  "typedef",
  "enum",
  "union",
  "const",
  "static",
  "extern",
  "volatile",
  "NULL",
]);

const C_TYPES = new Set([
  "void",
  "int",
  "char",
  "short",
  "long",
  "float",
  "double",
  "unsigned",
  "signed",
  "size_t",
  "bool",
]);

const PYTHON_KEYWORDS = new Set([
  "def",
  "class",
  "if",
  "elif",
  "else",
  "for",
  "while",
  "in",
  "not",
  "and",
  "or",
  "is",
  "return",
  "yield",
  "import",
  "from",
  "as",
  "try",
  "except",
  "finally",
  "raise",
  "with",
  "pass",
  "break",
  "continue",
  "lambda",
  "None",
  "True",
  "False",
]);

const PYTHON_TYPES = new Set(["int", "str", "float", "bool", "list", "dict", "set", "tuple"]);

const JAVA_KEYWORDS = new Set([
  "public",
  "private",
  "protected",
  "class",
  "interface",
  "extends",
  "implements",
  "static",
  "final",
  "volatile",
  "synchronized",
  "if",
  "else",
  "for",
  "while",
  "do",
  "switch",
  "case",
  "break",
  "continue",
  "return",
  "new",
  "this",
  "super",
  "import",
  "package",
  "try",
  "catch",
  "finally",
  "throw",
  "throws",
  "null",
  "true",
  "false",
]);

const JAVA_TYPES = new Set([
  "void",
  "int",
  "long",
  "double",
  "float",
  "boolean",
  "char",
  "byte",
  "short",
  "String",
  "Object",
  "Integer",
  "List",
  "Map",
  "Set",
]);

const SQL_KEYWORDS = new Set([
  "SELECT",
  "FROM",
  "WHERE",
  "WITH",
  "AS",
  "JOIN",
  "INNER",
  "LEFT",
  "RIGHT",
  "FULL",
  "ON",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "NULL",
  "ORDER",
  "BY",
  "ASC",
  "DESC",
  "GROUP",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "OVER",
  "PARTITION",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "CREATE",
  "TABLE",
  "PRIMARY",
  "KEY",
  "DISTINCT",
  "UNION",
  "ALL",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
]);

const SQL_TYPES = new Set([
  "INT",
  "INTEGER",
  "BIGINT",
  "VARCHAR",
  "TEXT",
  "BOOLEAN",
  "DATE",
  "TIMESTAMP",
  "DECIMAL",
  "NUMERIC",
]);

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isIdentChar(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9");
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function bracketTypeForDepth(depth: number): SyntaxTokenType {
  const mod = ((depth % 3) + 3) % 3;
  if (mod === 0) return "bracket0";
  if (mod === 1) return "bracket1";
  return "bracket2";
}

function pushToken(tokens: SyntaxToken[], text: string, type: SyntaxTokenType): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === type && type === "plain") {
    last.text += text;
  } else {
    tokens.push({ text, type });
  }
}

export function tokenizeCodeLines(lines: string[], language: VivaLanguage): SyntaxToken[][] {
  let inBlockComment = false;
  let bracketDepth = 0;

  return lines.map((line) => {
    const tokens: SyntaxToken[] = [];
    let i = 0;
    const len = line.length;

    while (i < len) {
      if (inBlockComment) {
        const endIdx = line.indexOf("*/", i);
        if (endIdx === -1) {
          pushToken(tokens, line.slice(i), "comment");
          i = len;
        } else {
          pushToken(tokens, line.slice(i, endIdx + 2), "comment");
          i = endIdx + 2;
          inBlockComment = false;
        }
        continue;
      }

      const ch = line[i];

      // C preprocessor directives (#include, #define, etc.)
      if (language === "c" && ch === "#" && line.slice(0, i).trim() === "") {
        // Highlight directive keyword (#include) and any <header.h> or "header.h"
        let j = i + 1;
        while (j < len && isIdentChar(line[j])) j++;
        pushToken(tokens, line.slice(i, j), "directive");
        i = j;
        continue;
      }

      // Python decorators (@lru_cache)
      if (language === "python" && ch === "@") {
        let j = i + 1;
        while (j < len && (isIdentChar(line[j]) || line[j] === ".")) j++;
        pushToken(tokens, line.slice(i, j), "directive");
        i = j;
        continue;
      }

      // Line comments
      if (
        ((language === "c" || language === "java") && ch === "/" && line[i + 1] === "/") ||
        (language === "python" && ch === "#") ||
        (language === "sql" && ch === "-" && line[i + 1] === "-")
      ) {
        pushToken(tokens, line.slice(i), "comment");
        break;
      }

      // Block comments (C, Java, SQL)
      if (language !== "python" && ch === "/" && line[i + 1] === "*") {
        const endIdx = line.indexOf("*/", i + 2);
        if (endIdx === -1) {
          pushToken(tokens, line.slice(i), "comment");
          inBlockComment = true;
          break;
        } else {
          pushToken(tokens, line.slice(i, endIdx + 2), "comment");
          i = endIdx + 2;
          continue;
        }
      }

      // Strings ("..." or '...')
      if (ch === '"' || ch === "'") {
        const quote = ch;
        let j = i + 1;
        while (j < len) {
          if (line[j] === "\\" && j + 1 < len) {
            j += 2;
            continue;
          }
          if (line[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        pushToken(tokens, line.slice(i, j), "string");
        i = j;
        continue;
      }

      // C #include <stdio.h> angle-bracket header path
      if (language === "c" && ch === "<" && line.trimStart().startsWith("#include")) {
        const closeIdx = line.indexOf(">", i + 1);
        if (closeIdx !== -1) {
          pushToken(tokens, line.slice(i, closeIdx + 1), "string");
          i = closeIdx + 1;
          continue;
        }
      }

      // Rainbow Brackets
      if (ch === "(" || ch === "{" || ch === "[") {
        pushToken(tokens, ch, bracketTypeForDepth(bracketDepth));
        bracketDepth++;
        i++;
        continue;
      }
      if (ch === ")" || ch === "}" || ch === "]") {
        bracketDepth = Math.max(0, bracketDepth - 1);
        pushToken(tokens, ch, bracketTypeForDepth(bracketDepth));
        i++;
        continue;
      }

      // Numbers
      if (isDigit(ch)) {
        let j = i + 1;
        while (j < len && (isIdentChar(line[j]) || line[j] === ".")) j++;
        pushToken(tokens, line.slice(i, j), "number");
        i = j;
        continue;
      }

      // Identifiers (keywords, types, functions, plain)
      if (isIdentStart(ch)) {
        let j = i + 1;
        while (j < len && isIdentChar(line[j])) j++;
        const word = line.slice(i, j);

        // Look ahead for function call '('
        let k = j;
        while (k < len && line[k] === " ") k++;
        const isCall = line[k] === "(";

        let tokenType: SyntaxTokenType = "plain";
        if (language === "c") {
          if (C_KEYWORDS.has(word)) tokenType = "keyword";
          else if (C_TYPES.has(word)) tokenType = "type";
          else if (isCall) tokenType = "function";
        } else if (language === "python") {
          if (PYTHON_KEYWORDS.has(word)) tokenType = "keyword";
          else if (PYTHON_TYPES.has(word)) tokenType = "type";
          else if (isCall) tokenType = "function";
        } else if (language === "java") {
          if (JAVA_KEYWORDS.has(word)) tokenType = "keyword";
          else if (JAVA_TYPES.has(word) || /^[A-Z][A-Za-z0-9_]*$/.test(word)) tokenType = "type";
          else if (isCall) tokenType = "function";
        } else if (language === "sql") {
          const upper = word.toUpperCase();
          if (SQL_KEYWORDS.has(upper)) tokenType = "keyword";
          else if (SQL_TYPES.has(upper)) tokenType = "type";
          else if (isCall) tokenType = "function";
        }

        pushToken(tokens, word, tokenType);
        i = j;
        continue;
      }

      pushToken(tokens, ch, "plain");
      i++;
    }

    return tokens;
  });
}
