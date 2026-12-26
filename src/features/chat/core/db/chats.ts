import { systemClock } from "@/foundation/core/clock";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { Chat, GitHubLink } from "@shared/chat/types";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { isWorkflowSize } from "@shared/settings/types";
import { bit, updateRow, type Notify } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { Conflict } from "@/foundation/core/errors";
import { chatsTable } from "@/features/chat/core/schema";
import { CHAT_COLUMNS, type ChatFilter, type ChatPatch, type NewChat, type TrashedChat } from "./types";
import { createChatArchive } from "./chatArchive";
import { createChatParents } from "./chatParents";
import { createChatNotes } from "./chatNotes";
import { createChatFailure } from "./chatFailure";
import { createChatRestrictions } from "./chatRestrictions";
import { createChatKeep } from "./chatKeep";
import { createChatResume } from "./chatResume";
import { rememberChatSession } from "./agentSessions";
import type { LogRevisions } from "./logRevisions";
import { withLazyTask } from "./lazyTask";
import type { ChatTaskOf } from "@/features/chat/core/ports";

/** チャットの置き場所と担当の AI の列（変えるときは、区切りの記録と 1 つのトランザクションで write する） */
const PLACE_COLUMNS = ["provider", "project_id", "group_id", "position", "worktree_path"] as const satisfies readonly (keyof Chat)[];
type PlaceColumn = (typeof PLACE_COLUMNS)[number];

/**
 * チャット（chats の表。エージェントとの会話。記録は events.ts）。Kickoff のゴミ箱に入れたチャット（trashed_at がある）は、get・一覧・子孫などのふだんの読み取りから外す（消したのと同じに見せる）。ゴミ箱から扱うのは trashedWith / trashedBelow / untrash / purgeTrashed だけ。
 * taskOf: 添えるタスクを決める関数（tasks が登録したもの。読まれたときに引く）。taskFailed: それが失敗したとき（チャットの task は null にする）
 */
