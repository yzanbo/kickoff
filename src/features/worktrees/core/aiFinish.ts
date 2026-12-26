// AI の finish_worktree: 本体のチャットからは指したワークツリーをその場で消し、ワークツリー自身のチャットからは作業の終わりに消す予約をする（ほかのワークツリーのチャットからは断る）
import { errorMessage } from "@shared/foundation/errors";
import { WorkplaceHeld, type ChatRunPort, type ChatStoreDeps, type MoveBases } from "@/features/chat/core/index";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { localRef } from "@shared/foundation/worktreeBase";
import type { Project } from "@shared/projects/types";
import type { RemoteDeleteRequest } from "@shared/worktrees/remoteBranch";
import { isGitWorkTree } from "@/foundation/core/workplace/reads";
import { findNamedWorktree, listWorktrees } from "@/foundation/core/workplace/worktrees";
import { CleanupBusy } from "./cleanup";
import { worktreeNames } from "./inspect";
import type { WorktreeRemover } from "./remove";
import type { FinishOptions } from "./removeTypes";
import type { RemoteBranches } from "./remoteBranches";
import { assertSpelling } from "./removeChecks";
import { plannedText, remoteAnswerText, type RemoteAnswer } from "./report";

/**
 * AI の後始末の消し方（消し方は 1 つ。コミットしていない変更があってもフォルダごとゴミ箱へ移し、取り込んでいないコミットは控えに入れてブランチも消す。
 * Docker のデータも。GitHub 側のブランチは、利用者が頼んだときだけ（remote）。確認を出さないので、開いている内蔵ターミナルは画面の確認でチェックを入れたままのときと同じく止める）。
 * 頼んだウィンドウはないので、後片付けの知らせはメインのウィンドウに出す（windowId: null）
 */
const AI_FINISH: Omit<FinishOptions, "byChatId" | "remote"> = { force: true, deleteBranch: true, downVolumes: true, dropDbConnections: false, closeTerminals: true, pullMain: false, windowId: null };

export interface AiWorktreeFinishDeps {
  store: Pick<ChatStoreDeps, "projects" | "chats" | "events">;
  runner: ChatRunPort;
  remover: WorktreeRemover;
  moveBases: Pick<MoveBases, "assertFree">;
  remoteBranches: Pick<RemoteBranches, "targetOf" | "check">;
}

export class AiWorktreeFinish {
  constructor(private readonly deps: AiWorktreeFinishDeps) {}

