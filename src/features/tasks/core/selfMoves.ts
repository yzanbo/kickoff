// Kickoff が自分で動かしている最中のタスクのフォルダ（名前を変える・取り込みで印を外す）。ノートの操作の道を通すので、動かすたびに noteMoved が届く。
// その間の noteMoved は行を覚え直すだけにし、控えとチャットの知らせ直しは動かした操作が 1 回にまとめ、一覧の知らせ（tasks の number: null）は終わりに 1 回だけ出す
import type { Project } from "@shared/projects/types";
import { taskFolderItself, taskFolderOfNotePath } from "@shared/tasks/names";

/** 動かす操作の中で使う印 */
export interface SelfMove {
  /** これから動かすフォルダ（置き場の直下の名前）。そのフォルダとその中の noteMoved を、この操作のものとして預かる */
  own(folder: string): void;
  /** 一覧の知らせを終わりに出す（noteMoved を通らない変更もしたとき） */
  owe(): void;
}

export function createSelfMoves(listChanged: (project: Project) => void) {
  /** 「プロジェクトの ID/フォルダの名前」→ 動かしている操作の印（owed: 一覧の知らせを出しそびれた） */
  const moving = new Map<string, { owed: boolean }>();
  const keyOf = (projectId: number, folder: string) => `${projectId}/${folder}`;
  return {
    /**
     * Kickoff が自分でフォルダを動かす操作を流す。一覧の知らせは、出しそびれた分があれば終わりに 1 回だけ出す（途中で止まっても出す）。
     * 預かるのは own したフォルダだけ（同じ間に人がノートの一覧でほかのタスクの名前を変えても、その控えと知らせは noteMoved が出す）
     */
    async run<T>(project: Project, work: (move: SelfMove) => Promise<T>): Promise<T> {
      const mark = { owed: false };
      const keys: string[] = [];
      try {
        return await work({
          own(folder) {
            const key = keyOf(project.id, folder);
            keys.push(key);
            moving.set(key, mark);
          },
          owe: () => void (mark.owed = true),
        });
      } finally {
        for (const key of keys) if (moving.get(key) === mark) moving.delete(key);
        if (mark.owed) listChanged(project);
      }
    },
    /** noteMoved の元のパス（ノートのフォルダからの相対）が、Kickoff が動かしている最中のフォルダかその中か（そうなら一覧の知らせを預かる） */
    claim(projectId: number, notePath: string): boolean {
      const folder = taskFolderItself(notePath) ?? taskFolderOfNotePath(notePath);
      const mark = folder === null ? undefined : moving.get(keyOf(projectId, folder));
      if (mark) mark.owed = true;
      return mark !== undefined;
    },
  };
}
