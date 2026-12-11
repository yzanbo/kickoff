// プロジェクトの信頼の操作（ルートと実行の門が同じものを使う）: 見つける・決める・答える・忘れる
import { isUserProject } from "@shared/projects/kinds";
import { noFound } from "@shared/projectTrust/found";
import type { ChatMcps, ChatTrust, McpRef, TrustBody } from "@shared/projectTrust/contract";
import type { FoundConfig, McpAnswer, ProjectTrust } from "@shared/projectTrust/types";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { Invalid } from "@/foundation/core/errors";
import { workdirOf } from "@/features/chat/core/index";
import type { TrustStore } from "./db/trust";
import { scanWorkplace } from "./scan";

/** 共通（Kickoff が用意する作業フォルダで動く）に信頼を決めようとしたとき */
const NOT_USER_PROJECT = "共通は人から受け取るリポジトリではないので、信頼を決めるものがありません";

export type TrustService = ReturnType<typeof trustService>;

/**
 * changed: 信頼・覚えた MCP が変わった・チャットの信頼を読み直したとき（chatId を渡せばそのチャットだけ）。chat が信頼で止めていた送信待ちを見直す
 * （始められるようになったら送り、答えを待たない理由に変わったら回答待ちを外す）
 */
export function trustService(d: {
  store: TrustStore;
  projectOf: (id: number) => Project | undefined;
  /** チャットのいまか最後の作業の MCP の様子（chatMcps.ts） */
  mcpsOf: (chatId: number) => ChatMcps;
  changed: (projectId: number, chatId?: number) => void;
}) {
  /** 作業場所で見つけたもの（共通は Kickoff が用意する作業フォルダなので見ない = いつも空） */
  const foundIn = (project: Project, dir: string): FoundConfig => (isUserProject(project) ? scanWorkplace(dir) : noFound());
  const requireUser = (project: Project) => {
    if (!isUserProject(project)) throw new Invalid(NOT_USER_PROJECT);
  };
  return {
    get: (projectId: number): ProjectTrust => d.store.get(projectId),
    foundIn,
    /** チャットの信頼の確かめと MCP のピルに要るもの（プロジェクトがなければ空。ゴミ箱のプロジェクトのチャットは引けないので、来るのはあるものだけ） */
    chatTrust(chat: Chat): ChatTrust {
      const project = d.projectOf(chat.project_id);
      const trust: ChatTrust = { trust: d.store.get(chat.project_id), found: project ? foundIn(project, workdirOf(chat, project)) : noFound(), ...d.mcpsOf(chat.id) };
      // 開いた・戻ったときに作業場所を読み直すので、ほかで作業場所が変わって（MCP を外した・切り替えた）始められるようになった送信待ちも、ここで送る
      d.changed(chat.project_id, chat.id);
      return trust;
    },
    decide(project: Project, body: TrustBody): ProjectTrust {
      requireUser(project);
      const trust = d.store.decide(project.id, body.trust, body.mcps);
      d.changed(project.id);
      return trust;
    },
    answer(project: Project, answers: readonly (McpRef & { answer: McpAnswer })[]): ProjectTrust {
      requireUser(project);
      const trust = d.store.answer(project.id, answers);
      d.changed(project.id);
      return trust;
    },
    forget(project: Project, refs: readonly McpRef[]): ProjectTrust {
      const trust = d.store.forget(project.id, refs);
      d.changed(project.id);
      return trust;
    },
  };
}
