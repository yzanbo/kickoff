// チャットの作業場所を移す（見出しのチップ・右クリックの「作業場所を変更」から）:
// 移す先で作業中のチャットがあれば新しいチャットと同じ設定に従い、移す前の確かめ（残る変更 / 持っていく・動いているもの）を出して、移す予約をする
// （用意を待たずに返る。様子は、チャットの送信待ちの予約の行に出る。作業中のチャットなら、作業が終わってから移る）
import type { Chat } from "@shared/chat/types";
import { CHATS_SECTION_NAME } from "@shared/chat/settingsNames";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { movedConversationNote } from "@shared/workplaceMove/workplaceMoves";
import { errorMessage } from "@shared/foundation/errors";
import { workplaceMoveApi } from "./api";
import { CARRY_LATER_NOTE, carryLabel, changesLeftNotes, leftNotes, movesLater, neighborNotes, RESERVED_WORKTREE, submoduleNotes } from "./moveNotes";
import { storage } from "./storage";
import { busyNamesAt, checkBusyWorkplace, currentChats } from "@/features/chat/ui";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { confirmUnlessSkipped } from "@/foundation/ui/kit/confirmUnlessSkipped";
import { showToast } from "@/foundation/ui/kit/toast";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";

/** 確かめに並べるファイルの数（多ければ「ほか n 件」） */
const LISTED_FILES = 12;

/** 作業場所を移せない理由（実行環境を整えるチャット。押せなくして説明に出す。移せれば null） */
export const workplaceMoveBlock = (chat: Pick<Chat, "untracked_only">): string | null =>
  chat.untracked_only ? "実行環境を整えるチャットは、そのワークツリーのためのものなので作業場所を移せません" : null;

/** ファイルの一覧の文（多ければ頭だけ） */
function fileList(files: string[]): string {
  const shown = files.slice(0, LISTED_FILES).map((f) => `・${f}`);
  if (files.length > LISTED_FILES) shown.push(`・ほか ${files.length - LISTED_FILES} 件`);
  return shown.join("\n");
}

/** 移す先の呼び名（確かめの見出し） */
const placeName = (place: WorkplaceChoice, label: string | undefined) =>
  place.kind === "main" ? "本体" : place.kind === "new" ? `新しいワークツリー（${place.branch}）` : `ワークツリー（${label ?? place.path}）`;

/** 確かめの本文（元の場所に残るものと、移したあとの会話。変更の文は持っていけるかで別に作る） */
const checkLines = (check: WorkplaceMoveCheck, chat: Pick<Chat, "provider">): string[] => [
  ...leftNotes(check),
  `${movedConversationNote(chat.provider)}。移す前の発言への巻き戻し・分岐は、会話を記録で引き継ぎます。子チャットは移りません。`,
];

/** 変更を持っていくと巻き込みうる、同じ作業場所で作業中のほかのチャットの文 */
const neighborLines = (chat: Pick<Chat, "id" | "project_id" | "worktree_path">): string[] =>
  neighborNotes(busyNamesAt(currentChats({ projectId: chat.project_id }), chat.worktree_path, chat.id));

/**
 * 作業場所を移す前の確かめ。やめたら null、移してよければ変更を持っていくか（carry）を返す。
 * 新しいワークツリーへ移すときに、コミットしていない変更がある・作業中（移るまでに変更が増える）なら、変更を持っていくか選ぶため常に確かめを出す（設定で省略しない）
 */
export async function confirmWorkplaceMove(place: WorkplaceChoice, check: WorkplaceMoveCheck, chat: Pick<Chat, "id" | "project_id" | "worktree_path" | "provider" | "status">, label?: string): Promise<{ carry: boolean } | null> {
  const later = movesLater(chat);
  const title = later ? `作業が終わったら、作業場所を ${placeName(place, label)} に移しますか` : `作業場所を ${placeName(place, label)} に移しますか`;
  const confirmLabel = later ? "予約する" : "移す";
  const lines = checkLines(check, chat);
  if (place.kind === "new" && !check.missing && (check.changes.length > 0 || later)) {
    const picked = await confirm({
      title,
      message: [
        check.changes.length > 0 ? `元の作業場所にコミットしていない変更が${later ? "、いま" : ""} ${check.changes.length} ファイルあります。` : "元の作業場所に、コミットしていない変更はいまありません。",
        later ? CARRY_LATER_NOTE : "持っていくと元の場所からは消えます。ほかのチャットの変更が混ざっていないか、一覧で確かめてください。",
        ...neighborLines(chat),
        "元のブランチが同じ所を変えていると、ぶつかることがあります。そのときも移し、ぶつかったファイルを知らせるので、移した先で直してください。",
        ...(check.changes.length > 0 ? [fileList(check.changes)] : []),
        ...submoduleNotes(check),
        ...lines,
      ].join("\n\n"),
      confirmLabel,
      checks: [{ label: carryLabel(later), initial: false }],
    });
    return picked ? { carry: Boolean(picked.checked[0]) } : null;
  }
  // 新しいワークツリーでここへ来るのは、変更がサブモジュールの中だけのとき
  const changes = [...changesLeftNotes(check), ...submoduleNotes(check)];
  const ok = await confirmUnlessSkipped(
    storage.settings.confirmMove,
    { title, message: [...changes, ...lines].join("\n\n"), confirmLabel },
    { label: "次回以降表示しない", backIn: CHATS_SECTION_NAME.label },
  );
  return ok ? { carry: false } : null;
}

/**
 * 作業場所を移す予約をする（やめた・予約できなかったら何もしない。できなかった理由はダイアログで出す）。label はいまあるワークツリーの呼び名（確かめの見出し）。
 */
export async function moveChatWorkplace(chat: Chat, target: WorkplaceChoice, label?: string): Promise<void> {
  let place = target;
  if (place.kind !== "new") {
    // 移す先で、ほかのチャットが作業中なら新しいチャットと同じ設定に従う
    const choice = await checkBusyWorkplace(chat.project_id, place.kind === "main" ? null : place.path, { except: chat.id, onExisting: "refuse" });
    if (!choice) return;
    if (choice !== "here") place = { kind: "new", ...choice };
  }
  let check: WorkplaceMoveCheck;
  try {
    check = await workplaceMoveApi("GET /api/chats/:chatId/workplace", { params: { chatId: chat.id } });
  } catch (e) {
    await alert("作業場所を変えられませんでした", errorMessage(e));
    return;
  }
  if (check.blocked) {
    await alert("作業場所を変えられません", check.blocked);
    return;
  }
  if (place.kind === "existing" && check.reserved.includes(place.path)) {
    await alert("このワークツリーには移せません", RESERVED_WORKTREE);
    return;
  }
  const confirmed = await confirmWorkplaceMove(place, check, chat, label);
  if (!confirmed) return;
  const { carry } = confirmed;
  try {
    const body = {
      worktree_path: place.kind === "existing" ? place.path : null,
      ...(place.kind === "new" ? { new_worktree_branch: place.branch, new_worktree_base: place.base } : {}),
      ...(carry ? { carry: true } : {}),
    };
    await workplaceMoveApi("POST /api/chats/:chatId/workplace", { params: { chatId: chat.id }, body });
    // 移り終えたこと・持っていった変更は会話の区切りに、作れなかったことは予約の行に出る（右クリックから移したチャットは開いていないので、始めたことだけ知らせる）
    showToast(movesLater(chat) ? `作業が終わったら、作業場所を ${placeName(place, label)} に移します` : `作業場所を ${placeName(place, label)} に移しています`);
  } catch (e) {
    await alert("作業場所を変えられませんでした", errorMessage(e));
  }
}
