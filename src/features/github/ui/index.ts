// GitHub の機能の画面の入口（ほかの機能はここだけを読む。開くのは行き先 githubItem・ciRun）
import { githubApi } from "./api/github";

export { IssueFromTextItem } from "./IssueFromTextItem";
/** プロジェクトの GitHub 連携状態を取得する（タスク詳細の GitHub 欄が Kickoff 内で開けるかの判定に使う） */
export const fetchGitHubConnection = githubApi.githubConnection;
