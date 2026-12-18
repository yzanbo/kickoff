// レビュー指摘（task_review_findings）と経緯（task_review_finding_entries）の店。☑ は未対応の指摘にだけ付く（表の CHECK）ので、
// 直し終えた（修正済み・見送り）ときはここで外す。どの指摘に ☑ を付けるか・答えをどう扱うかは呼ぶ側（findingEdits.ts）が決める。
// 完了した回の件数と報告は確定した時点の記録として保持し、後の回で指摘の状態が変わっても変わらない
import type { DatabaseSync } from "node:sqlite";
import type { FindingAnswer, FindingEntryKind, FindingOption, FindingStatus, ReviewPart, ReviewSide, TaskReviewFinding } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { taskReviewFindingEntriesTable, taskReviewFindingsTable, taskReviewsTable } from "@/features/tasks/core/tables";
import { answerColumns, hydrateFinding, type FindingEntryRow, type ReviewRefs } from "./findingRows";

/** チップと問い（AI が書く。人がチップを付け替えるときは問いと選択肢をそのまま残す） */
export interface FindingChip {
  needsHuman: boolean;
  question: string | null;
  options: FindingOption[] | null;
  skipReason: string | null;
}

/** 新しい指摘（reviewId は紐づける進行中のレビュー。回が始まる前やレビューの外で足したものは null） */
export interface NewFinding {
  reviewId: number | null;
  side: ReviewSide;
  part: ReviewPart | null;
  title: string;
  body: string;
  evidence: string | null;
  chip: FindingChip;
  /** ☑ を付けて書くか */
  selected: boolean;
  actor: Actor;
}

/** 状態を変える（直し終えるときは ☑ を外す。未対応へ戻すときの ☑・答え・チップは呼ぶ側が決めて渡す） */
export interface FindingStatusChange {
  status: FindingStatus;
  note: string | null;
  reviewId: number | null;
  actor: Actor;
  /** 未対応へ戻すときの ☑（省けばいまのまま） */
  selected?: boolean;
  /** 未対応へ戻すときに答えを消す（答えは書いたときに経緯へ残しているので、消しても見返せる） */
  clearAnswer?: boolean;
  /** 付け直すチップ（省けばいまのまま） */
  chip?: FindingChip;
}

const chipColumns = (c: FindingChip) => ({ needs_human: c.needsHuman, question: c.question, options: c.options, skip_reason: c.skipReason });

