// ⌘K がすぐ出す「最後に読んだもの」（issue・PR・CI の実行）。GitHub の画面・CI の画面・⌘K が GitHub から読んだものを、連携先ごとに
// 読んだのが新しいほうから覚える（DB に持たず、コアを止めれば消える）。GitHub に聞かずに返すので、ネットがないときも読んだものの中から探せる
import { Invalid } from "@/foundation/core/errors";

export class SeenItems<T> {
  private readonly scopes = new Map<string, Map<string, T>>();

  constructor(
    private readonly keyOf: (item: T) => string,
    /** 連携先ごとに覚える数（超えたら、読んだのが古いものから捨てる） */
    private readonly max: number,
    /** 覚える連携先の数（超えたら、読んだのが古い連携先から捨てる） */
    private readonly maxScopes = 50,
  ) {}

  /** 読んだものを足す（同じものは新しい値に替えて、読んだのが新しい側へ動かす） */
  add(scope: string, items: readonly T[]): void {
    if (items.length === 0) return;
    const map = this.scopes.get(scope) ?? new Map<string, T>();
    this.scopes.delete(scope);
    this.scopes.set(scope, map);
    for (const item of items) {
      const key = this.keyOf(item);
      map.delete(key);
      map.set(key, item);
    }
    for (const oldest of map.keys()) {
      if (map.size <= this.max) break;
      map.delete(oldest);
    }
    for (const oldest of this.scopes.keys()) {
      if (this.scopes.size <= this.maxScopes) break;
      this.scopes.delete(oldest);
    }
  }

  /** 覚えているもの（読んだのが新しいものが先） */
  list(scope: string): T[] {
    return [...(this.scopes.get(scope)?.values() ?? [])].reverse();
  }

  get(scope: string, key: string): T | undefined {
    return this.scopes.get(scope)?.get(key);
  }
}

/** 連携先がない（GitHubService.within の Invalid）なら空にする（⌘K は GitHub の remote のないプロジェクトでも、覚えたものを聞く） */
export function emptyWithoutRemote(e: unknown): never[] {
  if (e instanceof Invalid) return [];
  throw e;
}
