// 欄の間（共通のノートとプロジェクト・プロジェクトどうし）でノートを動かす。ノートのチャット（フォルダなら中のノートのものも）と、その子チャットも
// 行き先のプロジェクトへ移す（workplaceMove の move。区切りを置き、会話を新しいセッションに写す）。ノートとチャットがほかのプロジェクトに
// 分かれてつながりが切れないよう、作業中のチャットがあればファイルを動かす前に断り、チャットを移せなければファイルとチャットを元に戻す
import type { Actor } from "@shared/foundation/actors";
import type { Chat } from "@shared/chat/types";
import type { Occupied } from "@shared/foundation/workplaceHold";
import type { NoteRef } from "@shared/notes/types";
import { isCommonProject, isMoveTargetProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { requireFree, type ChatRunPort, type ChatStoreDeps } from "@/features/chat/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import { Conflict, NotFound } from "@/foundation/core/errors";
import type { CommonNotes } from "./commonNotes";
import type { NoteService } from "./service";

export interface NoteTransferDeps {
  notes: Pick<NoteService, "move" | "moveAcross">;
  store: Pick<ChatStoreDeps, "chats" | "projects">;
  occupiedBy(chatId: number): Occupied | null;
  /** 移すチャットをまとめて作業中に数えている間に行う（chat の run/idle.ts） */
  withIdleChats: ChatRunPort["withIdleChats"];
  moveChat: WorkplaceMoveApi["move"];
  common: Pick<CommonNotes, "project" | "unavailable">;
  /** ほかの欄へ動かせない理由（上の機能が登録したもの。動かせるなら null） */
  refusalOf: NoteTransferGuard;
}

/** ほかの欄へ動かせない理由を返す（動かせるなら null。tasks が番号付きのタスクのフォルダを断る） */
export type NoteTransferGuard = (source: Project, from: string, target: Project) => string | null;

/** ノートを動かす関数（行き先が同じプロジェクトなら、ふつうの名前の変更・移動。by は動かしたのが人か AI か） */
export type NoteTransfer = (source: Project, from: string, targetId: number, to: string, by: Actor) => Promise<NoteRef>;

/** 移すチャットのノートのパスを、動かしたあとのパスへ（フォルダなら中のノートも） */
const remap = (notePath: string, from: string, to: string) => (notePath === from ? to : `${to}${notePath.slice(from.length)}`);

/** 行き先のプロジェクト（ゴミ箱・チャットを移せない先（アーカイブ）・使えない共通のノートは、ファイルを動かす前に断る） */
function targetOf(d: NoteTransferDeps, id: number): Project {
  const target = d.store.projects.get(id);
  if (!target) throw new NotFound("移す先のプロジェクトが見つかりません");
  if (!isMoveTargetProject(target)) throw new Conflict(`アーカイブしたプロジェクト「${target.name}」へは、ノートを動かせません`);
  if (isCommonProject(target) && d.common.project()?.id !== target.id) throw new Conflict(`共通のノートを使えないため、ノートを動かせません（${d.common.unavailable()?.message ?? "共通のノートをまだ用意していません"}）`);
  return target;
}

export function createNoteTransfer(d: NoteTransferDeps): NoteTransfer {
  const { chats } = d.store;
  return async (source, from, targetId, to, by) => {
    if (targetId === source.id) return d.notes.move(source, from, to, "notes", by);
    const target = targetOf(d, targetId);
    const refusal = d.refusalOf(source, from, target);
    if (refusal !== null) throw new Conflict(refusal);
    // 移すチャット: ノートのチャット（アーカイブしたものも）と子孫。子孫を先に移す（プロジェクトを移す関数と同じ順）
    const noteChats = chats.noteChats(source.id, from);
    const family: Chat[] = noteChats.flatMap((chat) => [...chats.descendants(chat.id), chat]);
    const ids = family.map((chat) => chat.id);
    // 途中で断られて半分だけ移ることがないよう、動かす前に全部を見る
    requireFree(
      ids,
      (chatId) => d.occupiedBy(chatId),
      `「${from}」のノートのチャット（か、その子チャット）が作業中なので、ほかの欄へ動かせません。終わってから（または中断してから）動かしてください`,
    );
    const moveAll = async () => {
      await d.notes.moveAcross(source, from, target, to, by);
      const moved: Chat[] = [];
      try {
        for (const chat of family) {
          await d.moveChat(chat.id, { worktreePath: null, projectId: target.id, reason: "project_moved" });
          moved.push(chat);
          if (chat.note_path !== null) chats.setNotePath(chat.id, remap(chat.note_path, from, to));
        }
      } catch (e) {
        // 途中で失敗したら、移したチャットとファイルを元のプロジェクトへ戻す（ノートとチャットを別のプロジェクトに分けたままにしない。
        // 元のプロジェクトがアーカイブしてあっても戻せるよう、移せる先かを見ない returning で）
        for (const chat of moved.reverse()) {
          await d.moveChat(chat.id, { worktreePath: null, projectId: source.id, reason: "project_moved", returning: true }).catch(() => {});
          if (chat.note_path !== null) chats.setNotePath(chat.id, chat.note_path);
        }
        await d.notes.moveAcross(target, to, source, from).catch(() => {});
        throw e;
      }
    };
    // ファイルを動かし始めてからチャットを移し終えるまで、全員を作業中に数える（その間に始めた作業が、動かす前のノートを見失い、途中で移らないように）
    await d.withIdleChats(ids, "move_workplace", "移動", moveAll, { check: false });
    return { path: to };
  };
}
