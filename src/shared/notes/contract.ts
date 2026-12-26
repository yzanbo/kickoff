// ノートの取り決め（ルートは src/features/notes/core/routes/notes.ts）。Finder からの取り込みと画像添付のほかは端末（スマホ）にも開く。パスはノートのフォルダからの相対
import { form, raw, route, type Contract } from "@shared/foundation/contract";
import type { Chat, NoteAttachment } from "@shared/chat/types";
import type { FileContent, SavedFile } from "@shared/foundation/fileTypes";
import type { TrashedResult } from "@shared/trash/types";
import type { NoteArea } from "./areas";
import type { NoteAiPlanBody, NoteChatBody, NoteCreateBody, NoteFromChatBody, NoteImportBody, NoteMissingDismissBody, NoteMoveBody, NoteWriteBody } from "./api";
import type { NoteDefaults, NoteDirUsers, NoteImportResult, NoteList, NotePlan, NoteRef, NoteSearchResult } from "./types";

const device = { access: "device" } as const;
/** 置き場のクエリ（省けば notes） */
type AreaQuery = { area?: NoteArea };
/** ノートを指すクエリ */
type PathQuery = { path: string };

export const notesContract = {
  /** 設定の画面で、親フォルダ・共通のノートのフォルダをまだ選んでいないときに出す既定の場所と、共通のノートのプロジェクト（使えなければ理由） */
  "GET /api/notes/defaults": route<never, NoteDefaults>(device),
  /** そのフォルダをノートのフォルダにしているプロジェクト（except は自分。ほかのプロジェクトと被っていると画面で知らせる） */
  "GET /api/notes/users": route<never, NoteDirUsers, { path: string; except?: number }>(device),
  /** すべてのプロジェクトのノートの中の文を探す（⌘K の「ノート内の文言」） */
  "GET /api/notes/search": route<never, NoteSearchResult, { q: string }>(device),
  /** フォルダとファイルの一覧（フォルダがまだなければ空）。hidden=1 なら「.」で始まるファイル・フォルダも出す（隠しフォルダは行だけで、中は出さない） */
  "GET /api/projects/:projectId/notes": route<never, NoteList, AreaQuery & { hidden?: "0" | "1" }>(device),
  /** 見つからない守るフォルダの知らせを × で閉じる（フォルダが一度戻って、また消えるまで出さない）。まだ知らせるものを返す */
  "POST /api/projects/:projectId/notes/missing-folder/dismiss": route<NoteMissingDismissBody, Pick<NoteList, "missing">>(device),
  /** ノートの中身（なければ 404） */
  "GET /api/projects/:projectId/note": route<never, FileContent, PathQuery & AreaQuery>(device),
  /** HTML のノートが相対パスで読むファイル（CSS・画像・フォント。画面は <base> をここに向ける） */
  "GET /api/projects/:projectId/note/file/*": raw(device),
  /** 同じく AI に見せないノートのもの（相対パスは <base> のパスで解くので、置き場をクエリでなくパスに入れる） */
  "GET /api/projects/:projectId/note/ai-hidden/file/*": raw(device),
  /**
   * 画面がそのまま表示するファイル（<img>・<video>・<iframe> の src。画像・PDF・動画・音声など）。大きさの上限なし・流して返し、Range に 206（外れたら 416）。
   * 隠しファイルも読める。CSP は sandbox（PDF だけ付けない。Chromium が sandbox の文書で PDF を描かないため）
   */
  "GET /api/projects/:projectId/note/raw/*": raw(device),
  /** 同じく AI に見せないノートのもの */
  "GET /api/projects/:projectId/note/ai-hidden/raw/*": raw(device),
  /** ノートを保存する（開いたときの指紋 base_hash といまの中身が違えば 409。null なら上書き） */
  "PUT /api/projects/:projectId/note": route<NoteWriteBody, SavedFile>(device),
  /**
   * Excel（.xlsx）のファイルを、画面が作ったバイトで保存する（multipart の file。zip の形でなければ 400）。書く前に元の写しを Kickoff のゴミ箱に控える（控えられなければ書かない）。
   * base_hash は開いたときの中身の指紋（SHA-1。違えば 409。省けば上書き）。隠しファイル・ほかの種類は 400
   */
  "PUT /api/projects/:projectId/note/binary": form<SavedFile, PathQuery & AreaQuery & { base_hash?: string }>(device),
  /** 画像をノートの隣に新規保存し、採番後の相対パスを返す */
  "POST /api/projects/:projectId/note/image": form<NoteRef, PathQuery & AreaQuery>({ status: 201 }),
  /** 新しいノート・フォルダ（同じ名前があれば 409。途中のフォルダも作る） */
  "POST /api/projects/:projectId/notes": route<NoteCreateBody, NoteRef>({ ...device, status: 201 }),
  /** 名前を変える・ほかのフォルダへ動かす（行き先に同じ名前があれば 409）。to_project_id でほかの欄へ（ノートのチャットごと。作業中なら 409）。to_area で同じプロジェクトの置き場の間へ */
  "POST /api/projects/:projectId/notes/move": route<NoteMoveBody, NoteRef>(device),
  /**
   * Finder から落としたファイル・フォルダ（絶対パス）を置き場のフォルダ dir へ入れる（移す。copy なら写す）。同じ名前があれば conflict の扱い（省けば何も入れずに conflicts を返す）。
   * 端末には開かない（device を付けない）: スマホから Mac の好きなファイルをノートのフォルダへ動かせると、note/raw/* で中身を持ち出せてしまうため
   */
  "POST /api/projects/:projectId/notes/import": route<NoteImportBody, NoteImportResult>(),
  /** Kickoff のゴミ箱へ入れる（3 日は元に戻せる。AI に見せないノートは AI に渡さない別の置き場へ） */
  "DELETE /api/projects/:projectId/note": route<never, TrashedResult, PathQuery & AreaQuery>(device),
  /** ノートの写しを添付として保存する（入力欄にノートを添付したとき。AI に見せないノートは 409） */
  "POST /api/projects/:projectId/note/snapshot": route<PathQuery & AreaQuery, NoteAttachment>({ ...device, status: 201 }),
  /** ノートのチャットを始める（ノートごとに 1 つ。ノートがなければ 404、もうあれば 409。続きはふつうのチャットと同じ） */
  "POST /api/projects/:projectId/note/chat": route<NoteChatBody, Chat>({ ...device, status: 201 }),
  /** AI のフォルダの整理案（動かさない） */
  "POST /api/projects/:projectId/notes/ai-plan": route<NoteAiPlanBody, NotePlan>(device),
  /** チャットの文からノートを作る（201）・足す（200） */
  "POST /api/projects/:projectId/notes/from-chat": route<NoteFromChatBody, NoteRef>({ ...device, status: 201, alsoStatus: 200 }),
} as const satisfies Contract;
