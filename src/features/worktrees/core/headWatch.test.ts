// HEAD の見張り: 知らせる変化（HEAD・参照・ワークツリーの一覧）と、作りかけのワークツリー（HEAD がまだ 0）が一覧にあれば少しおいて取り直させること
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { test, vi } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { HeadWatch, isWatchedChange, unwatchedProject } from "./headWatch";

const worktree = (path: string, head: string, main = false) => makeWorktree(path, { branch: main ? "main" : null, head, main, locked: !main });

type FakeWatcher = fs.FSWatcher & { closed: boolean; recursive: boolean };

/** fs.watch の偽物（見張ったフォルダごとの見張り。閉じた見張りは、本物と同じくもう呼ばない。下まで見張るかも覚える） */
function fakeWatches(): Map<string, FakeWatcher> {
  const watchers = new Map<string, FakeWatcher>();
  // 見張りは fs.watch(dir, { recursive }, listener) の形だけで呼ぶ
  const fake = (...args: unknown[]): fs.FSWatcher => {
    const [dir, options, listener] = args as [fs.PathLike, fs.WatchOptions, fs.WatchListener<string>];
    const emitter = new EventEmitter();
    const watcher = Object.assign(emitter, {
      closed: false,
      recursive: options.recursive === true,
      close() {
        watcher.closed = true;
        emitter.removeAllListeners();
      },
      unref() {
        return watcher;
      },
    }) as unknown as FakeWatcher;
    watcher.on("change", listener);
    watchers.set(String(dir), watcher);
    return watcher;
  };
  const mockedWatch = vi.spyOn(fs, "watch").mockImplementation(fake);
  afterTest(() => mockedWatch.mockRestore());
  return watchers;
}

test("isWatchedChange: 一覧のフォルダは何でも、参照のフォルダは鍵でないもの、ほかは HEAD（共有のフォルダは worktrees・packed-refs も）", () => {
  const dirs = { common: "/r/.git", list: "/r/.git/worktrees", refs: "/r/.git/refs" };
  const linked = "/r/.git/worktrees/w";
  assert.equal(isWatchedChange(dirs.list, "w", dirs), true);
  // コミットは HEAD を置き換えず（HEAD.lock を作って消すだけ）、ブランチの参照を置き換える。変わりのないフェッチは鍵だけ
  assert.equal(isWatchedChange(dirs.refs, "heads/feat/a", dirs), true);
  assert.equal(isWatchedChange(dirs.refs, "remotes/origin/feat/a", dirs), true);
  assert.equal(isWatchedChange(dirs.refs, "heads/feat/a.lock", dirs), false);
  assert.equal(isWatchedChange(dirs.refs, "remotes/origin/HEAD.lock", dirs), false);
  assert.equal(isWatchedChange(linked, "HEAD", dirs), true);
  assert.equal(isWatchedChange(linked, "HEAD.lock", dirs), false);
  assert.equal(isWatchedChange(linked, "index", dirs), false);
  assert.equal(isWatchedChange(dirs.common, "worktrees", dirs), true);
  assert.equal(isWatchedChange(dirs.common, "packed-refs", dirs), true);
  assert.equal(isWatchedChange(dirs.common, "packed-refs.lock", dirs), false);
  assert.equal(isWatchedChange(dirs.common, "FETCH_HEAD", dirs), false);
  // ワークツリーの Git のフォルダの worktrees・packed-refs は Git の物でないので見ない
  assert.equal(isWatchedChange(linked, "packed-refs", dirs), false);
  assert.equal(isWatchedChange(dirs.refs, undefined, dirs), true);
  assert.equal(isWatchedChange(linked, undefined, dirs), false);
});

