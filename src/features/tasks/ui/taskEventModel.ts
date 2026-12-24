// 1 件の画面の「記録」の 1 行の文と、タスク候補の名前・見出しの変え方の文（誰が・いつは部品が添える。時刻の書き方は画面の土台の time に任せる）
import { formatTaskNumber, TASK_STATE_LABELS, taskTitle } from "@shared/chat/chatTask";
import { parentPath } from "@shared/foundation/path";
import { candidateItemName } from "@shared/tasks/names";
import { taskGitHubLinkLabel } from "@shared/tasks/githubLinks";
import { FINDING_STATUS_LABELS, reviewTitle } from "@shared/tasks/reviews";
import type { TaskEventDetail } from "@shared/tasks/history";
import { PROPOSAL_KIND_LABELS, TASK_REF_KIND_LABELS, type TaskRefKind } from "@shared/tasks/types";
import { closingRecordLines } from "./closing/closingRecordModel";
import { refLabelOf } from "./refModel";
import { firstLine } from "./taskStateModel";

/** 理由・メモは 1 行目だけを括弧に入れる（全文は取消の理由の欄にある） */
const reasonPart = (reason: string | null): string => {
  const line = firstLine(reason);
  return line ? `（理由: ${line}）` : "";
};

/** ステップの文（1 行目だけ） */
const stepPart = (text: string): string => `「${firstLine(text) ?? text}」`;

/** レビューの観点をどう変えたか */
const VIEWPOINT_TEXTS = {
  added: (t: string) => `観点${t}を足した`,
  edited: (t: string) => `観点を${t}に直した`,
  removed: (t: string) => `観点${t}を消した`,
  checked: (t: string) => `観点${t}にチェックを入れた`,
  unchecked: (t: string) => `観点${t}のチェックを外した`,
} satisfies Record<Extract<TaskEventDetail, { kind: "viewpoint" }>["change"], (text: string) => string>;

/** 参考資料の名前と種類（参考資料の欄の行と同じ名前。タスク・チャットは記録したときの名前、ほかのプロジェクトのタスクはそのときのプロジェクトの名前も） */
const refPart = (ref: { ref_kind: TaskRefKind; target: string; title: string | null; project: string | null }): string =>
  `「${refLabelOf({ kind: ref.ref_kind, target: ref.target }, ref.title ?? undefined, { project: ref.project }).label}」（${TASK_REF_KIND_LABELS[ref.ref_kind]}）`;

/**
 * タスク候補の名前・見出しをどう変えたか（from・to はタスク候補のフォルダからの相対パス。見出しはタスク候補の中のフォルダで、直下は見出しなし）。
 * 「名前を「a」から「b」に変えた」「見出しを「X」にした」「見出し「X」から外した」。両方変えたら「、」でつなぎ、どちらも変わらなければ「動かした」
 */
export function candidateMoveText(from: string, to: string): string {
  const [fromName, toName, fromHeading, toHeading] = [candidateItemName(from), candidateItemName(to), parentPath(from), parentPath(to)];
  const parts: string[] = [];
  if (fromName !== toName) parts.push(`名前を「${fromName}」から「${toName}」に変え`);
  if (fromHeading !== toHeading)
    parts.push(toHeading === null ? `見出し「${fromHeading}」から外し` : fromHeading === null ? `見出しを「${toHeading}」にし` : `見出しを「${fromHeading}」から「${toHeading}」に変え`);
  return parts.length > 0 ? `${parts.join("、")}た` : "動かした";
}

/** 指摘の ☑・チップ・答えの記録の文（answer は答えの文の 1 行目） */
const FINDING_EDIT_TEXTS: Record<Extract<TaskEventDetail, { kind: "finding_edit" }>["change"], (title: string, answer: string | null) => string> = {
  checked: (title) => `レビュー指摘「${title}」に ☑ を付けた`,
  unchecked: (title) => `レビュー指摘「${title}」の ☑ を外した`,
  needs_human: (title) => `レビュー指摘「${title}」を「人の判断が要る」にした`,
  ai_ok: (title) => `レビュー指摘「${title}」を「AI に任せてよい」にした`,
  answered: (title, answer) => (answer ? `レビュー指摘「${title}」に答えた（${answer}）` : `レビュー指摘「${title}」に答えた`),
};

/** 完了待ちの相手（「0126 名前」。見つからない相手は番号だけ） */
const waitPart = (waits: readonly { number: number; name: string | null }[]): string =>
  waits.map(({ number, name }) => `「${name === null ? formatTaskNumber(number) : taskTitle({ number, name })}」`).join("・");

