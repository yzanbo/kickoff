import path from "node:path";
import { isInsideAnyFolded } from "@/features/ai/core/providers/shared/protectedPlaces";
import type { ToolCall } from "./protocol";
import { pathsOf } from "./updates";

/**
 * 権限の頼みを出さずに動いた呼び出しの見張り（AcpProviderSpec.unaskedWatch の CLI だけ）。CLI に保存した許可の規則（allow など）に合う呼び出しは、
 * CLI が権限の頼みを出さずに動かすので、Kickoff の守り（guard・権限モード・承認カード）を通らない。始める前の確かめ（savedRulesProblem）は
 * 規則の置き場と書き方を知っている分しか見られないので、見落とした規則で動いたものをここで見つけて作業を止める
 */

/** 頼みなしに動いたら止める種類（流す・書く・消す・移す。読む・探す・考える・CLI の内の用事は頼みなしが CLI の決まり） */
const WATCHED_KINDS: ReadonlySet<string> = new Set(["execute", "edit", "delete", "move"]);

/** 見つけたときの理由（利用者に出す。作業はここで止まる） */
export const unaskedToolMessage = (label: string, what: string) =>
  `${label} が、Kickoff に許可を聞かずに${what}を実行したので、作業を止めました。${label} に保存した許可の規則（設定の permissions.allow・toolPermission、共有の設定、プロジェクトごとの規則など）に合う呼び出しは、Kickoff の守りと承認を通らずに動きます。その規則を外してから、もう一度送ってください`;

export interface UnaskedWatchDeps {
  /** 作業フォルダ（相対のパスを読むため） */
  cwd: string;
  /** 頼みなしに書くのが CLI の決まりの場所（CLI 自身の置き場と一時フォルダ。実体のパス）。中だけを書く呼び出しは数えない */
  exemptDirs: string[];
}

/** 呼び出しの表し方（理由の文に入れる。長いものは切る） */
function describe(call: ToolCall): string {
  const title = (call.title ?? call.name ?? "").trim();
  const label = title.length > 80 ? `${title.slice(0, 80)}…` : title;
  return label ? `「${label}」` : "ツール";
}

/**
 * 1 回の会話の見張り。requested は権限の頼みが来た呼び出し（頼みは動く前に来る）。observe は自分の会話の session/update を受け、ツールの知らせを
 * 呼び出しごとに重ね、頼みなしに completed になった見張る種類の呼び出しなら、その表し方を返す（failed は動かなかったか CLI が自分で断ったものなので数えない）
 */
export function createUnaskedWatch(deps: UnaskedWatchDeps) {
  const requested = new Set<string>();
  const calls = new Map<string, ToolCall>();
  const exempt = (call: ToolCall) => {
    if (call.kind === "execute") return false;
    // 書く場所が分からない編集は、CLI の内の用事（計画の文書など）として数えない（流すものは場所によらず数える）
    const paths = pathsOf(call).map((p) => path.resolve(deps.cwd, p));
    return paths.length === 0 || paths.every((p) => isInsideAnyFolded(deps.exemptDirs, p));
  };
  return {
    requested(toolCallId: string): void {
      requested.add(toolCallId);
    },
    observe(update: { sessionUpdate: string }): string | null {
      if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return null;
      const part = update as unknown as ToolCall;
      if (typeof part.toolCallId !== "string") return null;
      const defined = Object.fromEntries(Object.entries(part).filter(([, v]) => v !== undefined && v !== null)) as Partial<ToolCall>;
      const call: ToolCall = { ...calls.get(part.toolCallId), ...defined, toolCallId: part.toolCallId };
      calls.set(part.toolCallId, call);
      if (call.status !== "completed" || !call.kind || !WATCHED_KINDS.has(call.kind)) return null;
      if (requested.has(call.toolCallId) || exempt(call)) return null;
      return describe(call);
    },
  };
}
