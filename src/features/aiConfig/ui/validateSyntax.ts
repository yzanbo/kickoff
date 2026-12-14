// 保存前の書き方の誤りの検査（JSON・JSONC・TOML）。Copilot などの JSONC のコメントと末尾カンマは誤りにしない
import { parse as parseToml } from "smol-toml";
import type { AiConfigFormat } from "@shared/aiConfig/types";

export interface SyntaxErrorInfo {
  message: string;
  line: number | null;
  column: number | null;
}

/** JSONC からコメントと末尾カンマを除去する（行数を保ってエラー行番号がずれないようにする） */
function stripJsonc(text: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (ch === "\\" && i + 1 < text.length) {
        out += text[++i]!;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      if (i < text.length) out += "\n";
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") out += "\n";
        i++;
      }
      i++;
      continue;
    }
    out += ch;
  }
  // 文字列の外の末尾カンマだけ除去する
  return out.replace(/,(\s*[}\]])/g, "$1");
}

function positionToLineCol(text: string, pos: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(pos, text.length));
  const head = text.slice(0, clamped);
  const lines = head.split("\n");
  return { line: lines.length, column: lines[lines.length - 1]!.length + 1 };
}

/** 形式に応じて書き方の誤りを返す（正しければ null） */
export function validateConfigSyntax(content: string, format: AiConfigFormat): SyntaxErrorInfo | null {
  if (format === "json" || format === "jsonc") {
    const target = format === "jsonc" ? stripJsonc(content) : content;
    try {
      JSON.parse(target);
      return null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const posMatch = /position\s+(\d+)/i.exec(msg);
      const lineMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg);
      if (lineMatch) {
        return { message: msg, line: Number(lineMatch[1]), column: Number(lineMatch[2]) };
      }
      if (posMatch) {
        const { line, column } = positionToLineCol(target, Number(posMatch[1]));
        return { message: msg, line, column };
      }
      return { message: msg, line: null, column: null };
    }
  }
  if (format === "toml") {
    try {
      parseToml(content);
      return null;
    } catch (e) {
      const err = e as { message?: string; line?: number; column?: number };
      return {
        message: err.message ?? String(e),
        line: typeof err.line === "number" ? err.line : null,
        column: typeof err.column === "number" ? err.column : null,
      };
    }
  }
  return null;
}
