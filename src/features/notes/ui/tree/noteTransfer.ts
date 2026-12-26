// ノート・フォルダを別の欄（共通のノート・ほかのプロジェクト・同じプロジェクトの AI に見せないノート）へ動かす（ドラッグと右クリックの「〜へ移す」で共通。
// ふつうのノートどうしはノートのチャットもコアが一緒に移す。置き場をまたぐときは確かめてから: 入れるときはノートのチャットがあれば扱いを、出すときは AI が読めるようになることを）
import { errorMessage } from "@shared/foundation/errors";
import { pathTitle } from "@/foundation/ui/pathNames";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { areaField, NOTE_CHATS_CHOICE_REQUIRED, type HideNoteChats } from "@shared/notes/areas";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { ApiError } from "@/foundation/ui/api/http";
import { notesApi } from "@/features/notes/ui/api";
import { invalidateNoteList } from "@/features/notes/ui/store";
import { confirmLeaveNotesUnder } from "@/features/notes/ui/noteLeave";
import { whileNoteMoves } from "@/features/notes/ui/noteMoving";
import { AI_HIDDEN_NOTES_LABEL, showAiHiddenIntro } from "@/features/notes/ui/aiHiddenNotes";
import { canTransferNotes, crossMoves, sameSection, type NoteDragData, type NoteSectionRef } from "./noteMoveModel";
import { followMovedNote } from "./useNoteActions";

/** AI に見せないノートから出す前の確かめ（間違えたドラッグで AI に見えてしまわないように） */
const confirmShow = (paths: readonly string[]) =>
  confirm({
    title: "AI が読めるようになります",
    message: `${paths.map((p) => `「${pathTitle(p, "ai_hidden")}」`).join("")}をふつうのノートへ移すと、Kickoff のチャットの AI が読めるようになります（チャットに添付・引用もできるようになります）。`,
    confirmLabel: "ふつうのノートへ移す",
  }).then(Boolean);

/** 入れるノートにノートのチャットがあったときに扱いを聞く（初めは一緒にゴミ箱へ。やめたら null） */
async function askNoteChats(path: string): Promise<HideNoteChats | null> {
  const picked = await confirm({
    title: `「${pathTitle(path)}」にはノートのチャットがあります`,
    message: `${AI_HIDDEN_NOTES_LABEL}にはノートのチャットを置けないので、チャットをノートから外します。ゴミ箱へ入れたチャットは ${TRASH_KEEP_DAYS} 日のうちなら戻せます（戻すとふつうのチャット）。ふつうのチャットとして残すと、会話に入ったノートの中身はそのまま残り、そのチャットの AI から読めます。`,
    select: {
      label: "ノートのチャット",
      options: [
        { value: "trash", label: "チャットも一緒にゴミ箱へ" },
        { value: "keep", label: "ふつうのチャットとして残す" },
      ],
      initial: "trash",
    },
    confirmLabel: `${AI_HIDDEN_NOTES_LABEL}へ移す`,
  });
  return picked ? (picked.selected === "keep" ? "keep" : "trash") : null;
}

/** 扱いを聞いてやめた（動かしていないので、動かしている途中の印をすぐ外すよう whileNoteMoves の中から投げる） */
class MoveCancelled extends Error {}

/** 動かす API（置き場をまたいでノートのチャットの扱いを聞かれたら、聞いて送り直す。やめたら MoveCancelled） */
async function moveOne(source: NoteSectionRef, target: NoteSectionRef, from: string, to: string, chats: { how: HideNoteChats | null }): Promise<void> {
  const send = (noteChats: HideNoteChats | null) =>
    notesApi("POST /api/projects/:projectId/notes/move", {
      params: { projectId: source.projectId },
      body: { from, to, to_project_id: target.projectId, ...areaField(source.area), ...(target.area !== source.area ? { to_area: target.area } : {}), ...(noteChats ? { note_chats: noteChats } : {}) },
    });
  try {
    await send(chats.how);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === NOTE_CHATS_CHOICE_REQUIRED)) throw e;
    // 1 回の操作で聞くのは 1 回だけ（まとめて動かすときも、選んだ扱いを続けて使う）
    chats.how = await askNoteChats(from);
    if (!chats.how) throw new MoveCancelled();
    await send(chats.how);
  }
}

/**
 * 欄 source の paths を、欄 target のフォルダ folder（"" は根）へ 1 つずつ順に動かす。動かす前に、開いているノートの書きかけを
 * 保存するか聞き（やめたらそこで止める）、動かしたら開いているタブ・別ウィンドウ・選んでいるノート・開いているフォルダを行き先へ付け替える。
 * 断られたら（作業中のノートのチャット・同じ名前など。409 の文はそのまま見せられる）そこで止めて理由を出す（残りは動かさない。続けると同じ理由で断られやすいため）
 */
export async function transferNotes(source: NoteSectionRef, paths: readonly string[], target: NoteSectionRef, folder: string): Promise<void> {
  if (!canTransferNotes(source, target)) return;
  const moves = crossMoves(paths, folder);
  if (source.area === "ai_hidden" && target.area === "notes" && !(await confirmShow(moves.map((m) => m.from)))) return;
  if (target.area === "ai_hidden") await showAiHiddenIntro();
  const chats = { how: null as HideNoteChats | null };
  try {
    for (const { from, to } of moves) {
      if (!(await confirmLeaveNotesUnder(source.projectId, source.area, from))) return;
      // 付け替えより前に届く元の欄の知らせで、開いているノートが元の場所を読み直さないよう、動かしている途中にする
      const failure = await whileNoteMoves(source.projectId, source.area, from, async () => {
        await moveOne(source, target, from, to, chats);
        followMovedNote({ projectId: source.projectId, area: source.area, from, to, toProjectId: target.projectId, toArea: target.area });
      }).then(
        () => null,
        (e: unknown) => (e instanceof MoveCancelled ? "" : errorMessage(e)),
      );
      // やめた（""）ら知らせずに止める
      if (failure !== null) {
        if (failure) await alert("動かせませんでした", failure);
        return;
      }
    }
  } finally {
    // 知らせを待たずに両方の欄を取り直す
    invalidateNoteList(source.projectId, source.area);
    invalidateNoteList(target.projectId, target.area);
  }
}

/** 欄 section のフォルダ folder へノートを落とした（ノートのタブの欄と入力欄の上の一覧で共通）: 同じ欄なら moveAllInto で動かし、ほかの欄からなら欄の間で動かす */
export function dropNotes(section: NoteSectionRef, moveAllInto: (paths: readonly string[], folder: string) => Promise<void>, drag: NoteDragData, folder: string): void {
  if (sameSection(drag, section)) void moveAllInto(drag.paths, folder);
  else void transferNotes(drag, drag.paths, section, folder);
}
