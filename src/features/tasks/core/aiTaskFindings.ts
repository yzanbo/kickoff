// タスクの AI ツール（edit_task）のうち、レビュー指摘の登録・更新・答え・☑ の付け直し（aiTaskWrites.ts から呼ぶ）
import type { Project } from "@shared/projects/types";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { findingChipLabel, fixingSideOf } from "@shared/tasks/findings";
import { nextStateOf } from "@shared/tasks/flow";
import { FINDING_STATUS_LABELS, reviewTitle, type FindingStatus, type ReviewPart, type ReviewWorkplace, type TaskReviewFinding } from "@shared/tasks/reviews";
import { isStepWritingState } from "@shared/tasks/steps";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";
import { answerBodyOfTool, type ChipInput } from "./findingModel";

export interface FindingToolInput extends ChipInput {
  kind: "add_finding" | "update_finding" | "answer_finding" | "select_findings";
  title?: string;
  body?: string;
  evidence?: string;
  part?: ReviewPart;
  finding_id?: number;
  finding_status?: FindingStatus;
  note?: string;
  answer_option?: number;
  answer_text?: string;
  finding_ids?: number[];
}

/**
 * 直し終えたら移す先（修正中の状態だけ。☑ の指摘が全部対応済みになったら案内する。ほかは null）。移す先は次の状態の表（flow.ts）から引く。
 * 修正ステップ作成は、書き終えたら修正中へ進むので案内しない
 */
const fixedStateOf = (state: TaskState): TaskState | null => (fixingSideOf(state) !== null && !isStepWritingState(state) ? nextStateOf(state) : null);

/** 結果の文の指摘の様子（チップと ☑） */
const chipText = (f: Pick<TaskReviewFinding, "needs_human" | "selected_for_fix">): string => `「${findingChipLabel(f.needs_human)}」${f.selected_for_fix ? "・☑ 付き" : "・☑ なし"}`;

export async function runFindingTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  input: FindingToolInput,
  approve: (what: string) => Promise<void>,
  /** レビュー中で回が始まる前なら、回を始めるときに記録する作業場所（呼んだチャットの。分からなければ null） */
  workplace: ReviewWorkplace | null,
): Promise<string> {
  const findingOf = (findingId: number): TaskReviewFinding => {
    const f = d.service.reviews.getFinding(row.id, findingId);
    if (!f) throw new Error(`${label}にレビュー指摘 ID ${findingId} はありません（read_task で ID を確かめてください）`);
    return f;
  };
  switch (input.kind) {
    case "add_finding": {
      const title = need(input.title, "title", input.kind);
      await approve(`レビュー指摘「${title}」を登録する`);
      const finding = await d.edits.findings.add(project, row.number, { title, body: input.body ?? "", evidence: input.evidence ?? null, part: input.part }, "ai", workplace, input);
      const side = finding.first_review_side;
      const round = side === null || finding.first_review_number === null ? "" : `（${reviewTitle(side, finding.first_review_number)}）`;
      return `${label}にレビュー指摘「${finding.title}」（ID ${finding.id}・${chipText(finding)}）を登録しました${round}。`;
    }
    case "answer_finding": {
      const current = findingOf(need(input.finding_id, "finding_id", input.kind));
      const body = answerBodyOfTool(current, input);
      await approve(`レビュー指摘 ID ${current.id}「${current.title}」に答えを書く`);
      const updated = await d.edits.findings.answer(project, row.number, current.id, body, input.note ?? null, "ai");
      return updated.status === "wont_fix"
        ? `${label}のレビュー指摘 ID ${updated.id}「${updated.title}」に「直さない」の答えを書き、見送りにしました（理由: ${updated.resolution ?? ""}）。`
        : `${label}のレビュー指摘 ID ${updated.id}「${updated.title}」に答えを書き、☑ を付けました。直すときは、この答えに従ってください。`;
    }
    case "select_findings": {
      const ids = need(input.finding_ids, "finding_ids", input.kind);
      await approve(`レビュー指摘 ${ids.map((id) => `ID ${id}`).join("・")} だけに ☑ を付け直す`);
      const picked = await d.edits.findings.selectOnly(project, row.number, ids, "ai");
      return `${label}の直す範囲の ☑ を、${picked.map((f) => `ID ${f.id}「${f.title}」`).join("・")}だけにしました（範囲の外の ☑ は変えていません）。`;
    }
    case "update_finding": {
      const current = findingOf(need(input.finding_id, "finding_id", input.kind));
      const status = need(input.finding_status, "finding_status", input.kind);
      const note = input.note?.trim() || null;
      if (status === "fixed" && !note) throw new Error("finding_status: fixed のときは修正内容を note に書いてください");
      // 「そのほか」の答えのある指摘は、その答えを理由にできる（答えが直さない意味のとき）
      if (status === "wont_fix" && !note && current.answer?.kind !== "other") throw new Error("finding_status: wont_fix のときは見送りの理由を note に書いてください（見送りは人に頼まれたときだけ）");
      await approve(`レビュー指摘 ID ${current.id}「${current.title}」を${FINDING_STATUS_LABELS[status]}にする`);
      const updated = await d.edits.findings.update(project, row.number, current.id, { status, note }, "ai", workplace, input);
      const reopened = updated.status === "open" ? `（${chipText(updated)}）` : "";
      const next = updated.status !== "open" ? fixedStateOf(row.state) : null;
      if (next === null) return `${label}のレビュー指摘 ID ${updated.id}「${updated.title}」を${FINDING_STATUS_LABELS[updated.status]}にしました${reopened}。`;
      const c = d.service.reviews.fixRecords.countsOf(row.id, row.state);
      const progress =
        c.fixTotal > 0 && c.fixDone >= c.fixTotal
          ? `☑ の指摘が全部対応済みです（${c.fixDone}/${c.fixTotal}）。作業を終えたら edit_task の state で${TASK_STATE_LABELS[next]}（${next}）にしてください。`
          : `（直す指摘の進み: ${c.fixDone}/${c.fixTotal}）`;
      return `${label}のレビュー指摘 ID ${updated.id}「${updated.title}」を${FINDING_STATUS_LABELS[updated.status]}にしました。${progress}`;
    }
  }
}
