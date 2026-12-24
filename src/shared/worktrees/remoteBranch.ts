// 手元のブランチに当たる GitHub 側のブランチを消してよいかの決まり（画面の片付け・AI の後始末・消す直前の見直しで同じ）。
// 消すと戻せないので、要ることを全部聞けて、マージ済みの PR に入った最後のコミットのままのときだけ「消せる」にする
import { movingFromNote } from "@shared/chat/chatLive";
import { OUTSIDE, publishRemoteOf, trackingName, type BranchTracking } from "@shared/foundation/tracking";

/** 聞けた答えか、聞けなかった理由（聞けなかったことを「ない」と取り違えない） */
export type Asked<T> = { ok: true; value: T } | { ok: false; reason: string };

/** 消す相手（branch はいつも手元と同じ名前） */
export interface RemoteBranchTarget {
  remote: string;
  branch: string;
}

/** 消してほしいという頼み（seen_tip は、画面か AI が確かめたときに見た先。消してよいと決まったわけではなく、消す直前にもう一度確かめる） */
export interface RemoteDeleteRequest {
  target: RemoteBranchTarget;
  seen_tip: string;
}

/** GitHub とリポジトリに確かめた事実 */
export interface RemoteBranchFacts {
  /** 確かめるブランチ（手元と同じ名前） */
  branch: string;
  /** GitHub のリモートが 1 つでもあるか */
  has_github: boolean;
  /** 消すブランチのあるリポジトリ（GitHub のどのリポジトリか決められなければ ok: false） */
  repo: Asked<{ host: string; name: string }>;
  /** GitHub 側の先のコミット（ブランチがなければ null） */
  tip: Asked<string | null>;
  /** プッシュしたことがある印（同じ名前の追いかけ先の設定か、手元に残る <リモート>/<branch> の記録） */
  tracked: boolean;
  /** 既定のブランチ（決まっていなければ null） */
  default_branch: Asked<string | null>;
  /** 消すことを禁じる保護（ブランチの保護かルールセット）が付いているか */
  protected: Asked<boolean>;
  /** このブランチを取り込み先にしている、開いた PR の番号 */
  base_of: Asked<number[]>;
  /** このブランチから出した、開いた PR の番号 */
  open: Asked<number[]>;
  /** このブランチから出した、マージ済みの PR（head は PR に入った最後のコミット） */
  merged: Asked<{ number: number; head: string }[]>;
}

export type RemoteVerdict =
  /** GitHub を使っていない */
  | { kind: "none" }
  | { kind: "unknown"; reason: string }
  /** 手元の控えを元に、チャットが移る予約をしている（消すと控えも消え、元のいちばん新しい中身から作れなくなる） */
  | { kind: "move_base"; branch: string; chat: string }
  | { kind: "never_pushed" }
  | { kind: "deleted" }
  | { kind: "default" }
  | { kind: "protected" }
  | { kind: "base_of"; prs: number[] }
  | { kind: "open"; prs: number[] }
  | { kind: "added_after_merge"; pr: number }
  | { kind: "not_merged" }
  /** 消してよい（GitHub 側の先が tip のままのときだけ） */
  | { kind: "deletable"; tip: string; pr: number };

/**
 * 相手を決める（決められなければ null）。追いかけ先の名前が手元と違うブランチ（origin/develop から作った feat など）でも、相手は手元と同じ名前にし、
 * 追いかけ先は crossed（「origin/develop」）で返すだけにする。リモートの選び方はプッシュで同じ名前を選んだとき（pushTo）と同じで、
 * 追いかけ先の名前が同じならそのリモート、違うか、追いかけ先がなければ publishRemoteOf（決められなければ追いかけ先のリモート）。
 * ほかの人の PR を取り出したブランチ（OUTSIDE）には、消す相手がない
 */
