// PR の行のスレッドへの返信の書きかけのキー（純粋）: 「プロジェクト:pr:番号:thread:スレッドの ID」と、なくなったスレッドの分の片付け

/** 返信の書きかけのキー */
export const threadDraftKey = (projectId: number, number: number, threadId: string): string => `${projectId}:pr:${number}:thread:${threadId}`;

/** GitHub から一度に読む行のスレッドの数（コアの queries.ts の reviewThreads(first: 100)）。これだけあれば全部そろっていないかもしれない */
export const THREADS_PAGE = 100;

/**
 * その PR の、もうないスレッドの返信の書きかけのキーか（threadIds は読んだスレッドの ID）。一覧が上限まであれば全部そろっていないので消さない。
 * 解決済みのスレッドにも返信できるので、解決済みでは消さない
 */
export function isStaleThreadKey(key: string, projectId: number, number: number, threadIds: ReadonlySet<string>): boolean {
  if (threadIds.size >= THREADS_PAGE) return false;
  const head = threadDraftKey(projectId, number, "");
  return key.startsWith(head) && !threadIds.has(key.slice(head.length));
}
