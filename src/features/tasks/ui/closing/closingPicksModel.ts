// 片付けの選びから、コアへ渡すものを作る計算: まとめて除いて数えるもの・押せない理由・もう一度確かめる文・送る形。選びの形と見せ方は closingModel.ts
import type { ClosingItem, ClosingPick, ClosingPlan, CountedWith } from "@shared/tasks/closing";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { countOrZero, losesCommits, lossUnknown } from "@shared/worktrees/loss";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import { effectiveOf, lockedReasonOf, nameOf, type ClosingSelection, type ItemSelection, type LocalItem } from "./closingModel";
import { answeredIn, remoteRequestOf, type RemoteChecks } from "./remoteChecksModel";

/** 手元のもののうち、消すほうを選んだもの */
const removingOf = (plan: ClosingPlan, s: ClosingSelection): { item: LocalItem; selected: ItemSelection }[] =>
  plan.items.flatMap((item) => {
    if (item.kind === "remote_branch") return [];
    const selected = effectiveOf(s, item);
    return selected.choice === "keep" ? [] : [{ item, selected }];
  });

/** 消すと選んだ GitHub 側のブランチ（手元のものは、ブランチも消すときだけ） */
function requestOf(item: ClosingItem, s: ClosingSelection, checks: RemoteChecks): RemoteDeleteRequest | null {
  const { choice, remote_tip } = effectiveOf(s, item);
  return item.kind === "remote_branch" || choice === "both" ? remoteRequestOf(item, checks, remote_tip) : null;
}

/** 計画を数えるときに、まとめて除くもの */
export interface CountedOut extends CountedWith {
  /** 消すと選んだブランチ（同じコミットを指すブランチを 2 つ消すと、互いに「相手に残る」と数えてしまうため） */
  deleting: string[];
}

/** 何も除かない（1 つごとに、自分のブランチだけを除いて数える） */
export const NOTHING_COUNTED_OUT: CountedOut = { deleting: [], remotes: [], merged: [] };

/**
 * いまの選びと GitHub の答えで、まとめて除くもの（どれも名前の順。計画の取り直しと片付けの本文に同じものを渡す）。
 * 手元のものがなければ、数えるものがないので空。手元のものが 1 つなら、自分のブランチはいつも除いて数えているので deleting に入れない
 */
export function countedOutOf(plan: ClosingPlan | undefined, s: ClosingSelection, checks: RemoteChecks): CountedOut {
  const locals = plan?.items.filter((item) => item.kind !== "remote_branch").length ?? 0;
  if (plan === undefined || locals === 0) return NOTHING_COUNTED_OUT;
  const { gone, merged } = answeredIn(plan, checks);
  const chosen = plan.items.flatMap((item) => requestOf(item, s, checks) ?? []).map(({ target }) => `${target.remote}/${target.branch}`);
  const deleting = removingOf(plan, s).flatMap(({ item, selected }) => (selected.choice === "both" && item.branch !== null ? [item.branch] : []));
  const sorted = (names: string[]) => [...new Set(names)].sort();
  return { deleting: locals < 2 ? [] : sorted(deleting), remotes: sorted([...gone, ...chosen]), merged: sorted(merged) };
}

/** この選びのままでは片付けられない理由（片付けられれば null） */
export function selectionBlockOf(plan: ClosingPlan, s: ClosingSelection): string | null {
  for (const { item, selected } of removingOf(plan, s)) {
    const name = `「${nameOf(item)}」`;
    if (lockedReasonOf(item) !== null) return `${name}はいま消せません。「残す」を選んでください`;
    if (lossUnknown(item.loss, selected.choice === "both") !== null) return `${name}は、失うものを調べられないので消せません。「残す」を選んでください`;
  }
  return null;
}

/** 消す前にもう一度確かめる文（たどれなくなるコミットがあるときだけ。なければ null） */
export function commitsWarningOf(plan: ClosingPlan, s: ClosingSelection): string | null {
  const lines = removingOf(plan, s).flatMap(({ item, selected }) => {
    const count = countOrZero(item.loss.only_here);
    return count > 0 && losesCommits(item.loss, selected.choice === "both") ? [`・${nameOf(item)}: ${count} 件`] : [];
  });
  return lines.length === 0 ? null : [`ほかのどこにもないコミットも一緒に消えます。ゴミ箱に入りますが、${TRASH_KEEP_DAYS} 日を過ぎると戻せません。`, "", ...lines].join("\n");
}

/** 送る形（残すものは送らない。ターミナルは、見せたあとに開いたものも閉じる = 残すとゴミ箱の中で動き続ける） */
export const closingPicksOf = (plan: ClosingPlan, s: ClosingSelection, checks: RemoteChecks): ClosingPick[] => [
  ...removingOf(plan, s).map(({ item, selected: { choice, extras } }): ClosingPick => {
    const delete_remote = requestOf(item, s, checks);
    if (item.kind === "branch") return { kind: "branch", branch: item.branch, delete_remote, seen: item.loss };
    return {
      kind: "worktree",
      path: item.path,
      branch: item.branch,
      folder: item.folder,
      delete_branch: choice === "both",
      delete_remote,
      seen: item.loss,
      down_volumes: item.extras.compose_names.length > 0 && (extras.down_volumes ?? true),
      drop_db_connections: item.extras.db_connections.length > 0 && (extras.drop_db_connections ?? true),
      close_terminals: item.extras.terminals.length === 0 || (extras.close_terminals ?? true),
    };
  }),
  ...plan.items.flatMap((item): ClosingPick[] => {
    const request = item.kind === "remote_branch" ? requestOf(item, s, checks) : null;
    return request === null ? [] : [{ kind: "remote_branch", request }];
  }),
];
