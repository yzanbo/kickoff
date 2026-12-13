import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asRecord } from "@shared/foundation/record";
import { PROVIDER_LABELS } from "@shared/settings/types";

/**
 * 利用者が agy に保存した、許可を聞かずに動かす規則（始める前の確かめ。AcpProviderSpec.savedRulesProblem）。
 * agy acp は CLI の settings.json の権限の規則（permissions.allow）と toolPermission を当て、allow に合う呼び出しと
 * 聞かない toolPermission（always-proceed・proceed-in-sandbox）は権限の頼みを出さずに動かす（agy 1.5.30 で確かめた）。
 * 共有の設定（~/.gemini/config/config.json）とプロジェクトごとの規則は書き方が公開されていないので見ない（動いたら見張り acp/unasked.ts が止める）。
 * deny・ask は Kickoff の守りを抜けないので残してよい。読めない・壊れているときは止めない（見張りが受ける）
 */

/** agy の CLI の設定（公式の説明にある置き場） */
export const agySettingsPath = () => path.join(os.homedir(), ".gemini", "antigravity-cli", "settings.json");

/** 頼みを出す toolPermission（既定の request-review と、もっと聞く strict） */
const ASKING_TOOL_PERMISSIONS: readonly string[] = ["request-review", "strict"];

/** 設定の中身から、聞かずに動かす規則の説明（なければ空） */
export function agyUnaskedRules(settings: unknown): string[] {
  const root = asRecord(settings);
  const found: string[] = [];
  const allow = asRecord(root.permissions).allow;
  if (Array.isArray(allow) && allow.length > 0) found.push(`permissions.allow の ${allow.length} 件`);
  const toolPermission = root.toolPermission;
  if (typeof toolPermission === "string" && !ASKING_TOOL_PERMISSIONS.includes(toolPermission)) found.push(`toolPermission の "${toolPermission}"`);
  return found;
}

/** 聞かずに動かす規則を外すまで始めない理由 */
export const agyUnaskedRulesMessage = (file: string, rules: string[]) =>
  `${PROVIDER_LABELS.gemini} の設定（${file}）に、許可を聞かずに動かす規則（${rules.join("・")}）があります。この規則に合う呼び出しは Kickoff の守りと承認を通らずに動くので、始めませんでした。規則を外してから、もう一度送ってください（toolPermission は "request-review" か "strict" に。deny・ask の規則は残してかまいません）`;

/** いまの agy の設定に聞かずに動かす規則があれば、始めない理由（なければ null） */
export function agySavedRulesProblem(): string | null {
  const file = agySettingsPath();
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const rules = agyUnaskedRules(parsed);
  return rules.length > 0 ? agyUnaskedRulesMessage(file.replace(os.homedir(), "~"), rules) : null;
}
