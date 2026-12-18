// タスクの AI ツール（edit_task）のうち、レビュー指摘の登録・更新（aiTaskWrites.ts から呼ぶ）
import type { Project } from "@shared/projects/types";
import { FINDING_STATUS_LABELS, reviewTitle, type FindingStatus, type ReviewWorkplace } from "@shared/tasks/reviews";
import { need, type TaskToolDeps } from "./aiTaskBase";
import type { TaskRow } from "./db/tasks";

export interface FindingToolInput {
  kind: "add_finding" | "update_finding";
  title?: string;
  body?: string;
  evidence?: string;
  finding_id?: number;
  finding_status?: FindingStatus;
  note?: string;
}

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
  if (input.kind === "add_finding") {
    const title = need(input.title, "title", input.kind);
    await approve(`レビュー指摘「${title}」を登録する`);
    const finding = await d.edits.findings.add(project, row.number, { title, body: input.body ?? "", evidence: input.evidence ?? null }, "ai", workplace);
    const side = finding.first_review_side;
    const round = side === null || finding.first_review_number === null ? "" : `（${reviewTitle(side, finding.first_review_number)}）`;
    return `${label}にレビュー指摘「${finding.title}」（ID ${finding.id}）を登録しました${round}。`;
  }
  const findingId = need(input.finding_id, "finding_id", input.kind);
  const status = need(input.finding_status, "finding_status", input.kind);
  if (status === "wont_fix") throw new Error("レビュー指摘を「見送り」にできるのは利用者だけです");
  const current = d.service.reviews.getFinding(row.id, findingId);
  if (!current) throw new Error(`${label}にレビュー指摘 ID ${findingId} はありません（read_task で ID を確かめてください）`);
  const note = input.note?.trim() || null;
  if (status === "fixed" && !note) throw new Error("finding_status: fixed のときは修正内容を note に書いてください");
  await approve(`レビュー指摘 ID ${findingId}「${current.title}」を${FINDING_STATUS_LABELS[status]}にする`);
  const updated = await d.edits.findings.update(project, row.number, findingId, { status, note }, "ai", workplace);
  const extra =
    status === "fixed" && row.state === "impl_review_fixing"
      ? (() => {
          const c = d.service.reviews.findingSummaryOf(row.id);
          return c.selectedTotal > 0 && c.selectedDone >= c.selectedTotal
            ? `選んだ修正対象の指摘が全部対応済みです（${c.selectedDone}/${c.selectedTotal}）。作業を終えたら edit_task の state で実装後レビュー修正済み（impl_review_fixed）にしてください。`
            : `（修正対象の進み: ${c.selectedDone}/${c.selectedTotal}）`;
        })()
      : "";
  return `${label}のレビュー指摘 ID ${updated.id}「${updated.title}」を${FINDING_STATUS_LABELS[updated.status]}にしました。${extra}`;
}
