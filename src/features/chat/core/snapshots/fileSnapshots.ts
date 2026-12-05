// ファイルの控え（どの AI でも同じ）: 作業の始めと終わりに作業場所を控え、巻き戻しでその作業のあいだに変わったファイルを戻す。
// 控えは作業場所ごとの置き場（snapshotRepo.ts）に取り、どの控えかは表 file_snapshots に残す。同じ作業場所の操作は 1 つずつ流す（索引と参照を取り合わない）
import fs from "node:fs/promises";
import path from "node:path";
import type { FileRestorePlan, RestoreFile } from "@shared/chat/fileRestore";
import { errorMessage } from "@shared/foundation/errors";
import { Invalid } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { isInside, toApiPath } from "@/foundation/core/system/paths";
import type { FileSnapshotRow, FileSnapshotStore } from "@/features/chat/core/db/fileSnapshots";
import { SnapshotRepo, snapshotDirOf, snapshotReposIn } from "./snapshotRepo";
import { baselineOf, changedSkipped, pointsFrom, restoreTargets, workSpansOf, type SnapshotPoint } from "./restorePlan";

/** Kickoff の保存先の中の置き場の名前（AI の砂場は、まだなくても書かせない） */
export const FILE_SNAPSHOTS_FOLDER = "file-snapshots";

/** 戻すときに使うゴミ箱の API（Kickoff のゴミ箱。3 日は戻せる） */
export interface SnapshotTrash {
  putPath(target: string, opts: { projectId: number | null; label?: string }): Promise<unknown>;
  putCopy(source: string, opts: { projectId: number | null; label?: string }): Promise<unknown>;
}

export interface FileSnapshotDeps {
  /** 置き場（Kickoff の保存先の下。AI の砂場からは読めない） */
  root: string;
  store: FileSnapshotStore;
  log: Pick<Log, "warn">;
  /** 戻して新しくできたファイルを消す・ほかから変わったファイルを書き直す前に写す */
  trash: SnapshotTrash;
}

/** 巻き戻す発言（自分の発言の記録の ID と message_uuid） */
export interface RestoreTarget {
  id: number;
  message_uuid?: string;
}

/** 戻す 1 ファイルと、戻す先の木・行の増減 */
interface PlanItem {
  file: RestoreFile;
  rel: string;
  base: string;
  elsewhere: boolean;
  lines: [number, number];
}

/** 控えがない発言（控えを取り始める前・写して始めたチャットの写した発言など）の断る文 */
const NO_SNAPSHOT = "この発言のときのファイルの控えがないため、ファイルは戻せません（控えは、Kickoff が作業ごとに控えを取り始めてから送った発言にだけあります）";

const exists = (p: string) =>
  fs.stat(p).then(
    () => true,
    () => false,
  );

export class FileSnapshots {
  private readonly repos = new Map<string, SnapshotRepo>();
  private readonly locks = new Map<string, Promise<void>>();
  private readonly warmed = new Set<string>();
  /** 控えを取らない作業場所と理由（ファイルが多すぎる・置き場を含む。このプロセスの間は試し直さない） */
  private readonly refused = new Map<string, string>();

  constructor(private readonly deps: FileSnapshotDeps) {}

  /** 作業の始めの控え（待たない。行は頼んだ時点で置く。prompt_id はその作業を始めた自分の発言の message_uuid） */
  begin(input: { chatId: number; workdir: string; promptId: string | null; position: number }): void {
    this.record({ chat_id: input.chatId, kind: "start", prompt_id: input.promptId, position: input.position, workdir: path.resolve(input.workdir) });
  }

  /** 作業の終わりの控え（待たない。同じ作業場所の始めの控えのあとに流れる） */
  end(input: { chatId: number; workdir: string; position: number }): void {
    this.record({ chat_id: input.chatId, kind: "end", prompt_id: null, position: input.position, workdir: path.resolve(input.workdir) });
  }

  /** 初めての控えを前もって取る（プロジェクト・チャットを開いたとき。送るときに待たせない。このプロセスで 1 回） */
  warm(workdir: string): void {
    const key = path.resolve(workdir);
    if (this.warmed.has(key) || this.refusal(key)) return;
    this.warmed.add(key);
    // フォルダがない（移した・消したプロジェクト）なら取らない
    void this.serial(key, async (repo) => {
      if (await exists(key)) await repo.take();
    }).catch((e: unknown) => this.failed(key, e));
  }

