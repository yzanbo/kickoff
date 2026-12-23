import type { ToolViewOpenRequest } from "./toolPanel/toolViewRequest";

/**
 * 画面に渡す頼み（いま渡せなければ undefined）。作業場所に付く画面（follows）には、そのものがある作業場所を見せているときだけ渡す（ほかの作業場所のものを、いまの作業場所で開かない）。
 * shown = 中の部品に渡している作業場所（null = 本体。確かめていてまだ何も見せていなければ undefined）
 */
export function requestAt(follows: boolean, request: ToolViewOpenRequest | undefined, shown: string | null | undefined): ToolViewOpenRequest | undefined {
  return !follows || (request && (request.worktree ?? null) === shown) ? request : undefined;
}
