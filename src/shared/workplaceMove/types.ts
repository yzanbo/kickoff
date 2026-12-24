// 作業場所の移動の取り決めに出る形
import type { WorkplaceCarry } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";

/** 作業場所で動いている内蔵ターミナル（名前とコマンド。移す前の確かめと、ワークツリーを消す前の確かめに出る） */
export interface RunningTerminal {
  title: string;
  /** 決まったコマンドのタブのコマンド（ふつうのシェルなら null） */
  command: string | null;
}

/**
 * チャットを別のプロジェクトへ移す（POST /api/chats/:chatId/move）。group_id は、一緒に入れる移す先のプロジェクトのグループ（省く・null ならグループなし）。
 * archived: false なら、アーカイブ済みのものを一緒に戻す（省くと、アーカイブ済みのまま）
 */
export interface ProjectMoveBody {
  project_id: number;
  group_id?: number | null;
  archived?: false;
}

/** チャットの作業場所を移す（POST /api/chats/:chatId/workplace）。worktree_path: 移す先のワークツリー（本体なら null） */
export interface WorkplaceMoveBody {
  worktree_path: string | null;
  /** 新しいワークツリーへ移すときのブランチの名前（あれば worktree_path は見ない） */
  new_worktree_branch?: string;
  /** そのブランチの元（省けば、このチャットのいまの作業場所のいまのブランチ） */
  new_worktree_base?: WorktreeBase | null;
  /** コミットしていない変更も持っていく（新しいワークツリーのときだけ） */
  carry?: boolean;
}

/** 移したあとのチャットと、持っていった変更の様子（そのまま入った・持っていかなかったなら null） */
export interface WorkplaceMoved {
  chat: Chat;
  carry: WorkplaceCarry | null;
}

/** 移す前の確かめの中身（GET /api/chats/:chatId/workplace） */
export interface WorkplaceMoveCheck {
  /** 元の作業場所のコミットしていない変更（リポジトリの一番上からのパス。フォルダがなければ空） */
  changes: string[];
  /** 変更のあるサブモジュールと、中にある別のリポジトリ（中の変更は持っていけず、元の作業場所に残る） */
  submodules: string[];
  /** 元の作業場所で動いている内蔵ターミナル（止めずに残す） */
  terminals: RunningTerminal[];
  /** 片付けを予約したワークツリー（移す先にできない） */
  reserved: string[];
  /** 移せない理由（共通のチャット・実行環境を整えるチャット・Git でないプロジェクト。移せれば null） */
  blocked: string | null;
  /** 元の作業場所のフォルダがない（変更の確かめは飛ばす） */
  missing: boolean;
}