  /**
   * AI の finish_worktree（利用者が頼んだときだけ。カードなし）。頼んだチャットが本体のチャットなら、指したワークツリー（同じプロジェクトのどれでも）をその場で消す
   * （作業中のチャットがあれば断る）。ワークツリー自身のチャットなら、確かめだけをして予約し、このチャットの作業が終わってから消す。ほかのワークツリーのチャットからは消せない。
   * deleteRemote は、利用者が GitHub 側も消してと頼んだとき（確かめて消せるときだけ消す）。AI に返す文を返す（できなければ理由の文で throw）
   */
  async finishFromChat(chatId: number, worktree: string | undefined, deleteRemote = false): Promise<string> {
    const { store, remover } = this.deps;
    const chat = store.chats.get(chatId);
    if (!chat) throw new Error("このチャットが見つかりません（消された可能性があります）");
    const project = store.projects.get(chat.project_id);
    if (!project) throw new Error("このチャットのプロジェクトが見つかりません");
    if (!(await isGitWorkTree(project.repo_path).catch(() => false))) throw new Error("このプロジェクトは Git で管理していないので、ワークツリーはありません");
    const list = await listWorktrees(project.repo_path);
    const named = findNamedWorktree(list, worktree);
    if (worktree?.trim() && !named) throw new Error(`ワークツリー「${worktree}」が見つかりません。いまあるワークツリー: ${worktreeNames(list)}`);
    if (chat.worktree_path !== null) {
      const own = list.find((w) => w.path === chat.worktree_path);
      if (!own) throw new Error("このチャットのワークツリーが見つかりません（もう消えたかもしれません）");
      if (named && named.path !== own.path) throw new Error("ほかのワークツリーのチャットからは消せません。消せるのは、このチャットのワークツリーだけです（本体のチャットからなら、どのワークツリーでも消せます）");
      // 片付けは予約した移動より先に行うので、移す先の元にこのブランチを選んでいると、作るときにはもうない（予約を置き換える前に断る）
      const move = this.deps.runner.live(chatId).workplace_move;
      if (own.branch !== null && move?.base_ref === localRef(own.branch))
        throw new Error(`このワークツリーのブランチ「${own.branch}」は、予約した移動（${move.label}へ）の元なので、片付けると移せなくなります。片付けるなら、先に移動の予約を取り消すか、ほかの元で予約し直してください`);
      // ほかのチャットが元に予約していれば、片付ける時になって断られるので、予約も受けない
      if (own.branch !== null) await this.deps.moveBases.assertFree(project.repo_path, [localRef(own.branch)]);
      if (own.branch !== null) await assertSpelling(project.repo_path, own.branch);
      const facts = await remover.inspect(project, own, list);
      // 作業の終わりの予約（chat の入れ物。止めた・失敗した作業でも行い、行う前に送信待ちを止める = ワークツリーで動くつもりの指示が本体で勝手に動かないように）
      this.deps.runner.reserveAtTurnEnd(chatId, { kind: "finish_worktree", order: 10, label: "ワークツリーの片付け", when: "any", pauseQueue: true, folder: own.path, run: ({ current }) => this.runReserved(chatId, project.id, own.path, deleteRemote, current) });
      const others = remover.users.busyAmong(remover.users.chatsIn(own, list).filter((c) => c.id !== chatId));
      return [
        `予約しました。このチャットの作業が終わったら${others ? "（同じワークツリーで作業中のほかのチャットも終わるのを待ってから）" : ""}、Kickoff がこのワークツリーを片付けます。`,
        plannedText(facts),
        ...(move?.new_branch && move.base_ref === null ? [`予約した移動の新しいワークツリー（${move.new_branch}）は、元のブランチを選んでいないので、片付けのあと、本体のブランチから作ります。`] : []),
        remoteAnswerText(deleteRemote ? { kind: "later" } : { kind: "not_asked" }),
        "片付けたあと、このチャットは本体で動きます。送信待ちが残っていれば止めておきます（ワークツリーで動くつもりの指示が本体で勝手に動かないように）。結果はこのチャットのお知らせに出ます。",
      ].join("\n");
    }
    if (!named) throw new Error(`消すワークツリー（worktree: ブランチの名前かフォルダ）を指してください。いまあるワークツリー: ${worktreeNames(list)}`);
    if (named.main) throw new Error("本体のフォルダは消せません");
    // 下の Conflict は作業中のチャットの断りなので、重ねて消す頼みは先に見分ける
    if (remover.removing(named.path)) throw new Error("このワークツリーはいま消している途中です（ほかのウィンドウなどから消しています）。もう一度頼む必要はありません");
    try {
      const text = await this.removeWithRemote(project, named.path, chatId, await this.askRemote(project, named.branch, deleteRemote));
      store.events.add(chatId, { type: "notice", message: text });
      return text;
    } catch (e) {
      if (e instanceof WorkplaceHeld || e instanceof CleanupBusy) throw new Error(e.message);
      if (e instanceof Conflict) throw new Error("このワークツリーで作業中のチャットがあるので消せません（待たずに断りました）。作業が終わってから、もう一度頼んでください");
      throw e;
    }
  }

  /** GitHub 側も消すかを確かめる（消し始める前に。ブランチを消すと追いかけ先の設定も消える）。待つ間、ワークツリーには片付け中の印を付けない */
  private async askRemote(project: Project, branch: string | null, deleteRemote: boolean): Promise<{ request: RemoteDeleteRequest | null; answer: RemoteAnswer }> {
    if (!deleteRemote) return { request: null, answer: { kind: "not_asked" } };
    const { target, crossed } = branch === null ? { target: null, crossed: null } : await this.deps.remoteBranches.targetOf(project, branch);
    if (!target) return { request: null, answer: { kind: "no_target" } };
    const { verdict } = await this.deps.remoteBranches.check(project, target);
    return { request: verdict.kind === "deletable" ? { target, seen_tip: verdict.tip } : null, answer: { kind: "checked", verdict, crossed } };
  }

