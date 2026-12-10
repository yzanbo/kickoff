// AI に見せないノート（Kickoff のデータのフォルダの _ai-hidden の、プロジェクトごとのノート）の画面の API: 使えるか・説明（欄の「？」と、初めて使うとき）
import { NOTE_AREA_LABELS } from "@shared/notes/areas";
import { alert } from "@/foundation/ui/kit/ask";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { useNoteDefaults } from "./commonNotes";
import { storage } from "./storage";

/** 欄の見出し・説明の題名 */
export const AI_HIDDEN_NOTES_LABEL = NOTE_AREA_LABELS.ai_hidden;

/** 行を開いて空だったときの案内（持ち主の見出しの中の行。＋ と ？ は行に乗せると出る） */
export const AI_HIDDEN_NOTES_EMPTY_HINT = "まだありません。この行の ＋ から作るか、ノートをこの行へドラッグして移せます（Kickoff のチャットの AI からは読めません。行の ？ に説明があります）。";

/**
 * 説明の文（欄の「？」と、初めて使うときに出す）。守りの中身（場所を渡さない・読もうとしたら断る・Claude は OS でも止める）と、
 * 暗号にしていないので Kickoff の外からは読めること・わざと守りを避ければ Kickoff の AI でも読めることを、言い過ぎないよう両方書く
 */
const HELP = [
  "Kickoff のチャットの AI が読めない場所です。AI に読める場所として渡さず、AI が読もうとしても断ります（Claude では OS の守りでも止めます。ほかの AI ではその分 1 段階弱くなります）。ノートのチャット・チャットへの添付や引用も使えません。",
  "ファイルは暗号にしていないので、Finder やバックアップ、Kickoff の外で動かす AI からは読めます。置き場所は Kickoff のデータのフォルダの中です（iCloud Drive では同期しません）。また、Kickoff の AI でも、開発サーバーなどのスクリプトをわざと書き換えて流せば読めます（ふだんの作業で読むことはありません）。",
  "同じプロジェクトのふつうのノートとの間は、ドラッグか右クリックの「〜へ移す」で動かせます（AI に見せたくなったら、ふつうのノートへ移してください）。",
].join("\n\n");

/** AI に見せないノートの様子（loading: まだ分からない = 行を出さない。unavailable: 薄い行に ⚠ を出し、押すと理由の文） */
export type AiHiddenNotes = { state: "loading" } | { state: "ready" } | { state: "unavailable"; message: string };

/** AI に見せないノートを使えるか（ノートの既定の場所と同じ知らせで読み直す） */
export function useAiHiddenNotes(): AiHiddenNotes {
  const defaults = useNoteDefaults();
  if (!defaults) return { state: "loading" };
  return defaults.ai_hidden_unavailable ? { state: "unavailable", message: defaults.ai_hidden_unavailable.message } : { state: "ready" };
}

/** 使えないとき（フォルダが重なった）の行を押したときの理由の文（どのフォルダと重なったか・直し方） */
export const showAiHiddenUnavailable = (message: string): Promise<void> => alert(`${AI_HIDDEN_NOTES_LABEL}を使えません`, message);

/** 行の「？」の説明 */
export const showAiHiddenHelp = (): Promise<void> => alert(AI_HIDDEN_NOTES_LABEL, HELP);

/** 初めて使うとき（初めて欄を開いた・作るとき）だけ説明を出す（出したかは storage に覚える。どのプロジェクトでも 1 回） */
export async function showAiHiddenIntro(): Promise<void> {
  if (readSetting(storage.settings.aiHiddenIntroShown)) return;
  writeSetting(storage.settings.aiHiddenIntroShown, true);
  await alert(`${AI_HIDDEN_NOTES_LABEL}について`, HELP);
}
