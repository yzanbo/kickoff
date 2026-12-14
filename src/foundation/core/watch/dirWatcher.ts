// フォルダの変更を見張り、続けて起きた変更をまとめて知らせる（ノート・AI の設定など、複数の機能で同じ仕組みを使う）。
// 見張り先のフォルダがまだない・読めないときは無視し、エラーで切れたら見張りを外して知らせる
import fs from "node:fs";
import { systemClock, type Clock, type TimerHandle } from "@/foundation/core/clock";
import { toApiPath } from "@/foundation/core/system/paths";

/** 続けて変わったものをまとめて知らせる既定の時間（ミリ秒。保存のたびに何度も知らせない） */
const DEFAULT_SETTLE_MS = 200;

export interface WatchDirOptions {
  /** 中のフォルダも含めて見張るか（省くと DirWatcher の既定） */
  recursive?: boolean;
  /** true を返した相対パスは知らせない（隠しファイル・一時ファイルなどを除く） */
  ignore?: (file: string) => boolean;
}

export interface DirWatcherOptions<K> {
  onChange: (key: K, files: ReadonlySet<string | null>) => void;
  clock?: Clock;
  settleMs?: number;
  recursive?: boolean;
  ignore?: (file: string) => boolean;
}

interface WatchEntry {
  dir: string;
  recursive: boolean;
  watcher: fs.FSWatcher;
  timer: TimerHandle | null;
  /** まだ知らせていない、変わったもの（見張り先からの相対。分からなければ null） */
  changed: Set<string | null>;
}

/** 変わったものから、知らせるパス（1 つのファイルだけならそのパス、いくつも・分からなければ null） */
export function changedPath(changed: Iterable<string | null>): string | null {
  const paths = [...changed];
  return paths.length === 1 ? paths[0] : null;
}

export class DirWatcher<K = string> {
  private readonly watches = new Map<K, WatchEntry>();
  private readonly clock: Clock;
  private readonly settleMs: number;
  private readonly defaultRecursive: boolean;
  private readonly defaultIgnore: ((file: string) => boolean) | undefined;
  private readonly onChange: (key: K, files: ReadonlySet<string | null>) => void;

  constructor(opts: DirWatcherOptions<K>) {
    this.onChange = opts.onChange;
    this.clock = opts.clock ?? systemClock;
    this.settleMs = opts.settleMs ?? DEFAULT_SETTLE_MS;
    this.defaultRecursive = opts.recursive ?? true;
    this.defaultIgnore = opts.ignore;
  }

  /** フォルダを見張る（同じフォルダ・同じ見張り方なら何もしない。違えば見張り直す） */
  watch(key: K, dir: string, opts: WatchDirOptions = {}): void {
    const recursive = opts.recursive ?? this.defaultRecursive;
    const ignore = opts.ignore ?? this.defaultIgnore;
    const current = this.watches.get(key);
    if (current?.dir === dir && current.recursive === recursive) return;
    this.stop(key);
    let watcher: fs.FSWatcher;
    try {
      watcher = fs.watch(dir, { recursive });
    } catch {
      // フォルダがまだない・読めない（作られたあと、次に呼ばれたときに見張り始める）
      return;
    }
    const entry: WatchEntry = { dir, recursive, watcher, timer: null, changed: new Set() };
    watcher.on("change", (_type, filename) => {
      const file = typeof filename === "string" ? toApiPath(filename) : null;
      if (file !== null && ignore?.(file)) return;
      entry.changed.add(file);
      this.clock.clearTimeout(entry.timer);
      entry.timer = this.clock.setTimeout(() => {
        entry.timer = null;
        const snapshot = new Set(entry.changed);
        entry.changed.clear();
        this.onChange(key, snapshot);
      }, this.settleMs);
    });
    // フォルダを消された・名前を変えられたなどで見張れなくなったら、やめて知らせる
    watcher.on("error", () => {
      if (this.watches.get(key) === entry) this.stop(key);
      this.onChange(key, new Set([null]));
    });
    // 見張っているだけでは、プロセスの終わりを止めない
    watcher.unref();
    this.watches.set(key, entry);
  }

  /** 見張りをやめる */
  stop(key: K): void {
    const entry = this.watches.get(key);
    if (!entry) return;
    this.clock.clearTimeout(entry.timer);
    entry.watcher.close();
    this.watches.delete(key);
  }

  /** いま見張っている鍵の一覧 */
  keys(): K[] {
    return [...this.watches.keys()];
  }

  /** すべての見張りをやめる（終わるとき） */
  close(): void {
    for (const key of [...this.watches.keys()]) this.stop(key);
  }
}
