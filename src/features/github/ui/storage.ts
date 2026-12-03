// github の画面の保存（キーは kickoff:github:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { choice, defineSettings, family, flag, json, number, text } from "@/foundation/ui/storage";
import { GITHUB_MERGE_METHODS } from "@shared/github/types";
import { DEFAULT_GITHUB_FILTERS, parseGitHubFilters } from "./githubFilters";
import { EMPTY_REVIEW_DRAFT, isEmptyReviewDraft, parseReviewDraft } from "./githubReviewDraft";
import { ALL_GITHUB_KINDS } from "./allGitHubKinds";

export const storage = defineSettings("github", {
  /** GitHub の画面で開いている issue・PR（プロジェクトごと。「issue:12」「pr:5」の形。ツールパネルとチャットの右の欄で同じ値） */
  selected: family(text(), { ids: true }),
  /** GitHub の画面の一覧の絞り込み（プロジェクトごと。issue と PR で別々に、いま見ている種類も） */
  filters: family(json(parseGitHubFilters, DEFAULT_GITHUB_FILTERS), { ids: true }),
  /** PR のマージで前回選んだ方式（プロジェクトごと。確認の初めの選択） */
  mergeMethod: family(choice(GITHUB_MERGE_METHODS, "merge"), { ids: true }),
  /** PR のレビューの書きかけ（キーは「プロジェクト:PR の番号」。ためた行のコメントと本文。送ったら消す。アプリを閉じても残す） */
  reviewDraft: family(json(parseReviewDraft, EMPTY_REVIEW_DRAFT, isEmptyReviewDraft), { ids: true }),
  /**
   * コメント・スレッドへの返信・行のコメントの書きかけ（キーは「プロジェクト:…」= 12:issue:5:comment・12:pr:5:thread:<スレッド>・12:pr:5:line:<行>。
   * 送った・ためた・やめた・スレッドがなくなった・プロジェクトを消したら消す）
   */
  commentDraft: family(text(), { ids: true }),
  /** プロジェクトごとの、新しい issue の題名と本文の書きかけ（作った・やめた・プロジェクトを消したら消す。NewIssueDialog.tsx） */
  newIssueTitle: family(text(), { ids: true }),
  newIssueBody: family(text(), { ids: true }),
  /** GitHub の画面の左の一覧の幅（どのプロジェクトでも同じ） */
  listWidth: number(380),
  /** GitHub の画面の左の一覧を隠しているか（どのプロジェクトでも同じ。一覧と中身を切り替える狭い所では効かない） */
  listHidden: flag(false),
  /** GitHub の画面の PR の「変更」の左のファイルの木を閉じているか（初めは出す）と、その幅（どのプロジェクトでも同じ） */
  filesTreeHidden: flag(),
  filesWidth: number(240),
  /** CI の画面で開いている実行（プロジェクトごと。「43377548818」、ジョブも指すなら「43377548818:12345」） */
  ciSelected: family(text(), { ids: true }),
  /** CI の画面の左の一覧の幅（どのプロジェクトでも同じ） */
  ciListWidth: number(380),
  /** CI の画面の左の一覧を隠しているか（どのプロジェクトでも同じ。一覧と中身を切り替える狭い所では効かない） */
  ciListHidden: flag(false),
  /** 全 GitHub の画面で見ている種類（issue・PR・CI） */
  allKind: choice(ALL_GITHUB_KINDS, "issue"),
  /** 全 GitHub の画面で開いているもの（キーは種類。値は allGitHubModel の「プロジェクト:番号」「プロジェクト:実行[:ジョブ]」。プロジェクトの GitHub・CI の画面とは別に覚える） */
  allSelected: family(text(), { ids: true }),
  /** 全 GitHub の画面の左の欄の並びの幅と、隠しているか（ツールパネルの GitHub より広く使うので別に覚える） */
  allListWidth: number(420),
  allListHidden: flag(false),
});
