// スマホの片付けのボトムシートで選んだ片付け（ワークツリーを消す・そのワークツリーのチャットをアーカイブ・削除する）をコアが裏で進め、
// 済んだ・失敗をこの Mac の通知とスマホのプッシュで知らせる（Mac の片付けのダイアログは画面が進めるので、ここは通らない）
import { effectiveChatCleanup } from "@shared/chat/chatCleanup";
import { chatName, type Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Notice, NoticeTarget } from "@shared/foundation/ipc/notifications";
import type { WorktreePrNotice } from "@shared/git/types";
import type { Project } from "@shared/projects/types";
import type { PrCleanupBody } from "@shared/worktrees/contract";
import { prNoticeBlocked, prNoticeDoesNothing, rootChatIds } from "@shared/worktrees/prNotice";
import { WORKTREE_CLEANUP_STEP_LABELS, type WorktreeCleanupError } from "@shared/worktrees/cleanup";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { WorkplaceHeld, type ChatApi, type ChatStoreDeps } from "@/features/chat/core/index";
import type { WorktreesApi } from "@/features/worktrees/core/index";
import type { WorktreePrWatch } from "./prWatch";

/** 知らせに出す理由の長さの上限（プッシュは外のサーバーを通るので短く。1 行に） */
const REASON_MAX = 120;
/** 片付いたあとの注意の長さの上限（ブランチの戻し方の番号まで入るように、理由より長く） */
const WARNING_MAX = 300;

/** 片付けの結果（知らせの文を作る材料） */
export interface PrCleanupOutcome {
  notice: WorktreePrNotice;
  projectName: string;
  /** そのワークツリーのいちばん上のチャットの名前（なければ null = ブランチの名前を出す） */
  chatTitle: string | null;
  /** 片付けたあとも残っているチャット（押したときに開く。アーカイブ・削除した・なければ null = プロジェクトのチャットの一覧） */
  openChatId: number | null;
  /** できなかったこと（空なら済んだ） */
  failures: string[];
  /** 片付いたが、確かめてほしいこと（なければ null） */
  warning: string | null;
}

/**
 * 片付けの結果の知らせ（純粋な関数）。プッシュの文は PR の番号・チャットの名前・済んだか失敗と理由の 1 行だけ（会話の中身は載せない）。
 * この Mac の通知にはプロジェクトの名前を添える
 */
export function prCleanupNotice({ notice, projectName, chatTitle, openChatId, failures, warning }: PrCleanupOutcome): Notice {
  const name = chatTitle ?? notice.branch;
  const title = `PR #${notice.pr.number}「${name}」の片付け`;
  const oneLine = (text: string, max: number) => text.replace(/\s+/g, " ").slice(0, max);
  const note = warning === null ? "" : `。${oneLine(warning, WARNING_MAX)}`;
  const result = `${failures.length === 0 ? "片付けました" : `できませんでした: ${oneLine(failures.join(" / "), REASON_MAX)}`}${note}`;
  const target: NoticeTarget = openChatId !== null ? { kind: "chat", project_id: notice.project_id, chat_id: openChatId } : { kind: "project", project_id: notice.project_id };
  return { kind: "pr_cleanup", target, title: `${failures.length === 0 ? "✓" : "✕"} ${title}`, body: `${projectName} ・ ${result}`, push: { title, body: result } };
}

/** 後片付けでできなかった手順の文 */
const cleanupFailures = (errors: WorktreeCleanupError[]) => errors.map((e) => `${WORKTREE_CLEANUP_STEP_LABELS[e.step]}: ${e.message}`);

export interface PrCleanupDeps {
  store: Pick<ChatStoreDeps, "projects" | "chats">;
  prWatch: Pick<WorktreePrWatch, "list">;
  worktrees: Pick<WorktreesApi, "remove" | "cleanups">;
  chat: Pick<ChatApi, "runner" | "chatRemover">;
  /** 見ているかによらず知らせる（notifications の announce） */
  announce: (notice: Notice) => void;
}

export class PrNoticeCleanup {
  constructor(private readonly deps: PrCleanupDeps) {}

