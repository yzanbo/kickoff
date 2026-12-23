// レビュー指摘の画面の操作（☑ の付け外し・チップの付け替え・答える・状態を変える・［すべてチェック］）。どれもコアに頼み、返った 1 件の画面に差し替える
import { FINDING_STATUS_LABELS, type FindingAnswerBody, type FindingPatch, type FindingStatus, type TaskReviewFinding } from "@shared/tasks/reviews";
import { TASK_TEXT_MAX } from "@shared/tasks/types";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

const failed = reportFailure("レビュー指摘を更新できませんでした");

/** 操作する指摘（どのタスクのどれか） */
export interface FindingTarget {
  projectId: number;
  number: number;
  finding: TaskReviewFinding;
}

/** 変えられたか（失敗は知らせて false。欄に書いた文を消してよいかを、呼ぶ側が決められるように） */
const patchFinding = (t: FindingTarget, body: FindingPatch): Promise<boolean> =>
  tasksApi("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { projectId: t.projectId, number: t.number, findingId: t.finding.id }, body }).then(
    (d) => {
      putTaskDetail(t.projectId, d);
      return true;
    },
    (e: unknown) => {
      void failed(e);
      return false;
    },
  );

/** ☑ を付け外しする（未対応の指摘だけ。人はどの状態でも付け外しできる） */
export const setFindingChecked = (t: FindingTarget, checked: boolean): Promise<boolean> => patchFinding(t, { selected_for_fix: checked });

/** チップを付け替える（AI に任せてよい ↔ 人の判断が要る。☑ はそのまま） */
export const toggleFindingChip = (t: FindingTarget): Promise<boolean> => patchFinding(t, { needs_human: !t.finding.needs_human });

/**
 * 答える（選択肢・「そのほか」は ☑ が付き、「直さない」はすぐ見送り）。「直さない」に AI の理由がなければ、選んだ人に「見送りの理由」を書いてもらう
 * （見送りには理由が要るため）。返すのは、答えられたか
 */
export async function answerFinding(t: FindingTarget, body: FindingAnswerBody): Promise<boolean> {
  if (body.kind !== "skip" || t.finding.skip_reason !== null) return patchFinding(t, { answer: body });
  const reason = await prompt({ title: "見送りの理由", label: t.finding.title, initial: "", maxLength: TASK_TEXT_MAX, confirmLabel: FINDING_STATUS_LABELS.wont_fix });
  const note = reason?.value.trim();
  return note ? patchFinding(t, { answer: body, note }) : false;
}

/** 状態を変えるときの欄の見出しと説明（見送りは理由が要る。未対応に戻すと ☑ が付き、答えは消えて経緯に残る） */
function statusPromptOf(f: TaskReviewFinding, status: FindingStatus): { title: string; message: string | undefined } {
  if (status === "wont_fix") return { title: "見送りの理由", message: undefined };
  if (status === "fixed") return { title: "修正済みとして記録", message: undefined };
  return { title: "未対応に戻す", message: f.answer === null ? "☑ を付けます。" : "☑ を付け、答えを消します（答えは経緯に残ります）。" };
}

/** 状態を変える（［修正済み…］［見送り…］［未対応に戻す…］。見送りは理由が要り、ほかは書かなくてもよい） */
export async function changeFindingStatus(t: FindingTarget, status: FindingStatus): Promise<void> {
  const isDismiss = status === "wont_fix";
  const { title, message } = statusPromptOf(t.finding, status);
  const answer = await prompt({ title, message, label: t.finding.title, initial: "", optional: !isDismiss, maxLength: TASK_TEXT_MAX, confirmLabel: FINDING_STATUS_LABELS[status] });
  if (!answer) return;
  const note = answer.value.trim() || null;
  if (isDismiss && !note) return;
  await patchFinding(t, { status, note });
}

/** 直す範囲の未対応の ☑ をまとめて付け外しする（［〇〇の未対応をすべてチェック］・［チェックをすべて外す］） */
export const checkAllFindings = (projectId: number, number: number, selected: boolean): Promise<void> =>
  tasksApi("PUT /api/projects/:projectId/tasks/:number/findings/selection", { params: { projectId, number }, body: { selected } }).then((d) => putTaskDetail(projectId, d), failed);