  /** 取っている途中の控えをすべて待つ */
  async idle(): Promise<void> {
    while (this.locks.size > 0) await Promise.all([...this.locks.values()]);
  }

  /** その発言を送る前の状態に戻すと変わるファイル（戻さない）。cwd はチャットのいまの作業場所（控えを取らない理由を添える） */
  preview(chatId: number, target: RestoreTarget, cwd: string): Promise<FileRestorePlan> {
    return this.walk(chatId, target, cwd, null);
  }

  /**
   * その発言を送る前の状態にファイルを戻す（戻すファイルと、ほかから変わったファイルのうち include（絶対パス）に入れたもの）。
   * 新しくできたファイルはゴミ箱へ、ほかから変わったファイルは書き直す前の中身をゴミ箱に写す
   */
  restore(chatId: number, target: RestoreTarget, cwd: string, opts: { include: readonly string[]; projectId: number | null }): Promise<FileRestorePlan> {
    const include = new Set(opts.include);
    return this.walk(chatId, target, cwd, (repo, items) => this.apply(repo, items, include, opts.projectId), include);
  }

  /** 消したチャットの控えを片付ける（表の行が消えた控えの参照を外して小さくする。もうない作業場所の置き場は丸ごと消す） */
  async sweep(): Promise<void> {
    for (const listed of await snapshotReposIn(this.deps.root)) {
      await this.serial(listed.workdir, async (repo) => {
        const ids = await repo.keptIds();
        const alive = this.deps.store.existing(ids);
        await repo.forget(ids.filter((id) => !alive.has(id)));
        if (alive.size === 0 && !(await exists(repo.workdir))) {
          await fs.rm(repo.dir, { recursive: true, force: true });
          this.repos.delete(path.resolve(repo.workdir));
        }
      }).catch((e: unknown) => this.deps.log.warn(`ファイルの控えを片付けられませんでした（${listed.workdir}）: ${errorMessage(e)}`));
    }
  }

  private repoOf(key: string): SnapshotRepo {
    let repo = this.repos.get(key);
    if (!repo) this.repos.set(key, (repo = new SnapshotRepo(snapshotDirOf(this.deps.root, key), key)));
    return repo;
  }

  /** 同じ作業場所の操作を 1 つずつ流す */
  private serial<T>(workdir: string, fn: (repo: SnapshotRepo) => Promise<T>): Promise<T> {
    const key = path.resolve(workdir);
    const next = (this.locks.get(key) ?? Promise.resolve()).then(() => fn(this.repoOf(key)));
    const tail = next.then(
      () => {},
      () => {},
    );
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return next;
  }

  private refusal(key: string): string | null {
    if (isInside(key, this.deps.root)) return "作業場所が Kickoff の保存先を含むため、ファイルの控えを取りません";
    return this.refused.get(key) ?? null;
  }

  private failed(key: string, e: unknown): void {
    const message = errorMessage(e);
    if (/個より多いため/.test(message)) this.refused.set(key, message);
    this.deps.log.warn(`ファイルの控えを取れませんでした（${key}）: ${message}`);
  }

  private record(row: Pick<FileSnapshotRow, "chat_id" | "kind" | "prompt_id" | "position" | "workdir">): void {
    if (this.refusal(row.workdir)) return;
    let id: number;
    try {
      id = this.deps.store.begin(row).id;
    } catch {
      // 頼むあいだにチャットを消した
      return;
    }
    this.warmed.add(row.workdir);
    void this.serial(row.workdir, async (repo) => {
      const taken = await repo.take();
      await repo.keep(id, taken.tree);
      this.deps.store.done(id, taken);
    }).catch((e: unknown) => this.failed(row.workdir, e));
  }

