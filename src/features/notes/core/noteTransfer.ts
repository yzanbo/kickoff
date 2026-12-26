// 欄の間（共通のノートとプロジェクト・プロジェクトどうし）でノートを動かす。ノートのチャット（フォルダなら中のノートのものも）と、その子チャットも
// 行き先のプロジェクトへ移す（workplaceMove の moveToProject。区切りを置き、会話を新しいセッションに写す。全員が移るか、1 件も移らないか）。
// ノートとチャットがほかのプロジェクトに分かれてつながりが切れないよう、作業中のチャットがあればファイルを動かす前に断り、チャットを移せなければファイルを元に戻す
import type { Actor } from "@shared/foundation/actors";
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
  notes: Pick<NoteService, "move" | "moveAcross" | "movableFiles" | "refuseTarget">;
  store: Pick<ChatStoreDeps, "chats" | "projects">;
  occupiedBy(chatId: number): Occupied | null;
  /** 移すチャットをまとめて作業中に数えている間に行う（chat の run/idle.ts） */
  withIdleChats: ChatRunPort["withIdleChats"];
  /** ノートのチャットの、作業場所を移す予約を取りやめる（chat の clearReservations.ts） */
  clearReservations(projectId: number, path: string): Promise<void>;
  /** 予約が残っていれば 409 */
  requireNoReservation(chatId: number, action: string): void;
  moveChats: WorkplaceMoveApi["moveToProject"];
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
  return async (source, from, targetId, given, by) => {
    if (targetId === source.id) return d.notes.move(source, from, given, "notes", by);
    const target = targetOf(d, targetId);
    const refusal = d.refusalOf(source, from, target);
    if (refusal !== null) throw new Conflict(refusal);
    // 移すチャット: ノートのチャット（アーカイブしたものも）と子孫
    const moving = () => {
      const noteChats = chats.noteChats(source.id, from);
      return { noteChats, ids: noteChats.flatMap((chat) => [chat, ...chats.descendants(chat.id)]).map((chat) => chat.id) };
    };
    let { noteChats, ids } = moving();
    // 途中で断られて半分だけ移ることがないよう、動かす前に全部を見る
    requireFree(
      ids,
      (chatId) => d.occupiedBy(chatId),
      `「${from}」のノートのチャット（か、その子チャット）が作業中なので、ほかの欄へ動かせません。終わってから（または中断してから）動かしてください`,
    );
    // 守りが断るなら、予約だけが消えないように、取りやめる前に断る
    await d.notes.movableFiles(source, from, "notes");
    d.notes.refuseTarget(target, given, "notes");
    // 作業場所を移す予約は、人が動かすなら先に取りやめる（始める前の空のチャットはゴミ箱へ入るので、移すものを数え直す）。AI が動かすときは、ファイルを動かす前に断る
    if (by === "user") await d.clearReservations(source.id, from);
    else for (const id of ids) d.requireNoReservation(id, "ほかの欄へ移動");
    ({ noteChats, ids } = moving());
    const moveAll = async (): Promise<NoteRef> => {
      const to = await d.notes.moveAcross(source, from, target, given, by);
      const repoint = () => {
        for (const chat of noteChats) if (chat.note_path !== null) chats.setNotePath(chat.id, remap(chat.note_path, from, to));
      };
      try {
        await d.moveChats(ids, target.id, { by, check: false, along: repoint });
      } catch (e) {
        // チャットは 1 件も移っていないので、ファイルだけを元の場所へ戻す（ノートとチャットを別のプロジェクトに分けたままにしない）
        await d.notes.moveAcross(target, to, source, from).catch(() => {});
        throw e;
      }
      return { path: to };
    };
    // ファイルを動かし始めてからチャットを移し終えるまで、全員を作業中に数える（その間に始めた作業が、動かす前のノートを見失い、途中で移らないように）
    return d.withIdleChats(ids, "move_workplace", "移動", moveAll, { check: false });
  };
}