export function remoteTargetOf(branch: string, tracking: BranchTracking, remotes: readonly string[]): { target: RemoteBranchTarget | null; crossed: string | null } {
  if (tracking === OUTSIDE) return { target: null, crossed: null };
  if (tracking?.branch === branch) return { target: { remote: tracking.remote, branch }, crossed: null };
  const remote = publishRemoteOf(remotes) ?? tracking?.remote ?? null;
  return { target: remote === null ? null : { remote, branch }, crossed: tracking && trackingName(tracking) };
}

/** 事実を上から見て、先に当てはまったものを返す。決めるのに要る事実が聞けていなければ、そこで「確かめられない」にする */
export function remoteVerdict(f: RemoteBranchFacts): RemoteVerdict {
  const unknown = (asked: { reason: string }): RemoteVerdict => ({ kind: "unknown", reason: asked.reason });
  if (!f.has_github) return { kind: "none" };
  if (!f.repo.ok) return unknown(f.repo);
  if (!f.tip.ok) return unknown(f.tip);
  const tip = f.tip.value;
  if (tip === null) {
    if (f.tracked) return { kind: "deleted" };
    if (!f.merged.ok) return unknown(f.merged);
    return f.merged.value.length > 0 ? { kind: "deleted" } : { kind: "never_pushed" };
  }
  if (!f.default_branch.ok) return unknown(f.default_branch);
  if (f.default_branch.value === null) return { kind: "unknown", reason: "既定のブランチが分かりません" };
  if (f.default_branch.value === f.branch) return { kind: "default" };
  if (!f.protected.ok) return unknown(f.protected);
  if (f.protected.value) return { kind: "protected" };
  if (!f.base_of.ok) return unknown(f.base_of);
  if (f.base_of.value.length > 0) return { kind: "base_of", prs: f.base_of.value };
  if (!f.open.ok) return unknown(f.open);
  if (f.open.value.length > 0) return { kind: "open", prs: f.open.value };
  if (!f.merged.ok) return unknown(f.merged);
  const merged = [...f.merged.value].sort((a, b) => b.number - a.number);
  if (merged.length === 0) return { kind: "not_merged" };
  const same = merged.find((pr) => pr.head === tip);
  return same ? { kind: "deletable", tip, pr: same.number } : { kind: "added_after_merge", pr: merged[0].number };
}

const numbers = (prs: readonly number[]) => prs.map((n) => `#${n}`).join("・");

const VERDICT_TEXT: { [K in RemoteVerdict["kind"]]: (v: Extract<RemoteVerdict, { kind: K }>) => string | null } = {
  none: () => null,
  unknown: (v) => `GitHub 側を確かめられませんでした（${v.reason}）`,
  move_base: (v) => movingFromNote(v.branch, v.chat),
  never_pushed: () => "GitHub にはプッシュしていません",
  deleted: () => "GitHub 側は削除済みです",
  default: () => "GitHub の既定のブランチなので、消せません",
  protected: () => "GitHub で保護されているので、消せません",
  base_of: (v) => `開いている PR（${numbers(v.prs)}）の取り込み先なので、消せません`,
  open: (v) => `このブランチの PR（${numbers(v.prs)}）がまだ開いているので、消せません`,
  added_after_merge: (v) => `PR #${v.pr} のマージのあとに足されたコミットがあるので、消せません`,
  not_merged: () => "PR がマージされていないので、消せません",
  deletable: (v) => `PR #${v.pr} はマージ済みです`,
};

/**
 * 判定に添える文（画面と AI で同じ。何も添えなければ空）。名前の違う追いかけ先があり、同じ名前のブランチがないときは、追いかけ先のことだけを書く
 * （わざと違う名前へプッシュしている人に、「プッシュしていません」と違うことを伝えないため）
 */
export function verdictNotes(verdict: RemoteVerdict, crossed: string | null): string[] {
  const text = (VERDICT_TEXT[verdict.kind] as (v: RemoteVerdict) => string | null)(verdict);
  if (text === null) return [];
  if (crossed === null) return [text];
  const note = `追いかけ先は「${crossed}」です。名前が違うので、「${crossed}」は消しません`;
  return verdict.kind === "never_pushed" || verdict.kind === "deleted" ? [note] : [text, note];
}
