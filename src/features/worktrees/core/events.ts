// ワークツリーを消した・戻したことの、コアの中の知らせ（SSE には流さない）。上の機能（github・database）が WorktreesApi の onRemoving・onRemoved・onChanged で受ける

/** ワークツリーを消した（消えたと分かったあとに 1 回だけ。drop_db_connections は消すときの選択をそのまま載せる） */
export interface WorktreeRemoved {
  project_id: number;
  /** 作業するフォルダ（チャットの worktree_path と同じ） */
  path: string;
  branch: string | null;
  drop_db_connections: boolean;
}

/** ワークツリーを消し始めた・消し終えた（すぐ済ませる手順の間。消せても消せなくても終わりを 1 回） */
export interface WorktreeRemoving {
  project_id: number;
  path: string;
  removing: boolean;
}

export interface WorktreeEvents {
  /** 消し始め・終わりに呼ぶものを足す（github が PR の知らせを「片付け中」にする） */
  onRemoving(fn: (event: WorktreeRemoving) => void): void;
  /** 消したときに呼ぶものを足す（database がそのワークツリーの DB から作った接続を片付ける） */
  onRemoved(fn: (event: WorktreeRemoved) => void): void;
  /** 消した・戻したあとに呼ぶものを足す（github が PR の知らせを作り直す。順に待つ） */
  onChanged(fn: () => Promise<void>): void;
  removing(event: WorktreeRemoving): void;
  removed(event: WorktreeRemoved): void;
  changed(): Promise<void>;
}

export function createWorktreeEvents(): WorktreeEvents {
  const removing: ((event: WorktreeRemoving) => void)[] = [];
  const removed: ((event: WorktreeRemoved) => void)[] = [];
  const changed: (() => Promise<void>)[] = [];
  return {
    onRemoving: (fn) => void removing.push(fn),
    onRemoved: (fn) => void removed.push(fn),
    onChanged: (fn) => void changed.push(fn),
    removing: (event) => {
      for (const fn of removing) fn(event);
    },
    removed: (event) => {
      for (const fn of removed) fn(event);
    },
    changed: async () => {
      for (const fn of changed) await fn();
    },
  };
}
