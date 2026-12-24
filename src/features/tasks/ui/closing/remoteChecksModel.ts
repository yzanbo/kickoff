// 片付けの欄の、GitHub 側の計算（純粋な関数）: 届いた答えを項目に当てる・消すチェックと添える文・失うコミットの数から除くもの。
// 答えを取りにいくのは useRemoteChecks.ts、消してよいかの決まりと文は @shared/worktrees/remoteBranch
import { closingKey, type ClosingItem, type ClosingPlan, type RemoteCheckResult } from "@shared/tasks/closing";
import type { WorktreeCleanupEvent } from "@shared/worktrees/cleanup";
import { verdictNotes, type RemoteDeleteRequest, type RemoteVerdict } from "@shared/worktrees/remoteBranch";

/** GitHub に聞いた様子 */
export interface RemoteChecks {
  /** 聞いている途中か */
  checking: boolean;
  results: readonly RemoteCheckResult[];
  /** 問い合わせごと失敗した理由（どの項目も「確かめられなかった」になる） */
  error: string | null;
}

export const NO_CHECKS: RemoteChecks = { checking: false, results: [], error: null };

/** 聞き直すかの見分け（項目と、そのブランチ。どちらかが変わったら聞き直す。聞くものがなければ空） */
export const remoteAskedOf = (plan: ClosingPlan | undefined): string =>
  (plan?.items ?? []).flatMap((item) => (item.branch === null ? [] : [`${closingKey(item)} ${item.branch}`])).join("\n");

/** この後片付けの知らせで、計画に出ているブランチの GitHub 側が変わったか（消す手順のあるものが終わったとき。消せなくても、途中まで進んだかもしれない） */
export const changesRemote = (projectId: number, plan: ClosingPlan | undefined, e: WorktreeCleanupEvent): boolean =>
  (e.state === "done" || e.state === "failed") && e.project_id === projectId && e.steps.includes("remote") && Boolean(plan?.items.some((item) => item.branch !== null && item.branch === e.branch));

/** その項目の答え（まだ届いていない・答えのブランチがいまと違えば null） */
function resultOf(item: ClosingItem, checks: RemoteChecks): RemoteCheckResult | null {
  if (item.branch === null) return null;
  const key = closingKey(item);
  if (checks.error !== null) return { key, target: null, verdict: { kind: "unknown", reason: checks.error }, crossed: null, merged_heads: [] };
  const found = checks.results.find((r) => r.key === key);
  return found && (found.target === null || found.target.branch === item.branch) ? found : null;
}

/** GitHub 側に消すものがない答え */
const NOTHING_THERE: readonly RemoteVerdict["kind"][] = ["none", "never_pushed", "deleted"];

/** 項目を画面に出すか。GitHub 側だけのブランチは、残っていると分かったか、確かめられなかったときだけ（既定のブランチは、片付けるものではないので出さない） */
export function showsItem(item: ClosingItem, checks: RemoteChecks): boolean {
  if (item.kind !== "remote_branch") return true;
  const kind = resultOf(item, checks)?.verdict.kind;
  return kind !== undefined && kind !== "default" && !NOTHING_THERE.includes(kind);
}

/** GitHub 側だけに残ったブランチがないかを、まだ聞いている途中か（出すかどうかが決まっていないことを伝えるため） */
export const seeksRemoteOnly = (plan: ClosingPlan, checks: RemoteChecks): boolean => checks.checking && plan.items.some((item) => item.kind === "remote_branch");

/** GitHub 側だけのブランチに、選ぶ前から添えること（確かめられなかったときは、残っているとは言い切れない） */
export const remoteOnlyAbout = (item: ClosingItem, checks: RemoteChecks): string | null =>
  resultOf(item, checks)?.verdict.kind === "unknown" ? null : "このタスクで使ったブランチが、GitHub 側に残っています";

/** GitHub 側を消すチェック */
export interface RemoteCheckView {
  /** 押したときに覚える、見せた先のコミット（null = 消せないので押せない） */
  tip: string | null;
  checked: boolean;
  /** 添える文（消せない理由か、マージ済みの PR） */
  help: string;
  /** 確かめられなかったので、もう一度確かめるボタンを添えるか */
  retry: boolean;
}

/**
 * GitHub 側について出すもの（check がなければ、チェックを出さずに lines だけを添える）。seenTip = 選んだときに見た先のコミット（選んでいなければ null）。
 * 見たあとで先が変わったら、見たものと違うものを消さないように、チェックは外れる
 */
export function remoteViewOf(item: ClosingItem, checks: RemoteChecks, seenTip: string | null): { check: RemoteCheckView | null; lines: string[] } {
  if (item.branch === null) return { check: null, lines: [] };
  if (checks.checking) return { check: null, lines: ["GitHub 側を確かめています。失うコミットの数は変わるかもしれません"] };
  const result = resultOf(item, checks);
  if (result === null) return { check: null, lines: [] };
  const { verdict, crossed } = result;
  const notes = verdictNotes(verdict, crossed);
  if (NOTHING_THERE.includes(verdict.kind)) return { check: null, lines: notes };
  const tip = verdict.kind === "deletable" ? verdict.tip : null;
  return { check: { tip, checked: tip !== null && tip === seenTip, help: notes.join("。"), retry: verdict.kind === "unknown" || verdict.kind === "move_base" }, lines: [] };
}

/** GitHub 側を消す頼み（選んでいない・選んだときと先が違う・消せないなら null） */
export function remoteRequestOf(item: ClosingItem, checks: RemoteChecks, seenTip: string | null): RemoteDeleteRequest | null {
  const target = resultOf(item, checks)?.target ?? null;
  return seenTip !== null && target !== null && remoteViewOf(item, checks, seenTip).check?.checked ? { target, seen_tip: seenTip } : null;
}

/** GitHub の答えから、失うコミットの数で除くもの（gone = もう消えているリモートのブランチ・merged = マージ済みの PR の最後のコミット） */
export function answeredIn(plan: ClosingPlan, checks: RemoteChecks): { gone: string[]; merged: string[] } {
  const results = plan.items.flatMap((item) => resultOf(item, checks) ?? []);
  return {
    gone: results.flatMap(({ target, verdict }) => (target && verdict.kind === "deleted" ? [`${target.remote}/${target.branch}`] : [])),
    merged: results.flatMap((r) => r.merged_heads),
  };
}
