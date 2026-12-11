import path from "node:path";
import { isInsideAnyLoose } from "@/foundation/core/system/paths";
import { isProtectedPlace } from "@/features/ai/core/providers/shared/protectedPlaces";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { codexProtectedPlaces } from "./config";

/**
 * 守る場所（3 つの AI の設定の置き場と、書ける .git のフックと設定・Codex がもとから守る .git・.aws。config.ts の codexProtectedPlaces）への書き込みは、
 * 権限モードに関係なく（Auto mode でも）承認カードで聞く（shared/protectedPlaces.ts の askProtectedWrite）。Codex はここに書くとき承認を頼むが、
 * Auto mode が許すと、AI が書いた MCP サーバー・フック・コマンドの決まり・git のフックが、次の会話（や git を動かしたとき）から Kickoff の砂場の外で動く。
 * 単独の Codex（on-request）もここでは必ず利用者に聞く。計画モードは聞かずに断る（呼ぶ側）
 */

/**
 * 書く先のうち、守る場所に入るもの（作業場所からの相対パスも解く。字面と実体の両方で比べる。Claude Code のサブエージェントのワークツリーは外す）。
 * folders: 書けるフォルダを足す頼み（追加の権限）。守る場所を中に持つフォルダも入れる（同じ深さの write が read に勝つので、守る場所そのものを頼まれると書けてしまう。
 * 浅いフォルダなら深い read が勝つはずだが、追加の権限の重ね方は確かめていないので聞く側に倒す）
 */
export function protectedTargets(params: ProviderTurnParams, targets: readonly string[], opts: { folders?: boolean } = {}): string[] {
  const places = codexProtectedPlaces(params);
  if (places.paths.length === 0) return [];
  return targets.filter((target) => {
    const abs = path.resolve(params.cwd, target);
    return isProtectedPlace(places, abs) || (opts.folders === true && places.paths.some((dir) => isInsideAnyLoose([abs], dir)));
  });
}
