// 新しいワークツリーを作って移す間に、作りかけのものを覚える形。予約の行（送信待ち）に保存し、途中でアプリが終了しても、次の起動で片付けられるようにする
import { createHash } from "node:crypto";
import { z } from "zod";
import type { WorktreeHow } from "@/foundation/core/workplace/kit";
import { workStateOf } from "@/foundation/core/workplace/workState";

/** 持っていくために退避に入れた変更。退避する前に決めて覚える（deleted = git add したあとに消したファイルは、退避の中身からは分からない） */
export interface WorkCarry {
  /** 元の作業フォルダ */
  dir: string;
  tag: string;
  deleted: string[];
}

export interface MoveWork {
  branch: string;
  /** 作業するフォルダ（チャットの worktree_path になる） */
  folder: string;
  /** 作った（作る）もの。ブランチごと消してよいのは branched だけ。checked_out は、用意の途中ならワークツリーだけを消す */
  how: WorktreeHow;
  /** 取り出したコミット（まだコミットのないリポジトリ・もうあるワークツリーを使ったなら null） */
  sha: string | null;
  /** ワークツリーを作り終え、実行環境の用意まで済んだ */
  ready: boolean;
  /** 用意が済んだときの様子の印（変更を入れたら、そのあとの印）。null なら比べられないので、片付けでは残す */
  mark: string | null;
  carry: WorkCarry | null;
}

const schema = z.object({
  branch: z.string(),
  folder: z.string(),
  how: z.enum(["branched", "checked_out", "reused"]),
  sha: z.string().nullable(),
  ready: z.boolean(),
  mark: z.string().nullable(),
  carry: z.object({ dir: z.string(), tag: z.string(), deleted: z.array(z.string()) }).nullable(),
});

/** 保存した形を読む（まだ何も作っていない・読めない形なら null） */
export function readWork(saved: unknown): MoveWork | null {
  const read = schema.safeParse(saved);
  return read.success ? read.data : null;
}

/** ワークツリーのいまの様子の印（行に保存するので、長さをそろえる） */
export async function stateMark(folder: string): Promise<string | null> {
  const state = await workStateOf(folder);
  return state === null ? null : createHash("sha256").update(state).digest("hex");
}
