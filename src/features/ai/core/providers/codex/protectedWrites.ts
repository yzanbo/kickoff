import path from "node:path";
import { isInside, isInsideAnyLoose } from "@/foundation/core/system/paths";
import { askApproval, isAllowed, wordsOf, type ApprovalContext } from "@/features/ai/core/permissionMode";
import type { GateAsk, GateOutcome, ProviderTurnParams } from "@/features/ai/core/providers/types";
import { codexProtectedDirs } from "./config";

/**
 * 守る場所（書けるフォルダの直下の .codex・.agents・.git など、書ける .git のフックと設定。config.ts の codexProtectedDirs）への書き込みを、
 * 権限モードに関係なく（Auto mode でも）承認カードで聞く。Codex はここに書くとき承認を頼むが、Auto mode が許すと、AI が書いた MCP サーバー・フック・
 * コマンドの決まり・git のフックが、次の会話（や git を動かしたとき）から Kickoff の砂場の外で動く。単独の Codex（on-request）もここでは必ず利用者に聞く。
 * 計画モードは聞かずに断る（呼ぶ側）
 */

/** 利用者がカードで断ったとき AI に返す文 */
export const PROTECTED_WRITE_DENIED = "利用者が拒否しました（AI の設定・git のフックなどを守る場所への書き込み）。そのファイルは書き込まずに進めるか、利用者に代わりの方法を聞いてください";

/** 画面・AI に見せるパス（作業場所の中は作業場所からの相対パス） */
const shown = (cwd: string, target: string) => (isInside(cwd, target) ? path.relative(cwd, target) || "." : target);

/**
 * 書く先のうち、守る場所に入るもの（作業場所からの相対パスも解く。字面と実体の両方で比べる）。
 * folders: 書けるフォルダを足す頼み（追加の権限）。守る場所を中に持つフォルダも入れる（同じ深さの write が read に勝つので、守る場所そのものを頼まれると書けてしまう。
 * 浅いフォルダなら深い read が勝つはずだが、追加の権限の重ね方は確かめていないので聞く側に倒す）
 */
export function protectedTargets(params: ProviderTurnParams, targets: readonly string[], opts: { folders?: boolean } = {}): string[] {
  const dirs = codexProtectedDirs(params);
  if (dirs.length === 0) return [];
  return targets.filter((target) => {
    const abs = path.resolve(params.cwd, target);
    return isInsideAnyLoose(dirs, abs) || (opts.folders === true && dirs.some((dir) => isInsideAnyLoose([abs], dir)));
  });
}

/** 守る場所への書き込みを承認カードで聞く（「覚える」は出さない。毎回聞く） */
export async function askProtectedWrite(ctx: ApprovalContext & { params: ProviderTurnParams }, targets: readonly string[], ask: GateAsk & { folders?: boolean } = {}): Promise<GateOutcome> {
  const { cwd } = ctx.params;
  const list = targets.map((t) => shown(cwd, path.resolve(cwd, t)));
  const decision = await askApproval(ask.signal ? { ...ctx, signal: ask.signal } : ctx, {
    kind: "permission",
    toolName: "Write",
    input: { file_path: targets[0], ...(targets.length > 1 ? { [ask.folders ? "folders" : "files"]: [...targets] } : {}) },
    title: `${ask.folders ? "AI の設定などを守る場所を書けるようにしようとしています" : "AI の設定などを守る場所に書き込もうとしています"}: ${list.join("・")}`,
    description:
      "Codex がプロジェクトの設定（MCP サーバー・フック・コマンドの決まり）や git のフック・設定として読む場所です。書き込むと、次の会話から（git のフックは git を動かしたときに）" +
      "Kickoff の砂場の外で動く設定になりえます。Kickoff の AI の守りが、権限モードに関係なく流す前に確かめています。",
    canRemember: false,
    ...(ask.toolUseId ? { toolUseId: ask.toolUseId } : {}),
  });
  if (isAllowed(decision)) return { allow: true, approved: true };
  const words = wordsOf(decision);
  return { allow: false, reason: words ? `${PROTECTED_WRITE_DENIED}（利用者の言葉: ${words}）` : PROTECTED_WRITE_DENIED };
}
