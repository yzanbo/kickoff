// 通知の中身（純粋な関数）: チャットの完了・失敗・回答待ち・AI からの知らせと CI の失敗を、この Mac の通知の文と、スマホのプッシュの短い文にする。
// スマホのプッシュには会話の中身を載せない（チャットの名前と状態・本体の ID とチャットの ID だけ。押したら本体から読む）
import type { Approval } from "@shared/chat/approvalTypes";
import { chatLabelText } from "@shared/chat/chatLabel";
import type { Chat } from "@shared/chat/types";
import type { Notice, NoticeKind, NoticeTarget } from "@shared/foundation/ipc/notifications";

/** 知らせに出すチャットの名前（子チャットは「子チャット: 」、ノートのチャットは「ノート: 」を頭に。タスクのチャットは番号と状態を添える） */
export function noticeChatName(chat: Pick<Chat, "title" | "parent_chat_id" | "note_path" | "task">): string {
  const kind = chat.parent_chat_id !== null ? "子チャット: " : chat.note_path !== null ? "ノート: " : "";
  return `${kind}${chatLabelText(chat, "ui")}`;
}

const PUSH_STATUS: Record<NoticeKind, string> = {
  completed: "終わりました",
  failed: "失敗しました",
  approval: "回答を待っています",
  ci_failed: "CI が落ちました",
  ai_notice: "AI からの知らせ",
  pr_cleanup: "ワークツリーの片付け",
};

/**
 * 作業が終わった・失敗した（作業中から変わったときだけ呼ぶ）。notes = 終わったときに添える行（タスクを人の番へ移した・ステップを書いたなど。この Mac の通知の本文だけに足し、
 * スマホのプッシュには載せない）
 */
export function chatNotice(chat: Chat, projectName: string, notes: readonly string[] = []): Notice | null {
  if (chat.status !== "completed" && chat.status !== "failed") return null;
  const name = noticeChatName(chat);
  const target: NoticeTarget = { kind: "chat", project_id: chat.project_id, chat_id: chat.id };
  if (chat.status === "completed") {
    return { kind: "completed", target, title: `✓ 完了: ${name}`, body: [`${projectName} ・ AI の作業が終わりました`, ...notes].join("\n"), push: { title: name, body: PUSH_STATUS.completed } };
  }
  return { kind: "failed", target, title: `✕ 失敗: ${name}`, body: `${projectName} ・ ${chat.error?.slice(0, 120) ?? "エラーで止まりました"}`, push: { title: name, body: PUSH_STATUS.failed } };
}

/** 回答待ち（ツールの承認・AI からの質問・再開するかの確かめ・プロジェクトの信頼） */
export function approvalNotice(approval: Approval, chat: Chat | null, projectName: string): Notice {
  const name = chat ? noticeChatName(chat) : "チャット";
  const why =
    approval.kind === "reconnect"
      ? "通信が切れて止まりました。再開するか選んでください"
      : approval.kind === "usage_limit"
        ? "使用枠が戻りました。続きから再開するか選んでください"
        : approval.kind === "trust"
          ? `${approval.description ?? "プロジェクトの信頼の答えを待っています"}。チャットを開いて選んでください`
          : approval.agent_id
          ? "サブエージェントが確認を待っています"
          : "AI が確認を待っています";
  return {
    kind: "approval",
    target: { kind: "chat", project_id: approval.project_id, chat_id: approval.chat_id },
    title: `回答待ち: ${name}`,
    body: `${projectName} ・ ${why}`,
    push: { title: name, body: PUSH_STATUS.approval },
  };
}

/**
 * AI からの知らせ（AI の notify_user）: この Mac の通知には本文を出し、
 * スマホのプッシュには本文を載せない（外のサーバーを通るため。チャットの名前と「AI からの知らせ」だけ。押すと Kickoff の中で読む）
 */
export function aiNotice(chat: Chat, message: string, projectName: string): Notice {
  const name = noticeChatName(chat);
  return {
    kind: "ai_notice",
    target: { kind: "chat", project_id: chat.project_id, chat_id: chat.id },
    title: `AI からの知らせ: ${name}`,
    body: `${projectName} ・ ${message}`,
    push: { title: name, body: PUSH_STATUS.ai_notice },
  };
}

/** 落ちた CI の実行（github の知らせ ci_failed の中身のうち、知らせに使う欄。github は通知より上の機能なので形だけで受ける） */
interface CiFailureFacts {
  project_id: number;
  run_id: number;
  workflow: string;
  number: number;
  branch: string;
  title: string;
}

/** 見張っているブランチの CI が落ちた */
export function ciNotice(failure: CiFailureFacts, projectName: string): Notice {
  return {
    kind: "ci_failed",
    target: { kind: "ci", project_id: failure.project_id, run_id: failure.run_id },
    title: `✕ CI が落ちました: ${failure.branch}`,
    body: `${projectName} ・ ${failure.workflow} #${failure.number}「${failure.title}」`,
    push: { title: projectName, body: `${PUSH_STATUS.ci_failed}（${failure.branch}）` },
  };
}