export function createFindingStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const reviews = taskReviewsTable.on(db);
  const findings = taskReviewFindingsTable.on(db);
  const entries = taskReviewFindingEntriesTable.on(db);
  // 変わった数で「新しく付けた・外したか」を見分ける（直しの開始を取り消すときに、そのとき付けた ☑ だけを外すため）。付けるのは未対応だけ
  const check = db.prepare("UPDATE task_review_findings SET selected_for_fix = 1 WHERE task_id = ? AND id = ? AND selected_for_fix = 0 AND status = 'open'");
  const uncheck = db.prepare("UPDATE task_review_findings SET selected_for_fix = 0 WHERE task_id = ? AND id = ? AND selected_for_fix = 1");
  const selectCheckedCount = db.prepare("SELECT COUNT(*) AS n FROM task_review_findings WHERE task_id = ? AND selected_for_fix = 1");

  const refsOf = (taskId: number): ReviewRefs => new Map(reviews.list("task_id = ?", [taskId]).map((r) => [r.id, { side: r.side, number: r.review_number }]));

  const getFinding = (taskId: number, findingId: number): TaskReviewFinding | undefined => {
    const f = findings.get(findingId);
    if (!f || f.task_id !== taskId) return undefined;
    return hydrateFinding(f, refsOf(taskId), entries.list("finding_id = ?", [f.id]));
  };

  const addEntry = (taskId: number, findingId: number, kind: FindingEntryKind, e: { reviewId: number | null; note: string | null; actor: Actor }) =>
    entries.insert({ task_id: taskId, finding_id: findingId, review_id: e.reviewId, kind, note: e.note, actor: e.actor, created_at: clock.iso() });

  /** ☑ を付ける・外す（変わった指摘の ID を返す。付けるのは未対応だけで、ほかは飛ばす） */
  const setSelection = (taskId: number, findingIds: readonly number[], selected: boolean): number[] =>
    tx(db, () => findingIds.filter((id) => (selected ? check : uncheck).run(taskId, id).changes > 0));

  return {
    listFindings(taskId: number): TaskReviewFinding[] {
      const refs = refsOf(taskId);
      const byFinding = new Map<number, FindingEntryRow[]>();
      for (const e of entries.list("task_id = ?", [taskId])) byFinding.set(e.finding_id, [...(byFinding.get(e.finding_id) ?? []), e]);
      return findings.list("task_id = ?", [taskId]).map((f) => hydrateFinding(f, refs, byFinding.get(f.id) ?? []));
    },
    getFinding,
    /** ☑ の付いた指摘の数（どれも未対応。直しのリストの「直す指摘の数」） */
    checkedCount: (taskId: number): number => (selectCheckedCount.get(taskId) as { n: number }).n,
    addFinding(taskId: number, input: NewFinding): TaskReviewFinding {
      return tx(db, () => {
        const now = clock.iso();
        const row = findings.insert({
          task_id: taskId,
          first_review_id: input.reviewId,
          title: input.title,
          body: input.body,
          evidence: input.evidence,
          side: input.side,
          part: input.part,
          status: "open",
          resolution: null,
          selected_for_fix: input.selected,
          ...chipColumns(input.chip),
          ...answerColumns(null),
          created_by: input.actor,
          updated_by: input.actor,
          created_at: now,
          updated_at: now,
        });
        addEntry(taskId, row.id, "reported", { reviewId: input.reviewId, note: null, actor: input.actor });
        return getFinding(taskId, row.id)!;
      });
    },
    /** 指摘の状態を変え、経緯（修正済み・見送り・再指摘）を残す（再指摘の経緯だけレビューに紐づける） */
    updateFindingStatus(taskId: number, findingId: number, input: FindingStatusChange): TaskReviewFinding {
      return tx(db, () => {
        const open = input.status === "open";
        const entryKind: FindingEntryKind = input.status === "open" ? "reopened" : input.status;
        findings.update(findingId, {
          status: input.status,
          resolution: open ? null : input.note,
          selected_for_fix: open ? input.selected : false,
          ...(input.chip ? chipColumns(input.chip) : {}),
          ...(input.clearAnswer ? answerColumns(null) : {}),
          updated_by: input.actor,
        });
        addEntry(taskId, findingId, entryKind, { reviewId: open ? input.reviewId : null, note: input.note, actor: input.actor });
        return getFinding(taskId, findingId)!;
      });
    },
    /** チップを付け替える（☑ と問いはそのまま。問いがなければ、直す前に AI がチャットで聞く） */
    setNeedsHuman(taskId: number, findingId: number, needsHuman: boolean, actor: Actor): TaskReviewFinding {
      findings.update(findingId, { needs_human: needsHuman, updated_by: actor });
      return getFinding(taskId, findingId)!;
    },
    /** 答えを書き、経緯に残す（note は経緯に残す答えの文。答えを消したあとも見返せるように）。selected は書いたあとの ☑ */
    setAnswer(taskId: number, findingId: number, input: { answer: FindingAnswer; note: string; selected: boolean; actor: Actor }): TaskReviewFinding {
      return tx(db, () => {
        findings.update(findingId, { ...answerColumns(input.answer), selected_for_fix: input.selected, updated_by: input.actor });
        addEntry(taskId, findingId, "answered", { reviewId: null, note: input.note, actor: input.actor });
        return getFinding(taskId, findingId)!;
      });
    },
    setSelection,
    /**
     * 直しを始めるときに選んだ指摘に ☑ を付ける（ほかの指摘の ☑ は外さない。☑ は直し終えるか人や AI が外すまで残し、状態を移しても消さないため）。
     * 新しく付けた指摘の ID を返す（もう付いていたものは入らない）
     */
    markFixTargets: (taskId: number, findingIds: readonly number[]): number[] => setSelection(taskId, findingIds, true),
    /** ☑ を外す（直しの開始を取り消したときに、そのとき新しく付けた ☑ だけを戻す） */
    unmarkFixTargets(taskId: number, findingIds: readonly number[]): void {
      setSelection(taskId, findingIds, false);
    },
  };
}