test("本体とワークツリーの HEAD の置き換え、参照の書き換え（コミット・プッシュ）、ワークツリー一覧の変更だけを知らせる", async () => {
  const watchers = fakeWatches();
  const { dir } = gitRepo({ files: { "a.txt": "a\n" } });
  const wt = path.join(tempDir(), "wt");
  gitIn(dir)("worktree", "add", "-q", "-b", "feat/a", wt);
  const changed: number[] = [];
  const clock = manualClock();
  const watch = new HeadWatch((id) => changed.push(id), clock);
  afterTest(() => watch.close());
  await watch.watch(7, dir, [worktree(dir, "1".repeat(40), true), worktree(wt, "1".repeat(40))]);
  const common = gitIn(dir)("rev-parse", "--absolute-git-dir").trim();
  const linked = gitIn(wt)("rev-parse", "--absolute-git-dir").trim();
  watchers.get(common)!.emit("change", "rename", "index");
  watchers.get(linked)!.emit("change", "rename", "HEAD.lock");
  // HEAD でない変化は知らせを予約しない
  assert.equal(clock.pending, 0);
  // HEAD の置き換えは、まとめる間（150ms）をおいて 1 回知らせる
  watchers.get(common)!.emit("change", "rename", "HEAD");
  await clock.advance(149);
  assert.deepEqual(changed, []);
  await clock.advance(1);
  assert.equal(changed.length, 1);
  watchers.get(linked)!.emit("change", "rename", "HEAD");
  await clock.advance(150);
  assert.equal(changed.length, 2);
  watchers.get(path.join(common, "worktrees"))!.emit("change", "rename", path.basename(linked));
  await clock.advance(150);
  assert.equal(changed.length, 3);
  // 参照のフォルダは下まで見張り、鍵でない書き換えを知らせる
  const refs = watchers.get(path.join(common, "refs"))!;
  assert.equal(refs.recursive, true);
  assert.equal(watchers.get(common)!.recursive, false);
  refs.emit("change", "rename", "heads/feat/a.lock");
  assert.equal(clock.pending, 0);
  refs.emit("change", "rename", "heads/feat/a");
  await clock.advance(150);
  assert.deepEqual(changed, [7, 7, 7, 7]);
});

test("作りかけのワークツリーがあれば 1 秒ほどで取り直させ、仕上がった一覧では取り直させない", async () => {
  // このテストが確かめるのはタイマー。OS の監視エラーの通知とは独立させる。
  fakeWatches();
  const { dir } = gitRepo({ files: { "a.txt": "a\n" } });
  const changed: number[] = [];
  const clock = manualClock();
  const watch = new HeadWatch((id) => changed.push(id), clock);
  afterTest(() => watch.close());
  const main = worktree(dir, "1".repeat(40), true);
  await watch.watch(7, dir, [main, worktree(`${dir}-worktrees/new`, "0".repeat(40))]);
  await clock.advance(999);
  assert.deepEqual(changed, []);
  await clock.advance(1);
  assert.deepEqual(changed, [7]);
  // 仕上がったら（本体だけ・HEAD がコミットを指す）取り直させない
  await watch.watch(7, dir, [main]);
  assert.equal(clock.pending, 0);
  await clock.advance(1300);
  assert.deepEqual(changed, [7]);
});

test("消した・アーカイブしたプロジェクトは見張りを外し、そのあとの HEAD の変化を知らせない（B07-6）", async () => {
  const watchers = fakeWatches();
  const { dir } = gitRepo({ files: { "a.txt": "a\n" } });
  const changed: number[] = [];
  const clock = manualClock();
  const watch = new HeadWatch((id) => changed.push(id), clock);
  afterTest(() => watch.close());
  await watch.watch(7, dir, [worktree(dir, "1".repeat(40), true)]);
  const common = gitIn(dir)("rev-parse", "--absolute-git-dir").trim();
  watch.unwatch(7);
  assert.equal(watchers.get(common)!.closed, true);
  watchers.get(common)!.emit("change", "rename", "HEAD");
  assert.equal(clock.pending, 0);
  await clock.advance(200);
  assert.deepEqual(changed, []);
  // 見張りを外すのは、消した・アーカイブしたプロジェクトの知らせだけ
  assert.equal(unwatchedProject({ type: "project_deleted", id: 7 }), 7);
  assert.equal(unwatchedProject({ type: "project", project: makeProject(8, { archived_at: "2026-11-23T00:00:00Z" }) }), 8);
  assert.equal(unwatchedProject({ type: "project", project: makeProject(8, { archived_at: null }) }), null);
  assert.equal(unwatchedProject({ type: "worktrees_changed", project_id: 7 }), null);
});
