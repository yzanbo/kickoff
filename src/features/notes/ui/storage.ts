// notes の画面の保存（キーは kickoff:notes:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { arrayOf, choice, defineSettings, family, flag, json, list, number, text } from "@/foundation/ui/storage";
import { parseAttachments } from "@shared/chat/storedAttachments";
import { parseNoteDraft } from "./noteDraft";

export const storage = defineSettings("notes", {
  /** プロジェクトごとの、ノートのタブで開いているノート（置き場を含めた noteKeyPath。空なら選んでいない） */
  selected: family(text(), { ids: true }),
  /** プロジェクトごとの、ノートのタブの木で開いているフォルダ（置き場を含めた noteKeyPath） */
  openFolders: family(list(), { ids: true }),
  /** AI に見せないノートの説明を、初めて使うときに出したか（aiHiddenNotes.ts） */
  aiHiddenIntroShown: flag(false),
  /** ノートの表示（preview = Markdown 表示（Obsidian のライブプレビューと同じ。カーソルの行だけ記号を見せる）/ edit = そのまま表示（記号もそのまま）。どちらも書ける） */
  view: choice(["edit", "preview"], "preview"),
  /** CSV・TSV の表示（preview = 表（1 行目を見出しにする。書けない）/ edit = 元の文字（区切りのまま書ける）。どのファイルでも同じ。ノートの view と別に覚える） */
  csvView: choice(["edit", "preview"], "preview"),
  /** draw.io の図の表示（preview = 図（ふだんは見るだけ。「図を編集」で draw.io の編集画面にして直せる）/ edit = 元の文字（XML のまま書ける）。どのファイルでも同じ。ほかの view と別に覚える） */
  drawioView: choice(["edit", "preview"], "preview"),
  /** まだ保存していないノート（キーは「プロジェクト:ノートのパス（置き場を含めた noteKeyPath）」。値は書いたものと、書き始めたときのノートの指紋。保存する・捨てると消す。アプリを閉じても残す） */
  draft: family(json(parseNoteDraft, null, (v) => v === null), { ids: true }),
  /** まだチャットのないノートの、ノートのチャットの最初の指示の書きかけ（キーは「プロジェクト:ノートのパス」。作った・ノートをゴミ箱に入れた・プロジェクトを消した・AI に見せないノートへ入れたら消し、画面で動かしたら付いていく。chat/noteChatStartDraft.ts） */
  chatStartDraft: family(text(), { ids: true }),
  /** 同じく、最初の指示に添付して送る前のもの（アップロード済み。形の合わないものは捨てる） */
  chatStartAttachments: family(arrayOf(parseAttachments), { ids: true }),
  /** プロジェクトごとの、「AI でフォルダを整理」の頼みの書きかけ（案を作っても残し、動かした・やめた（閉じた）・プロジェクトを消したら消す。tree/NotePlanDialog.tsx） */
  planInstruction: family(text(), { ids: true }),
  /** ノート・フォルダをゴミ箱に入れる前に確かめるか（確かめのダイアログの「次からは確かめずにゴミ箱に入れる」で切り、設定の「ノート」で戻す。全プロジェクト・共通のノート・AI に見せないノートで 1 つ。tree/useNoteActions.ts） */
  confirmTrash: flag(true),
  /** ノートのタブの左の一覧（ノートのフォルダの木）を隠しているか（どのプロジェクトでも同じ） */
  listHidden: flag(false),
  /** ノートの一覧に隠しファイル（「.」で始まる名前）も出すか（全プロジェクト・共通のノート・AI に見せないノートで 1 つ。欄の「…」と ⌘⇧. で切り替える。tree/hiddenFiles.ts） */
  showHiddenFiles: flag(false),
  /** ノートのチャットの欄（本文の右）を開いているか（どのノートでも同じ。チャットそのものは DB の chats.note_path） */
  chatOpen: flag(false),
  /** ノートのチャットの欄を閉じている間、ノートの下の入力欄（NoteQuickChat）も隠すか（どのノートでも同じ。見出しの吹き出しの ▾・入力欄の「隠す」で切り替える） */
  quickChatHidden: flag(false),
  /** ノートのチャットの欄の幅（本文の右に並べたとき。境目のつまみで変える） */
  chatWidth: number(380),
  /** ノートのチャットの欄の置き場所（right = 本文の右 / bottom = 本文の下。欄の見出しで切り替える。right でも狭ければ下に並べる） */
  chatPlace: choice(["right", "bottom"], "right"),
  /** ノートのチャットの欄の高さ（本文の下に置いたとき。本文と欄を合わせた高さに対する %。境目のつまみで変える） */
  chatHeight: number(45),
  /** チャットからノートを開く場所（side = チャットの画面の右の欄のタブ / window = 別ウィンドウ。設定の「表示」） */
  openIn: choice(["side", "window"], "side"),
});
