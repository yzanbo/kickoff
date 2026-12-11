// プロジェクトの信頼の操作（ルートと実行の門が同じものを使う）: 見つける・決める・答える・忘れる
import { isUserProject } from "@shared/projects/kinds";
import { noFound } from "@shared/projectTrust/found";
import type { ChatTrust, McpRef, TrustBody } from "@shared/projectTrust/contract";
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

export function trustService(d: { store: TrustStore; projectOf: (id: number) => Project | undefined }) {
  /** 作業場所で見つけたもの（共通は Kickoff が用意する作業フォルダなので見ない = いつも空） */
  const foundIn = (project: Project, dir: string): FoundConfig => (isUserProject(project) ? scanWorkplace(dir) : noFound());
  const requireUser = (project: Project) => {
    if (!isUserProject(project)) throw new Invalid(NOT_USER_PROJECT);
  };
  return {
    get: (projectId: number): ProjectTrust => d.store.get(projectId),
    foundIn,
    /** チャットの帯に要るもの（プロジェクトがなければ空。ゴミ箱のプロジェクトのチャットは引けないので、来るのはあるものだけ） */
    chatTrust(chat: Chat): ChatTrust {
      const project = d.projectOf(chat.project_id);
      return { trust: d.store.get(chat.project_id), found: project ? foundIn(project, workdirOf(chat, project)) : noFound() };
    },
    decide(project: Project, body: TrustBody): ProjectTrust {
      requireUser(project);
      return d.store.decide(project.id, body.trust, body.mcps);
    },
    answer(project: Project, answers: readonly (McpRef & { answer: McpAnswer })[]): ProjectTrust {
      requireUser(project);
      return d.store.answer(project.id, answers);
    },
    forget(project: Project, refs: readonly McpRef[]): ProjectTrust {
      return d.store.forget(project.id, refs);
    },
  };
}