  /** 巻き戻す範囲の作業のあいだを作業場所ごとに調べ、act があれば同じ作業場所の操作の順番の中で戻す */
  private async walk(chatId: number, target: RestoreTarget, cwd: string, act: ((repo: SnapshotRepo, items: PlanItem[]) => Promise<void>) | null, include = new Set<string>()): Promise<FileRestorePlan> {
    // 取っている途中の控えが済んでから読む
    for (const workdir of new Set(this.deps.store.list(chatId).map((p) => p.workdir))) await this.serial(workdir, async () => {});
    const points = pointsFrom(this.deps.store.list(chatId), target);
    if (!points) {
      const why = this.refusal(path.resolve(cwd));
      throw new Invalid(why ? `${NO_SNAPSHOT}。${why}` : NO_SNAPSHOT);
    }
    const spans = workSpansOf(points);
    const plan: FileRestorePlan = { files: [], changed_elsewhere: [], skipped: [], missing_workplaces: [], insertions: 0, deletions: 0 };
    for (const workdir of new Set(points.map((p) => p.workdir))) {
      if (!(await exists(workdir))) {
        plan.missing_workplaces.push(workdir);
        continue;
      }
      const items = await this.serial(workdir, async (repo) => {
        const found = await this.itemsIn(repo, points, spans);
        const chosen = found.filter((i) => !i.elsewhere || include.has(i.file.path));
        if (act) await act(repo, chosen);
        return found;
      });
      for (const item of items) {
        const done = act ? !item.elsewhere || include.has(item.file.path) : !item.elsewhere;
        (done ? plan.files : plan.changed_elsewhere).push(item.file);
        if (done) [plan.insertions, plan.deletions] = [plan.insertions + item.lines[0], plan.deletions + item.lines[1]];
      }
      plan.skipped.push(...changedSkipped(points, workdir).map((name) => path.join(workdir, name)));
    }
    return plan;
  }

  /** 1 つの作業場所の戻すファイル（いまの中身を控えて比べる。戻す先と同じ中身のファイルは入れない） */
  private async itemsIn(repo: SnapshotRepo, points: readonly SnapshotPoint[], allSpans: ReturnType<typeof workSpansOf>): Promise<PlanItem[]> {
    const spans = allSpans.filter((s) => s.workdir === repo.workdir);
    const now = (await repo.take()).tree;
    const changed = await Promise.all(spans.map(async (s) => (await repo.changes(s.from, s.to ?? now)).map((c) => c.path)));
    const targets = restoreTargets(spans, changed);
    const elsewhere = new Set((await repo.changes(baselineOf(points, spans, repo.workdir) ?? now, now)).map((c) => c.path));
    const items: PlanItem[] = [];
    for (const base of new Set(targets.values())) {
      const diff = new Map((await repo.changes(base, now)).map((c) => [c.path, c]));
      const lines = await repo.lineCounts(now, base);
      for (const [rel, to] of targets) {
        const c = diff.get(rel);
        if (to !== base || !c) continue;
        const change = c.before === null ? "added" : c.after === null ? "deleted" : "modified";
        items.push({ file: { path: path.join(repo.workdir, rel), name: toApiPath(rel), change }, rel, base, elsewhere: elsewhere.has(rel), lines: lines.get(rel) ?? [0, 0] });
      }
    }
    return items.sort((a, b) => a.rel.localeCompare(b.rel));
  }

  /** 選んだファイルを戻す（中身を戻す・作り直すは戻す先の木から書き、新しくできたものはゴミ箱へ） */
  private async apply(repo: SnapshotRepo, items: readonly PlanItem[], include: ReadonlySet<string>, projectId: number | null): Promise<void> {
    for (const item of items) {
      if (item.elsewhere && include.has(item.file.path) && item.file.change === "modified") await this.deps.trash.putCopy(item.file.path, { projectId, label: item.file.name });
    }
    for (const base of new Set(items.map((i) => i.base))) {
      await repo.checkout(
        base,
        items.filter((i) => i.base === base && i.file.change !== "added").map((i) => i.rel),
      );
    }
    for (const item of items.filter((i) => i.file.change === "added")) {
      await this.deps.trash.putPath(item.file.path, { projectId, label: item.file.name });
      await removeEmptyParents(repo.workdir, path.dirname(item.file.path));
    }
  }
}

/** ファイルを消して空になったフォルダを、作業場所の手前まで消す（AI がファイルと一緒に作ったフォルダを残さない） */
async function removeEmptyParents(workdir: string, dir: string): Promise<void> {
  for (let d = dir; d !== workdir && isInside(workdir, d); d = path.dirname(d)) {
    const ok = await fs.rmdir(d).then(
      () => true,
      () => false,
    );
    if (!ok) return;
  }
}
