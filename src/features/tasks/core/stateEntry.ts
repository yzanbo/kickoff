// 状態に入ったときに起きること（状態ごとに 1 つ。メニュー・ドラッグ・知らせ・元に戻す・頼むボタン・AI のツールのどれで入っても同じ）。
// 状態を移すトランザクション（stateEdits の moveInTx）の中で呼び、tasks に一緒に書く列を返す。出るときの後始末は持たない
// （状態を移しても、選んだ指摘（修正対象）・ステップのリストと確定とチェック・作業場所・レビューの記録は消さない。間違えて移しても、すぐ戻せば元どおりになるように）。
// ただしレビュー中から抜けるときだけは、終えるか中断するかを stateEdits が先に決める。レビューの回を始めるのは、入ったときではなく AI が実際に始めたとき（reviewEdits.ts の begin）
import type { TaskState } from "@shared/chat/chatTask";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import { implWorkplacePatch, type TaskWorkplace } from "@shared/tasks/workplace";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import { enterStepList } from "./stepLists";

/** 入るときに渡すもの（どの移し方でも同じ形） */
export interface StateEntry {
  /** 入る前の状態 */
  from: TaskState;
  actor: Actor;
  now: string;
  /** 取消の理由（取消に入るときだけ。書いていなければ null） */
  reason: string | null;
  /** 直す指摘（実装後レビュー修正中に入るときに選んだ、確かめ済みの未対応の指摘。選ばずに入れば null で、修正対象の印を変えない） */
  fixIds: readonly number[] | null;
  /** 頼んだチャットの実装の作業場所（分からなければ省き、前の記録のまま） */
  implWorkplace?: TaskWorkplace | null;
}

/** 入ったときに起きたこと（tasks に一緒に書く列と、直しの開始を取り消すときに戻す、足した記録・新しく付けた修正対象の印） */
interface Entered {
  patch: Partial<Pick<TaskRow, "cancel_reason" | "impl_workplace_kind" | "impl_worktree_path">>;
  eventIds: number[];
  markedFixTargets: number[];
}

type OnEnter = (s: TaskService, t: TaskRow, e: StateEntry) => Partial<Entered>;

const implPatch = (e: StateEntry): Entered["patch"] => (e.implWorkplace ? implWorkplacePatch(e.implWorkplace) : {});

/** その側のレビュー中から確認へ入ったときに、進行中の回を終えて件数を固める（回が始まる前なら終える回がないので何もしない。空の回は作らない） */
const finishReview =
  (side: ReviewSide, reviewing: TaskState): OnEnter =>
  (s, t, e) => {
    const started = e.from === reviewing ? s.reviews.startedReview(t.id, side) : undefined;
    if (started) s.reviews.completeReview(started.id, e.now);
    return {};
  };

/** 状態ごとの入ったときに起きること（ない状態は何もしない。ステップのリストの決まりは stepListModel.ts の listOnEnter） */
const ON_ENTER: Partial<Record<TaskState, OnEnter>> = {
  // 実装のリストを作る（前の「実装 N」にチェックがあれば次の番号。なければ使い回す）
  impl_step_writing: (s, t, e) => {
    enterStepList(s, t, "impl_step_writing", e);
    return {};
  },
  // いちばん新しい「実装 N」の続きで、確定し、完了条件の印がなければいちばん下に付ける。実装の作業場所を、頼んだチャットの作業場所で記録する
  // （チャットのない移し方では前の記録のまま）
  implementing: (s, t, e) => {
    enterStepList(s, t, "implementing", e);
    return { patch: implPatch(e) };
  },
  // レビュー中から入ったときは、その側の回を終えて件数を固める（ほかから入ったときは何もしない。修正対象の印・観点の ☑ は外さない）
  spec_review_checking: finishReview("spec", "spec_reviewing"),
  impl_review_checking: finishReview("impl", "impl_reviewing"),
  // 直しのリストを作る（前の「直し N」にチェックがあれば次の番号。なければ使い回す。どちらでも直す指摘の数を数える）
  impl_review_fix_step_writing: (s, t, e) => {
    enterStepList(s, t, "impl_review_fix_step_writing", e);
    return {};
  },
  // 選んだ指摘に修正対象の印を足し（前からの印は外さない）、「直し N」の続き（直接入ったときは、終えた実装後レビューのあとのもの）で確定し、
  // 完了条件の印がなければいちばん下に付け、実装の作業場所を記録する。リストは印を足したあとに決める（直す指摘の数に入れるため）
  impl_review_fixing: (s, t, e) => {
    if (e.fixIds === null) {
      enterStepList(s, t, "impl_review_fixing", e);
      return { patch: implPatch(e) };
    }
    const markedFixTargets = s.reviews.markFixTargets(t.id, e.fixIds);
    const selected = s.records.events.add(t.id, e.actor, { kind: "fix_targets_selected", count: e.fixIds.length });
    enterStepList(s, t, "impl_review_fixing", e);
    return { patch: implPatch(e), eventIds: [selected], markedFixTargets };
  },
  // この取消の理由にする（書いていなければなし。前の取消の理由を、この取消の理由に見せないため）
  cancelled: (_s, _t, e) => ({ patch: { cancel_reason: e.reason } }),
};

/** 状態 to に入ったときに起きることを当てる（状態を移すトランザクションの中で、状態を書き換える前に呼ぶ） */
export function enterState(s: TaskService, t: TaskRow, to: TaskState, e: StateEntry): Entered {
  const r = ON_ENTER[to]?.(s, t, e) ?? {};
  return { patch: r.patch ?? {}, eventIds: r.eventIds ?? [], markedFixTargets: r.markedFixTargets ?? [] };
}
