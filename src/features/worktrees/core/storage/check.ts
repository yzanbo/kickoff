// 使用容量の画面で、ワークツリーを消す前に見せる失うもの
import { formatBytes } from "@shared/foundation/text/bytes";
import type { StorageCheckNote, StorageItemSize } from "@shared/storage/types";
import type { StorageSource } from "@/features/storage/core/index";
import type { RemovalExtras } from "@/features/worktrees/core/removal";
import type { WorktreeUsers } from "@/features/worktrees/core/users";
import { limiter } from "@/foundation/core/system/limiter";
import { hiddenOf, markOf, type WorktreeMark } from "./facts";
import { nameOf, readWorktreePlaces, type WorktreePlace } from "./places";
import { DOCKER_OPTION, type WorktreeStorageRemovalDeps } from "./removal";

export interface WorktreeCheckDeps extends Pick<WorktreeStorageRemovalDeps, "projects"> {
  remover: { users: Pick<WorktreeUsers, "chatsIn"> };
  /** その作業場所に結び付いたもの（プロジェクトごとの作業場所のパスで覚えている） */
  extrasOf(worktree: WorktreePlace["worktree"]): RemovalExtras;
  /** 終わっていないタスクの名前と状態 */
  openTasksOf(place: WorktreePlace): string[];
  /** 開発版か（製品版と同じプロジェクトを使うので、消すと製品版からも消える） */
  devApp: boolean;
}

/** 同じワークツリーを使うプロジェクトの全部の分をまとめる（ターミナルはフォルダごとなので、どれで引いても同じ） */
function extrasIn({ extrasOf }: Pick<WorktreeCheckDeps, "extrasOf">, { worktree, uses }: Pick<WorktreePlace, "worktree" | "uses">): RemovalExtras {
  const each = [...new Set(uses.map((u) => u.path))].map((path) => extrasOf({ ...worktree, path }));
  return {
    compose_names: [...new Set(each.flatMap((e) => e.compose_names))],
    db_connections: [...new Map(each.flatMap((e) => e.db_connections).map((c) => [c.id, c])).values()],
    terminals: each[0]?.terminals ?? [],
  };
}

/** 選んだもの 1 つと、消すと失うもの */
export interface CheckedWorktree extends Pick<WorktreePlace, "worktree" | "inner" | "leftover"> {
  mark: WorktreeMark;
  /** 変更の数にもブランチのコミットにも出ないもの（調べられなければ null） */
  hidden: string[] | null;
  size: StorageItemSize | null;
  tasks: string[];
  chats: number;
  extras: RemovalExtras;
}

/** 同時に git を流すワークツリーの数 */
const PARALLEL = 4;

const note = (text: string, tone: StorageCheckNote["tone"] = "info", items: string[] = []): StorageCheckNote => ({ tone, text, items });

/** 確かめに並べる文 */
export function worktreeNotes(chosen: readonly CheckedWorktree[], devApp: boolean): StorageCheckNote[] {
  const roots = new Set(chosen.map((c) => c.worktree.root));
  const total = (count: (c: CheckedWorktree) => number) => chosen.reduce((sum, c) => sum + count(c), 0);
  const listed = (text: string, items: string[]) => (items.length > 0 ? [note(text, "warning", items)] : []);
  const each = (textOf: (c: CheckedWorktree) => string | null) => chosen.flatMap((c) => textOf(c) ?? []);
  const external = chosen.filter((c) => c.size?.disk);
  const [chats, terminals] = [total((c) => c.chats), total((c) => c.extras.terminals.length)];
  return [
    ...listed("終わっていないタスクのものが入っています。", each((c) => (c.tasks.length > 0 ? `${nameOf(c.worktree)}: ${c.tasks.join("、")}` : null))),
    ...listed("コミットしていない変更が残っています。完全に消すと、変更も戻せません。", each(({ worktree, mark: { changes } }) => (changes === 0 ? null : `${nameOf(worktree)}: ${changes === null ? "調べられませんでした" : `${changes} 件`}`))),
    ...listed("ブランチから外れていて、どこにもないコミットがあります。完全に消すを選んでも、これはゴミ箱に入れます。", each(({ worktree, mark: { onlyHere } }) => (onlyHere === 0 ? null : `${nameOf(worktree)}: ${onlyHere === null ? "コミットの数を調べられませんでした" : `コミット ${onlyHere} 個`}`))),
    ...listed("途中の操作やサブモジュールに、ここにしかないものがあります。完全に消すを選んでも、これはゴミ箱に入れます。", each(({ worktree, hidden }) => (hidden?.length === 0 ? null : `${nameOf(worktree)}: ${hidden?.join("、") ?? "調べられませんでした"}`))),
    ...listed("ブランチの先を調べられませんでした。これは消さずに残します。", each((c) => (c.mark.unread ? nameOf(c.worktree) : null))),
    ...listed("消しかけで残っているものは、元に戻せません。ゴミ箱に入れずに、残りのフォルダを完全に消します。", each((c) => (c.leftover ? nameOf(c.worktree) : null))),
    ...listed("中に、選んでいないワークツリーがあります。中のものも一緒に選ばないと、外側は消せずに残ります。", each((c) => (c.inner.some((w) => !roots.has(w.root)) ? nameOf(c.worktree) : null))),
    ...(external.length > 0 ? [note(`外付けのディスクのものは、ゴミ箱に入れると、Mac の中に約 ${formatBytes(external.reduce((sum, c) => sum + (c.size?.bytes ?? 0), 0))} を写します（完全に消すなら写しません）。`, "warning")] : []),
    note(".env など、Git が管理していないファイルも一緒に消えます。ブランチは残ります。"),
    ...(chats > 0 ? [note(`ここを使っているチャット ${chats} 件は、本体に戻します。待っている再開は取り消します。`)] : []),
    ...(terminals > 0 ? [note(`開いているターミナル ${terminals} 個を閉じます。`)] : []),
    ...(chosen.some((c) => c.extras.compose_names.length > 0) ? [note("Docker のコンテナとデータは、下で選ばなければ残ります。")] : []),
    ...(chosen.some((c) => c.extras.db_connections.length > 0) ? [note("DB の接続は消さず、このワークツリーとの結び付きだけを外します。")] : []),
    ...(devApp ? [note("製品版の Kickoff で使っていることがあります。", "warning")] : []),
  ];
}

export function worktreeCheck(deps: WorktreeCheckDeps): Required<Pick<StorageSource, "check">>["check"] {
  return async (ids, sizes) => {
    const places = (await readWorktreePlaces(deps.projects)).places.filter((p) => ids.includes(p.worktree.root));
    const run = limiter(PARALLEL);
    const chosen = await Promise.all(
      places.map(async (place): Promise<CheckedWorktree> => {
        const { worktree, list, inner, leftover } = place;
        const [mark, hidden] = await run(() => Promise.all([markOf(place), hiddenOf(place)]));
        return { worktree, inner, leftover, mark, hidden, size: sizes[worktree.root] ?? null, tasks: deps.openTasksOf(place), chats: deps.remover.users.chatsIn(worktree, list).length, extras: extrasIn(deps, place) };
      }),
    );
    const compose = [...new Set(chosen.flatMap((c) => c.extras.compose_names))];
    return {
      notes: worktreeNotes(chosen, deps.devApp),
      options: compose.length > 0 ? [{ id: DOCKER_OPTION, label: "Docker のコンテナとデータも消す", note: `${compose.join("、")}。データは、ゴミ箱から戻せません。` }] : [],
      marks: Object.fromEntries(chosen.map((c) => [c.worktree.root, JSON.stringify(c.mark)])),
    };
  };
}
