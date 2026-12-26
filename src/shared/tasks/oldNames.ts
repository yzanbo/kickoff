// 前の Kickoff がタスクの置き場に付けていた名前（いまの名前は names.ts）。過去のチャットのリンクとメモリーに残っているので、
// 見つからないノートの探し直し（relocate.ts）と、頼み方の文に残った古い名前の知らせ（prompts.ts）だけが使う。種類の見分け・一覧・書く場所には使わない
import type { ReviewSide } from "./reviews";

export const OLD_TASK_ROOT = "タスク";
/** タスクの置き場だったフォルダ（「開発履歴」は、タスクの機能ができる前に手で番号を付けていた置き場） */
export const OLD_TASK_ROOTS: readonly string[] = [OLD_TASK_ROOT, "開発履歴"];
export const OLD_CANDIDATE_FOLDER = "タスク候補";

/** 設計のフォルダ（中の設計書は OLD_DESIGN_FILES の 1 つ目） */
export const OLD_DESIGN_DIR = "設計";
/** タスクのフォルダのすぐ下に置いていた設計書 */
export const OLD_DESIGN_FILES: readonly string[] = ["設計.md", "実装設計.md", "設計書.md", "設計と実装計画.md"];

/** レビューのフォルダ（中のファイルは「仕様レビュー 2 回目.md」のように、同じ言葉で始まる） */
export const OLD_REVIEW_DIRS: Record<ReviewSide, string> = { spec: "仕様レビュー", impl: "実装後レビュー" };
/** タスクのフォルダのすぐ下に置いていたレビューのファイルの頭（後ろに番号が付く。番号がなければ 1 回目） */
export const OLD_REVIEW_HEADS: Record<ReviewSide, readonly string[]> = { spec: ["仕様レビュー"], impl: ["実装後レビュー", "レビュー"] };

/** HTML の仕様書の名前の終わり（「名前 仕様書.html」。タスクの名前を変えてもこのファイルの名前は変わらなかったので、名前の部分は見ない） */
export const OLD_HTML_SPEC_END = " 仕様書.html";
