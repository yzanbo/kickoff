import type { HookCallbackMatcher, HookEvent, HookInput } from "./wire";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";

/** 実際の深さを読むフック（入力に effort が付くのはツールの文脈で呼ばれるもの。サブエージェントの値は PreToolUse の agent_id で分かる） */
const EFFORT_HOOK_EVENTS = ["PreToolUse", "Stop"] as const satisfies readonly HookEvent[];

/** フックの入力から、実際に動いている深さ（モデルに合わせて下げたあと）と、どのサブエージェントの値か。深さが付いていなければ null */
export function effortOfHookInput(input: HookInput): { level: string; agentId?: string } | null {
  const level = "effort" in input ? input.effort?.level : undefined;
  if (typeof level !== "string" || level === "") return null;
  return "agent_id" in input && typeof input.agent_id === "string" && input.agent_id ? { level, agentId: input.agent_id } : { level };
}

/**
 * 実際に動いている推論の深さを記録 effort に残すフック（見るだけで何も答えない。守りのフックとは別）。
 * 1 回の実行の中で、メインエージェント・サブエージェントごとに値が変わったときだけ残す（ツールを呼ぶたびに残さない）。
 * 実行ごとに作り直すので、次の作業では最初の値をまた残す（作業ごとの区切りは、コアが作業の始めに残す予定の記録）
 */
export function effortHooks(emit: ProviderCallbacks["emit"]): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const last = new Map<string, string>();
  const matcher: HookCallbackMatcher = {
    hooks: [
      async (input) => {
        const effort = effortOfHookInput(input);
        if (!effort) return {};
        const key = effort.agentId ?? "";
        if (last.get(key) === effort.level) return {};
        last.set(key, effort.level);
        emit({ type: "effort", level: effort.level, ...(effort.agentId ? { agent_id: effort.agentId } : {}) });
        return {};
      },
    ],
  };
  return Object.fromEntries(EFFORT_HOOK_EVENTS.map((event) => [event, [matcher]]));
}

/** フックの組を重ねる（同じ出来事のフックは並べてどれも呼ぶ。守りのフックの答えは見るだけのフックで変わらない） */
export function mergeHooks(...sets: Partial<Record<HookEvent, HookCallbackMatcher[]>>[]): Partial<Record<HookEvent, HookCallbackMatcher[]>> {
  const out: Partial<Record<HookEvent, HookCallbackMatcher[]>> = {};
  for (const set of sets) {
    for (const [event, matchers] of Object.entries(set) as [HookEvent, HookCallbackMatcher[]][]) out[event] = [...(out[event] ?? []), ...matchers];
  }
  return out;
}
