// GitHub の機能の画面の入口（ほかの機能はここだけを読む。開くのは行き先 githubItem・ciRun）
export { IssueFromTextItem } from "./IssueFromTextItem";
/** issue・PR の状態の印（タスクの「GitHub」欄の行も同じ印と色） */
export { GitHubStateIcon } from "./GitHubStateIcon";
/** PR・Issue と CI の実行のタブ（一覧なしで 1 件ずつ並べる欄が作る） */
export { ciRunTab, githubItemTab } from "./tabKinds";
// このウィンドウで GitHub に書いた回数（PR・Issue の状態を別に出す所が、聞き直すキーに入れる）
export { useGitHubWrites } from "./githubWrites";
