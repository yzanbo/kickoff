// Claude で Kickoff が守る置き場: 3 つの AI で共通の守る置き場（shared/protectedPlaces.ts）のうち、Claude Code が見張らないもの（ほかの AI の置き場）
import path from "node:path";
import { expandHome, isInside } from "@/foundation/core/system/paths";
import { claudeToolOf } from "@shared/ai/claudeTools";
import { AI_CONFIG_PLACES, isProtectedPlace, protectedPlacesOf } from "@/features/ai/core/providers/shared/protectedPlaces";
import type { GateCall, ProviderTurnParams } from "@/features/ai/core/providers/types";

/**
 * Claude Code が自分で守る置き場（.claude・.mcp.json と git のフック・設定）: ファイルのツールは Auto mode なら判定役に回し、ほかのモードは聞き、
 * Bash は Claude Code の砂場が書かせない。ほかの AI の置き場（.codex・.agents・.gemini）は Claude Code の守る場所の一覧になく、
 * Auto mode では作業場所の中のふつうの編集として聞かずに書く（同梱の Claude Code で確かめた）ので、Kickoff が守る
 */
const CLAUDE_OWN_PLACES: ReadonlySet<string> = new Set([".claude", ".mcp.json"]);
const UNWATCHED = AI_CONFIG_PLACES.filter((place) => !CLAUDE_OWN_PLACES.has(place));

/**
 * Bash の砂場で書かせない場所: 書けるフォルダの直下のほかの AI の置き場。書ける場所を中に持つものは入れない
 * （Claude Code の砂場は書かせない側が勝ち、その中を書ける側に戻せないため）
 */
export function claudeUnwatchedDirs(writableDirs: readonly string[]): string[] {
  return protectedPlacesOf(writableDirs, { places: UNWATCHED, git: false }).paths.filter((place) => !writableDirs.some((dir) => dir !== place && isInside(place, dir)));
}

/**
 * ファイルを書き換えるツールの書く先が、作業場所と書けるフォルダの直下のほかの AI の置き場に入るなら、その場所（承認カードで聞く。入らなければ空）。
 * 計画モードはもともと書かせず、利用者が砂場なしを選んだら（シェルからも書ける）単独の Codex と同じく聞かないので空
 */
export function unwatchedTargets(params: ProviderTurnParams, call: GateCall): string[] {
  if (params.permissionMode === "plan" || params.sandboxOff) return [];
  const spec = claudeToolOf(call.name);
  const value = spec?.writes && spec.pathKey ? call.input[spec.pathKey] : undefined;
  if (typeof value !== "string" || value === "") return [];
  const target = path.resolve(params.cwd, expandHome(value));
  const places = protectedPlacesOf([params.cwd, ...(params.sandbox?.writableDirs ?? [])], { places: UNWATCHED, git: false });
  return isProtectedPlace(places, target) ? [target] : [];
}
