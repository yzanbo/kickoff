// 片付けのダイアログのチャットの片付け（決め方は Mac とスマホで同じ @shared/worktrees/prNotice）
import { errorMessage } from "@shared/foundation/errors";

/** items を順に fn で試し、失敗した理由の文を返す（途中で失敗しても残りを試す。チャットのアーカイブ・削除） */
export async function tryEach<T>(items: readonly T[], fn: (item: T) => Promise<unknown>): Promise<string[]> {
  const failures: string[] = [];
  for (const item of items) await fn(item).catch((e: unknown) => failures.push(errorMessage(e)));
  return failures;
}