  /**
   * 確かめて片付けを始め、裏で進める（返す Promise は片付けと知らせが済んだとき。ルートは待たずに返す）。
   * 知らせがなければ 404、片付け中・触れない（作業中・作業場所の片付け中の）チャットがあれば 409（Mac の片付けのダイアログと同じ決め方）。何もしない選び方なら何もしない
   */
  start(project: Project, prNumber: number, body: PrCleanupBody): Promise<void> {
    const notice = this.deps.prWatch.list().find((n) => n.project_id === project.id && n.pr.number === prNumber);
    if (!notice) throw new NotFound("その PR の知らせはありません");
    if (notice.cleaning) throw new Conflict("このワークツリーは、いま片付けている途中です");
    const chats = this.chatsIn(notice);
    const reasons = chats.map((c) => this.deps.chat.runner.occupiedBy(c.id));
    if (reasons.includes("held")) throw new WorkplaceHeld();
    const running = reasons.filter((reason) => reason === "busy").length;
    const chatAction = effectiveChatCleanup(chats.length, body.chat_action);
    if (prNoticeBlocked(running, body.worktree_action, chatAction)) throw new Conflict(`作業中のチャットが ${running} 件あります。終わってから片付けてください`);
    if (prNoticeDoesNothing(body.worktree_action, chatAction)) return Promise.resolve();
    return this.run(project, notice, { ...body, chat_action: chatAction }, chats);
  }

  /** そのワークツリーのチャット（子チャットも。アーカイブしたものは除く = Mac の片付けのダイアログと同じ） */
  private chatsIn(notice: WorktreePrNotice): Chat[] {
    return this.deps.store.chats.inWorktree(notice.project_id, notice.worktree).filter((c) => c.archived_at === null);
  }

  private async run(project: Project, notice: WorktreePrNotice, body: PrCleanupBody, chats: Chat[]): Promise<void> {
    const { worktrees, chat, store } = this.deps;
    // 片付けるとチャットの作業場所が本体に戻り、ワークツリーの一覧から外れるので、先に覚えておく
    const roots = rootChatIds(chats);
    const ids = body.chat_action === "keep" ? [] : roots;
    const first = chats.find((c) => c.id === roots[0]) ?? null;
    const failures: string[] = [];
    let cleanupId: string | null = null;
    let warning: string | null = null;
    if (body.worktree_action !== "keep") {
      try {
        const result = await worktrees.remove(project, notice.worktree, {
          force: body.force,
          deleteBranch: body.worktree_action === "both",
          downVolumes: body.down_volumes,
          dropDbConnections: body.drop_db_connections,
          remote: null,
          closeTerminals: body.close_terminals,
          // マージされたなら本体を最新にする（Mac の片付けのダイアログと同じ）
          pullMain: notice.pr.state === "MERGED",
          byChatId: null,
          windowId: null,
          // 知らせを見せたあとで、ワークツリーが別のブランチに替わっていることがある
          seen: { branch: notice.branch },
        });
        ({ cleanupId, warning } = result);
      } catch (e) {
        // 消せなければチャットもそのまま（知らせは残るので、印から開き直して選び直せる）
        failures.push(errorMessage(e));
      }
    }
    if (failures.length === 0) {
      // 全部を試してから、失敗をまとめて知らせる（途中の失敗で残りを止めない）
      for (const id of ids) {
        const target = store.chats.get(id);
        if (!target) continue;
        try {
          chat.chatRemover.removeByUser(body.chat_action === "delete" ? "delete" : "archive", target);
        } catch (e) {
          failures.push(`「${chatName(target, "ui")}」: ${errorMessage(e)}`);
        }
      }
      if (cleanupId) failures.push(...cleanupFailures(await worktrees.cleanups.settled(cleanupId)));
    }
    const kept = first && store.chats.get(first.id);
    this.deps.announce(
      prCleanupNotice({
        notice,
        projectName: project.name,
        chatTitle: first && chatName(first, "ui"),
        openChatId: kept && kept.archived_at === null ? kept.id : null,
        failures,
        warning,
      }),
    );
  }
}