/** 何が変わったか */
export function eventText(detail: TaskEventDetail): string {
  switch (detail.kind) {
    case "created":
      return detail.from_candidate ? `タスク候補の「${candidateItemName(detail.from_candidate)}」からタスク化した` : "タスクを作った";
    case "imported":
      return detail.from_backup ? "控えから取り込んだ" : "フォルダを取り込んだ";
    case "state":
      return `状態を「${TASK_STATE_LABELS[detail.from]}」から「${TASK_STATE_LABELS[detail.to]}」にした${reasonPart(detail.reason)}`;
    case "renamed":
      return `名前を「${detail.from}」から「${detail.to}」に変えた`;
    case "cancel_reason":
      return `取消の理由を直した${reasonPart(detail.reason)}`;
    case "closing": {
      const { done, left } = closingRecordLines(detail.result);
      // 空の結果は、前の片付けの残りを手で片付けたか、残すと決めて終えたときだけ記録される
      return `${TASK_STATE_LABELS[detail.to]}の片付け: ${[...done, ...left].join("。") || "新しく片付けたものはありません"}`;
    }
    case "chat_linked":
      return `チャット「${detail.title}」をつないだ`;
    case "chat_unlinked":
      if (detail.left_project) return `チャット「${detail.title}」をほかのプロジェクトへ移したので外れた`;
      return detail.moved ? `チャット「${detail.title}」をほかのタスクへつなぎ替えた` : `チャット「${detail.title}」を外した`;
    case "proposal":
      return `確かめ「${PROPOSAL_KIND_LABELS[detail.proposal]}」を${detail.result === "accepted" ? "押した" : "しないにした"}`;
    case "step_added":
      return `ステップ${stepPart(detail.text)}を足した`;
    case "step_edited":
      return `ステップを${stepPart(detail.text)}に直した`;
    case "step_removed":
      return `ステップ${stepPart(detail.text)}を消した`;
    case "step_checked":
      return detail.checked ? `ステップ${stepPart(detail.text)}にチェックを入れた` : `ステップ${stepPart(detail.text)}のチェックを外した`;
    case "step_goal":
      return `ステップ${stepPart(detail.text)}を完了条件にした`;
    case "steps_reordered":
      return "ステップを並べ替えた";
    case "review_steps_written":
      return `レビューの観点を書き直した（${detail.count} 個）`;
    case "viewpoint":
      return VIEWPOINT_TEXTS[detail.change](stepPart(detail.text));
    case "finding_added":
      // 側のない古い記録は実装後レビュー
      return detail.review_number === null ? `レビュー指摘「${detail.title}」を登録した` : `${reviewTitle(detail.review_side ?? "impl", detail.review_number)}で指摘「${detail.title}」を登録した`;
    case "finding_status": {
      const note = firstLine(detail.note);
      const base = `レビュー指摘「${detail.title}」を「${FINDING_STATUS_LABELS[detail.from]}」から「${FINDING_STATUS_LABELS[detail.to]}」にした`;
      return note ? `${base}（${note}）` : base;
    }
    case "fix_targets_selected":
      return `直すレビュー指摘を ${detail.count} 件選んで ☑ を付けた`;
    case "finding_edit":
      return FINDING_EDIT_TEXTS[detail.change](detail.title, firstLine(detail.answer));
    case "findings_checked":
      return detail.checked ? `直す範囲の未対応 ${detail.count} 件に ☑ を付けた` : `直す範囲の未対応 ${detail.count} 件の ☑ を外した`;
    case "github_link_added":
      return `GitHub の ${taskGitHubLinkLabel({ kind: detail.link_kind, repo: detail.repo, number: detail.number })} を紐づけた`;
    case "github_link_removed":
      return `GitHub の ${taskGitHubLinkLabel({ kind: detail.link_kind, repo: detail.repo, number: detail.number })} の紐づけを外した`;
    case "ref_added":
      return `参考資料に${refPart(detail)}を足した`;
    case "ref_memo": {
      const note = firstLine(detail.memo);
      return note ? `参考資料${refPart(detail)}のメモを直した（メモ: ${note}）` : `参考資料${refPart(detail)}のメモを消した`;
    }
    case "ref_removed":
      return `参考資料から${refPart(detail)}を外した`;
    case "waits_added":
      return `${waitPart(detail.waits)}の完了待ちを付けた`;
    case "waits_removed":
      return `${waitPart(detail.waits)}の完了待ちを外した`;
    case "waits_dropped":
      return `控えにあった完了待ちを入れなかった（${detail.waits.map((w) => `${formatTaskNumber(w.target)}: ${w.why}${w.reason === null ? "" : `。書いてあった理由: ${w.reason}`}`).join("、")}）`;
    case "candidate_added":
      return `タスク候補に「${candidateItemName(detail.path)}」を入れた`;
    case "candidate_moved":
      return `タスク候補で${candidateMoveText(detail.from, detail.to)}`;
  }
}