export function createChatStore(
  db: DatabaseSync,
  onChange: Notify,
  revisions: LogRevisions | undefined,
  settings: () => Pick<AppSettings, "sandbox_enabled_by_default" | "edit_scope_enabled_by_default">,
  taskOf: () => ChatTaskOf | null = () => null,
  taskFailed: (err: unknown) => void = () => {},
) {
  // 行 ⇄ アプリの型は表の列の宣言（chatsTable）から（真偽値は 0 / 1。店の中だけの列は Chat に出さない。task は表の外から決める）
  const rows = chatsTable.on(db);
  // 規模の一覧から外れた値（前に選べたもの）は、指定しないとみなす
  const withTask = (row: Omit<Chat, "task">): Chat => withLazyTask({ ...row, workflow_size: isWorkflowSize(row.workflow_size) ? row.workflow_size : null }, taskOf, taskFailed);
  const toChat = (row: unknown): Chat => withTask(rows.fromRow(row as Record<string, SQLOutputValue>));
  // 表の店の get はゴミ箱のチャットを外し、文を覚えて使い回す（家系をたどると先祖ごとに呼ばれるため）
  const get = (id: number): Chat | undefined => {
    const row = rows.get(id);
    return row ? withTask(row) : undefined;
  };
  /** 1 列だけ変えて、変更を知らせる（最後に動いた時刻は進めない: 並び順を変えない操作に使う） */
  const setColumn = (id: number, column: "unread" | "pinned" | "group_id", value: number | null): Chat => {
    db.prepare(`UPDATE chats SET ${column} = ? WHERE id = ?`).run(value, id);
    const chat = get(id)!;
    onChange({ type: "chat", chat });
    return chat;
  };
  const inWorktree = (projectId: number, worktreePath: string): Chat[] =>
    db.prepare("SELECT * FROM chats WHERE project_id = ? AND worktree_path = ? AND trashed_at IS NULL ORDER BY id").all(projectId, worktreePath).map(toChat);

  const replaceWorktree = (projectId: number, from: string, to: string | null): void => {
    // ゴミ箱にあるチャットも付け替える（戻したときに消えた作業場所を指さないように。知らせるのはふだんのチャットだけ）
    const chats = inWorktree(projectId, from);
    db.prepare("UPDATE chats SET worktree_path = ? WHERE project_id = ? AND worktree_path = ?").run(to, projectId, from);
    for (const chat of chats) onChange({ type: "chat", chat: get(chat.id)! });
  };

  const descendants = (id: number): Chat[] =>
    db
      .prepare(
        `WITH RECURSIVE tree(id, depth) AS (SELECT id, 1 FROM chats WHERE parent_chat_id = ? AND trashed_at IS NULL UNION ALL SELECT c.id, t.depth + 1 FROM chats c JOIN tree t ON c.parent_chat_id = t.id WHERE c.trashed_at IS NULL)
         SELECT chats.* FROM chats JOIN tree ON chats.id = tree.id ORDER BY tree.depth DESC, chats.id`,
      )
      .all(id)
      .map(toChat);

  const archive = createChatArchive(db, onChange, get, descendants);

  /** 知らせ直す（ないチャットは飛ばす） */
  const republish = (ids: readonly number[]): void => {
    for (const id of ids) {
      const chat = get(id);
      if (chat) onChange({ type: "chat", chat });
    }
  };
  /** 自分と子孫を知らせ直す（親・ノートが変わると、子孫が親から引き継ぐタスクも変わる） */
  const republishFamily = (id: number): void => republish([id, ...descendants(id).map((c) => c.id)]);

  return {
    get,
    list(filter: ChatFilter = {}): Chat[] {
      const where: string[] = ["trashed_at IS NULL", ...(filter.onlyArchived ? ["archived_at IS NOT NULL"] : filter.includeArchived ? [] : ["archived_at IS NULL"])];
      const params: Record<string, string | number> = {};
      if (filter.projectId !== undefined) {
        where.push("project_id = $project_id");
        params.project_id = filter.projectId;
      }
      if (filter.statuses?.length) where.push(`status IN (${filter.statuses.map((s) => `'${s}'`).join(",")})`);
      const limit = filter.limit === undefined ? "" : ` LIMIT ${Math.trunc(filter.limit)}`;
      return db
        .prepare(`SELECT * FROM chats ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY active_at DESC, id DESC${limit}`)
        .all(params)
        .map(toChat);
    },
    create(input: NewChat): Chat {
      // 親の会話を写す間に、親がほかのプロジェクトへ移った・消されたことがある（子だけを元のプロジェクトに作らない）
      const parentId = input.parent_chat_id ?? null;
      if (parentId !== null && get(parentId)?.project_id !== input.project_id) throw new Conflict("親のチャットがほかのプロジェクトへ移ったか、消されたので、子チャットを作れません");
      const defaults = settings();
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO chats (project_id, provider, title, status, model, effort, permission_mode, fast_mode, group_id, worktree_path, parent_chat_id, parent_event_id, note_path, untracked_only, github_repo, github_number, github_kind, ai_generation, creator_chain_id, creator_chain_at, sandbox_enabled, edit_scope_enabled, auto_compact_tokens, ultracode, workflow_size)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.project_id,
          input.provider,
          input.title,
          input.status,
          input.model ?? null,
          input.effort ?? null,
          input.permission_mode ?? "default",
          bit(input.fast_mode ?? false),
          input.group_id ?? null,
          input.worktree_path ?? null,
          parentId,
          input.parent_event_id ?? null,
          input.note_path ?? null,
          bit(input.untracked_only ?? false),
          // repo・番号・種類はそろって入れる（どれかがなければ結び付けない）
          ...(input.github_repo && input.github_number && input.github_kind ? [input.github_repo, input.github_number, input.github_kind] : [null, null, null]),
          input.ai_generation ?? 0,
          input.creator_chain?.id ?? null,
          input.creator_chain?.started_at ?? null,
          bit(input.sandbox_enabled ?? defaults.sandbox_enabled_by_default),
          bit(input.edit_scope_enabled ?? defaults.edit_scope_enabled_by_default),
          input.auto_compact_tokens ?? null,
          bit(input.ultracode ?? false),
          input.workflow_size ?? null,
        );
      const chat = get(Number(lastInsertRowid))!;
      onChange({ type: "chat", chat });
      return chat;
    },
    /**
     * 項目を変えて知らせる。状態（status）を変える更新は「動いた」なので、最後に動いた時刻（一覧の並び順）も進める
     * （送った・作業が終わった。名前・未読・アーカイブなどの変更では進めない）。失敗の扱いは最後の終わり方に付く印なので、状態を変えるのに渡さなければ消す
     * （作業が始まれば手当てしたことになり、終わったら新しい終わり方で決め直す）
     */
    update(id: number, patch: ChatPatch): Chat {
      const row = patch.status !== undefined && patch.failure_handling === undefined ? { ...patch, failure_handling: null } : patch;
      updateRow(db, "chats", id, rows.toRow(row), CHAT_COLUMNS, patch.status !== undefined);
      // チャットに入れたセッションは Kickoff が使ったものとして覚える（使われなくなったら会話記録をゴミ箱へ）
      if (typeof patch.session_id === "string") rememberChatSession(db, id, patch.session_id);
      const chat = get(id)!;
      onChange({ type: "chat", chat });
      return chat;
    },
    /**
     * 知らせずに項目（と、担当の AI・プロジェクト・グループ・手動の並び・作業場所）を変える（AI の切り替え・作業場所の移動で、ほかの表と 1 つのトランザクションに書く。
     * 知らせは呼ぶ側。動いた時刻は進めず = 並び順は変えず、セッションも覚えない）。
     * プロジェクトを替えたら、ゴミ箱にある子を親から外す: 子は元のプロジェクトのゴミ箱に残り、つないだままだと、移した先で親を完全に消したときに一緒に消える
     * （ゴミ箱の子は、一緒に移す子孫の一覧に出ないので、呼ぶ側では気づけない）
     */
    write(id: number, patch: ChatPatch & Partial<Pick<Chat, PlaceColumn>>): void {
      updateRow(db, "chats", id, rows.toRow(patch), [...CHAT_COLUMNS, ...PLACE_COLUMNS]);
      if (patch.project_id === undefined) return;
      db.prepare("UPDATE chats SET parent_chat_id = NULL, parent_event_id = NULL, archived_with_parent = 0 WHERE parent_chat_id = ? AND trashed_at IS NOT NULL").run(id);
    },
    /** GitHub の issue・PR を結び付ける・外す（null）。最後に動いた時刻は進めない（並び順を変えない） */
    setGitHub(id: number, link: GitHubLink | null): Chat {
      db.prepare("UPDATE chats SET github_repo = ?, github_number = ?, github_kind = ? WHERE id = ?").run(link?.repo ?? null, link?.number ?? null, link?.kind ?? null, id);
      const chat = get(id)!;
      onChange({ type: "chat", chat });
      return chat;
    },
    /** AI が作った世代（利用者が作ったチャット = 0。AI の create_chat が作るたびに作った側 ＋ 1。ないチャットは 0） */
    aiGeneration(id: number): number {
      const row = db.prepare("SELECT ai_generation FROM chats WHERE id = ?").get(id) as { ai_generation: number } | undefined;
      return row?.ai_generation ?? 0;
    },
    /** 子孫の子チャット（子・孫・ひ孫…。深い方から順に。自分は含まない） */
    descendants,
    archive,
    ...createChatNotes(db, toChat, republishFamily),
    /** 知らせ直す（表のほかで決まる項目（添えるタスク）が変わったとき。ないチャットは飛ばす） */
    republish,
    /** 自分と子孫を知らせ直す（親から引き継ぐ添えるタスクが変わったとき） */
    republishFamily,
    /** 読んだばかりのチャットをそのまま知らせる（添えるタスクを決めて入れたものを、読み直さずに配る） */
    publish: (chat: Chat): void => onChange({ type: "chat", chat }),
    /**
     * Kickoff のゴミ箱に入れる（ids のチャットに入れた時刻と一緒に入れたゴミ箱の行を書く。ふだんの読み取りから外れるので、消したのと同じに知らせる）。
     * 子孫も入れるなら呼ぶ側が ids に入れる。固定は外す（戻しても戻らない）。keepPinned = プロジェクト・ノートごと入れるとき
     * （チャットを選んで消したわけではないので、戻せば固定も戻るよう印を残す）
     */
    trash(ids: number[], itemId: string, { at = systemClock.iso(), keepPinned = false }: { at?: string; keepPinned?: boolean } = {}): Chat[] {
      const chats = ids.map(get).filter((c): c is Chat => c !== undefined);
      // ゴミ箱に入れたら、起動したときの再開の確かめでもう聞かない（戻しても聞かない）
      const stmt = db.prepare("UPDATE chats SET trashed_at = ?, trashed_with = ?, resume_pending = 0, pinned = pinned AND ? WHERE id = ?");
      for (const chat of chats) stmt.run(at, itemId, bit(keepPinned), chat.id);
      for (const chat of chats) onChange({ type: "chat_deleted", id: chat.id, project_id: chat.project_id });
      return chats;
    },
    /** そのゴミ箱の行と一緒に入れたチャット（深い方から） */
    trashedWith(itemId: string): Chat[] {
      return db.prepare("SELECT * FROM chats WHERE trashed_with = ? ORDER BY id DESC").all(itemId).map(toChat);
    },
    /** ゴミ箱に入っているチャットの全部の、親とゴミ箱の行 */
    trashedRows: () => db.prepare("SELECT id, parent_chat_id, trashed_with FROM chats WHERE trashed_with IS NOT NULL").all() as unknown as TrashedChat[],
    /** ゴミ箱に入っているチャットの、ゴミ箱の行の ID（入っていなければ null） */
    trashIdOf(id: number): string | null {
      return (db.prepare("SELECT trashed_with FROM chats WHERE id = ?").get(id) as { trashed_with: string | null } | undefined)?.trashed_with ?? null;
    },
    /** そのゴミ箱の行のチャットの子孫で、先に別の行に入れたもの（親を完全に消すと、親子のつながりで行ごと消えるので、一緒に片付ける） */
    trashedBelow(itemId: string): { id: number; trashed_with: string }[] {
      return db
        .prepare(
          `WITH RECURSIVE below(id) AS (
             SELECT c.id FROM chats c JOIN chats p ON p.id = c.parent_chat_id WHERE p.trashed_with = ?
             UNION SELECT c.id FROM chats c JOIN below b ON c.parent_chat_id = b.id
           )
           SELECT id, trashed_with FROM chats WHERE id IN (SELECT id FROM below) AND trashed_with <> ? ORDER BY id DESC`,
        )
        .all(itemId, itemId) as { id: number; trashed_with: string }[];
    },
    /**
     * ゴミ箱から戻す（そのゴミ箱の行と一緒に入れたチャット）。親がもう消えた・ゴミ箱にあるチャットは親のないチャットにする。戻したチャットを知らせて返す
     */
    untrash(itemId: string): Chat[] {
      const rows = db.prepare("SELECT id, parent_chat_id FROM chats WHERE trashed_with = ? ORDER BY id").all(itemId) as { id: number; parent_chat_id: number | null }[];
      const ids = new Set(rows.map((r) => r.id));
      // 消えるまでの日は、戻した日から数え直す（戻したそばから、また消える一覧に並ばないように）
      db.prepare("UPDATE chats SET trashed_at = NULL, trashed_with = NULL, kept_from = ? WHERE trashed_with = ?").run(systemClock.iso(), itemId);
      for (const r of rows) {
        if (r.parent_chat_id === null || ids.has(r.parent_chat_id) || get(r.parent_chat_id)) continue;
        db.prepare("UPDATE chats SET parent_chat_id = NULL, parent_event_id = NULL, archived_with_parent = 0 WHERE id = ?").run(r.id);
      }
      const chats = rows.map((r) => get(r.id)).filter((c): c is Chat => c !== undefined);
      for (const chat of chats) onChange({ type: "chat", chat });
      return chats;
    },
    /** ゴミ箱の行と一緒に入れたチャットを本当に消す（会話の記録・送信待ちも。消したチャットを返す。知らせは出さない = もう画面にない） */
    purgeTrashed(itemId: string): Chat[] {
      const chats = db.prepare("SELECT * FROM chats WHERE trashed_with = ? ORDER BY id DESC").all(itemId).map(toChat);
      db.prepare("DELETE FROM chats WHERE trashed_with = ?").run(itemId);
      for (const c of chats) revisions?.changed(c.id);
      return chats;
    },
    /** チャットを完全に削除する（会話の記録・送信待ち・子孫の子チャットも消える。子孫の分も知らせる） */
    delete(id: number) {
      const chat = get(id);
      if (!chat) return;
      const gone = [...descendants(id), chat];
      db.prepare("DELETE FROM chats WHERE id = ?").run(id);
      for (const c of gone) revisions?.changed(c.id);
      for (const c of gone) onChange({ type: "chat_deleted", id: c.id, project_id: c.project_id });
    },
    /** 未読の印を付ける・外す */
    setUnread: (id: number, unread: boolean) => setColumn(id, "unread", bit(unread)),
    /** サイドバーの上に固定する・やめる（やめたら、消えるまでの日をそこから数える。固定の間は数えないため） */
    setPinned(id: number, pinned: boolean): Chat {
      if (!pinned) db.prepare("UPDATE chats SET kept_from = ? WHERE id = ? AND pinned = 1").run(systemClock.iso(), id);
      return setColumn(id, "pinned", bit(pinned));
    },
    /**
     * 手動の並び（サイドバーの並び順「手動順」）を ids の順にする（position = 何番目か。ほかのプロジェクトのチャットと、画面が知らないうちに
     * ゴミ箱に入ったチャットは無視し、ids にないチャットはそのまま）。最後に動いた時刻は進めない。並びは 1 つのトランザクションで全部書いてから、
     * 変わったチャットだけ知らせ、ids のうちこのプロジェクトのチャットを並びの順に返す
     */
    reorder(projectId: number, ids: number[]): Chat[] {
      const stmt = db.prepare("UPDATE chats SET position = ? WHERE id = ? AND project_id = ? AND trashed_at IS NULL AND position IS NOT ?");
      republish(tx(db, () => ids.filter((id, i) => Number(stmt.run(i, id, projectId, i).changes) > 0)));
      return ids.map(get).filter((c): c is Chat => c?.project_id === projectId);
    },
    ...createChatParents(db, onChange, get, republishFamily),
    ...createChatFailure(db, onChange, get),
    ...createChatRestrictions(db),
    ...createChatResume(db),
    ...createChatKeep(db),
    /** チャットをグループへ移す（null でグループから外す。同じプロジェクトのグループだけ: トリガーで守る） */
    setGroup: (id: number, groupId: number | null) => setColumn(id, "group_id", groupId),
    /** その作業場所（ワークツリー）を使っているチャット */
    inWorktree,
    /** チャットが使っているワークツリーの作業場所（重ねない。ゴミ箱のチャットのものも = 片付けたら、一緒に本体へ付け替えるため） */
    worktreePlaces: (): { projectId: number; path: string }[] =>
      (db.prepare("SELECT DISTINCT project_id, worktree_path FROM chats WHERE worktree_path IS NOT NULL ORDER BY project_id, worktree_path").all() as { project_id: number; worktree_path: string }[]).map((r) => ({ projectId: r.project_id, path: r.worktree_path })),
    /**
     * ワークツリーを片付けたあと、そこで作業していたチャットの作業場所を本体に戻し、片付けた印に片付けたワークツリーのブランチを付ける
     * （分からなければ、チャットが最後に作業したブランチ。並び順は変えない）
     */
    clearWorktree(projectId: number, worktreePath: string, finishedBranch: string | null): void {
      const chats = inWorktree(projectId, worktreePath);
      db.prepare("UPDATE chats SET worktree_path = NULL, finished_worktree_branch = COALESCE(?, branch) WHERE project_id = ? AND worktree_path = ?").run(finishedBranch, projectId, worktreePath);
      for (const chat of chats) onChange({ type: "chat", chat: get(chat.id)! });
    },
    /** その作業場所のチャットを、別の作業場所（null なら本体）に付け替える（プロジェクトのフォルダを変えたとき。並び順は変えない） */
    replaceWorktree,
  };
}
