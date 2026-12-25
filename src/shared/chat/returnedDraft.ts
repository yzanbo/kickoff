// 取りやめた予約の、画面へ戻す文と選んだ内容。コアが置いておき、受け取った 1 つのウィンドウだけが、新しいチャットの画面かそのチャットの入力欄へ戻す
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import type { ChatOptions, ProviderId } from "@shared/settings/types";
import type { Attachment, ChatRestrictionsBody, GitHubLink } from "./types";

/** 新しいチャットの画面へ戻す内容（文と添付のほか） */
export interface ReturnedNewChat {
  /** 取りやめたチャット（空なのでゴミ箱へ入る。このタブのあったウィンドウが、タブを新しいチャットの画面に替える） */
  from_chat_id: number;
  /** 人が付けた名前（送る前か、用意を待つ間に。付けていなければ null） */
  title: string | null;
  group_id: number | null;
  pinned: boolean;
  github: GitHubLink | null;
  task: { number: number; name: string } | null;
  /** 新しく作るワークツリー（予約した先を、いまあるワークツリーに直していたら null） */
  new_worktree: NewWorktree | null;
  worktree_path: string | null;
  provider: ProviderId;
  options: ChatOptions;
  restrictions: ChatRestrictionsBody;
  /** 戻すのは、待つ間に入力欄へ書きかけた文だけ（タスクから始めたものなど。送った文と選んだ内容は、始めた機能が戻す）。書きかけがなければ、画面は開かない */
  written_only: boolean;
  /** 片付けずに残ったワークツリーと変更の場所（チャットが消えて会話では読めないので、画面のお知らせに出す） */
  leftovers: string[];
}

export interface ReturnedDraftBody {
  text: string;
  attachments: Attachment[];
  /** null なら、チャットの入力欄へ戻す */
  new_chat: ReturnedNewChat | null;
}

export interface ReturnedDraft {
  id: number;
  project_id: number;
  /** 入力欄へ戻すチャット（null = 新しいチャットの画面へ戻す） */
  chat_id: number | null;
  body: ReturnedDraftBody;
}
