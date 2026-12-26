// 同じプロジェクトの中で、ふつうのノート ⇔ AI に見せないノートへ動かす（POST …/notes/move の to_area）。
// 入れるとき: AI に見せないノートはノートのチャットを持てないので、そのノート（フォルダなら中のノート）のノートのチャットを、選んだ扱い（一緒にゴミ箱へ /
// ふつうのチャットとして残す）でノートから外す。扱いを選んでいなければ、ファイルを動かす前に 409（印 NOTE_CHATS_CHOICE_REQUIRED。画面が聞いてから送り直す）。
// 作業中のチャットがあれば 409（ノートが AI の読めない場所へ移るのに、チャットの AI が作業を続けるため。ファイルを動かしている間に始まった作業も見る）。外せなければファイルを元に戻す。外の画像の許可もふつうのノートのパスで覚えているので忘れる。
// 出すとき: ノートのチャットはないので、そのまま動かす（AI が読めるようになることは画面が確かめる）
import type { Occupied } from "@shared/foundation/workplaceHold";
import { NOTE_AREA_LABELS, NOTE_CHATS_CHOICE_REQUIRED, type HideNoteChats, type NoteArea } from "@shared/notes/areas";
import type { NoteRef } from "@shared/notes/types";
import type { Project } from "@shared/projects/types";
import { requireFree, type ChatApi, type ChatStoreDeps } from "@/features/chat/core/index";
import { Conflict } from "@/foundation/core/errors";
import type { NoteService } from "./service";

export interface NoteAreaMoveDeps {
  notes: Pick<NoteService, "moveBetweenAreas" | "movableFiles" | "refuseTarget">;
  store: Pick<ChatStoreDeps, "chats">;
  occupiedBy(chatId: number): Occupied | null;
  noteChats: Pick<ChatApi["noteChats"], "unlink" | "clearReservations">;
  /** ふつうのノートのパスで覚えている外の画像の許可を忘れる */
  forgetImages(projectId: number, path: string): void;
}

/** 置き場をまたいで動かす関数（from・to はそれぞれの置き場のフォルダからの相対） */
export type NoteAreaMove = (project: Project, move: { from: string; fromArea: NoteArea; to: string; toArea: NoteArea; noteChats?: HideNoteChats }) => Promise<NoteRef>;

export function createNoteAreaMove(d: NoteAreaMoveDeps): NoteAreaMove {
  return async (project, { from, fromArea, to: given, toArea, noteChats }) => {
    if (toArea !== "ai_hidden") return { path: await d.notes.moveBetweenAreas(project, from, fromArea, given, toArea) };
    /** ノートのチャットを外せるか（作業中・扱いを選んでいないなら 409） */
    const requireDetachable = () => {
      const chats = d.store.chats.noteChats(project.id, from);
      const family = chats.flatMap((chat) => [chat, ...d.store.chats.descendants(chat.id)]);
      requireFree(
        family.map((chat) => chat.id),
        (chatId) => d.occupiedBy(chatId),
        `「${from}」のノートのチャット（か、その子チャット）が作業中なので、${NOTE_AREA_LABELS.ai_hidden}へ動かせません。終わってから（または中断してから）動かしてください`,
      );
      if (chats.length > 0 && !noteChats) throw new Conflict(`「${from}」にはノートのチャットがあります。チャットの扱いを選んでから動かしてください`, NOTE_CHATS_CHOICE_REQUIRED);
    };
    requireDetachable();
    // 一緒にゴミ箱へ入れるチャットの、作業場所を移す予約を先に取りやめる（守りが断るなら、予約だけが消えないように、その前に断る）
    await d.notes.movableFiles(project, from, fromArea);
    d.notes.refuseTarget(project, given, toArea);
    if (noteChats === "trash") await d.noteChats.clearReservations(project.id, from);
    const to = await d.notes.moveBetweenAreas(project, from, fromArea, given, toArea);
    try {
      // ファイルを動かしている間に、作業が始まった・ノートのチャットができたかもしれない（ここから外し終えるまでは、待ちを挟まない）
      requireDetachable();
      if (noteChats) d.noteChats.unlink(project.id, from, noteChats);
    } catch (e) {
      // 外せなければファイルを元の置き場へ戻す（ノートのチャットが AI の読めない場所のノートを指したままにしない。欄の間の移動と同じ考え）
      await d.notes.moveBetweenAreas(project, to, toArea, from, fromArea).catch(() => {});
      throw e;
    }
    d.forgetImages(project.id, from);
    return { path: to };
  };
}