  /** 消して、結果の文（GitHub 側をどうしたかも）を返す */
  private async removeWithRemote(project: Project, folder: string, chatId: number, { request, answer }: Awaited<ReturnType<AiWorktreeFinish["askRemote"]>>): Promise<string> {
    const { text, outcome, warning } = await this.deps.remover.remove(project, folder, { ...AI_FINISH, remote: request, byChatId: chatId });
    const remote = remoteAnswerText(request && outcome.remote === null ? { kind: outcome.branchKept ? "branch_kept" : "branch_changed" } : answer);
    return [text, warning, remote].filter((line) => line !== null).join("\n");
  }

  /**
   * 予約した後始末を、いま進めてよいか（頼んだチャットとそのワークツリーで作業中のチャットがなくなり、ほかの頼みで消している途中でもない）。
   * 作業の終わりにすること settling の間は待たない = 予約した移動がこの片付けのあとに続く。gone = 待つ間に、利用者がほかの画面などから片付けた
   */
  private async readiness(chatId: number, project: Project, folder: string): Promise<{ kind: "wait" } | { kind: "gone" } | { kind: "ready"; branch: string | null }> {
    const { runner, remover } = this.deps;
    const phase = runner.live(chatId).phase;
    if (phase !== "idle" && phase !== "settling") return { kind: "wait" };
    // 待つ間に消えたかを見るので、一覧の覚えは使わない。読めなかったとき（null）は、もうないとは決めつけない（消す関数がもう一度読み、読めなければその理由を残す）
    const list = await listWorktrees(project.repo_path, { fresh: true }).catch(() => null);
    const target = list?.find((w) => w.path === folder);
    if (list && !target) return { kind: "gone" };
    if (list && target && (remover.removing(folder) || remover.users.busyAmong(remover.users.chatsIn(target, list), chatId))) return { kind: "wait" };
    return { kind: "ready", branch: target?.branch ?? null };
  }

  /** 予約した後始末: 進めてよくなったら消し、結果を頼んだチャットのお知らせに残す（まだなら wait）。current = この予約がまだ生きているか */
  private async runReserved(chatId: number, projectId: number, folder: string, deleteRemote: boolean, current: () => boolean): Promise<"done" | "wait"> {
    const { store } = this.deps;
    const chat = store.chats.get(chatId);
    const project = store.projects.get(projectId);
    if (!chat || !project) return "done";
    const notice = (message: string) => {
      store.events.add(chatId, { type: "notice", message });
      return "done" as const;
    };
    const alreadyGone = () => notice("予約したワークツリーは、もう片付いています");
    let ready = await this.readiness(chatId, project, folder);
    if (ready.kind === "wait") return "wait";
    if (ready.kind === "gone") return alreadyGone();
    try {
      const remote = await this.askRemote(project, ready.branch, deleteRemote);
      if (deleteRemote) {
        // GitHub の答えを待つ間は印を付けていないので、作業が始まっていることがある（消す関数に断らせると、予約が消える）
        ready = await this.readiness(chatId, project, folder);
        if (ready.kind === "wait") return "wait";
        if (ready.kind === "gone") return alreadyGone();
      }
      // 待つ間に予約し直した・取り消したなら、前の頼みのままでは消さない（予約し直した分は、このあとに行う）
      if (!current()) return "done";
      const text = await this.removeWithRemote(project, folder, chatId, remote);
      // 予約したチャットが、待つ間によそへ作業場所を移していても予約は残す。そのことを結果に添える
      return notice(chat.worktree_path !== folder ? `${text}\n（このチャットは予約のあとで作業場所を移していたので、移した先のまま続きます）` : text);
    } catch (e) {
      if (e instanceof WorkplaceHeld || e instanceof CleanupBusy) return "wait";
      if (e instanceof NotFound) return alreadyGone();
      return notice(`ワークツリーを片付けられませんでした（${errorMessage(e)}）`);
    }
  }
}
