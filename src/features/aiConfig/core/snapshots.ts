// AI の設定の保存前・削除前の写し（保存先 file-snapshots/ai-config/。AI の砂場から読めない場所）
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { AiConfigScope, AiConfigSnapshotContent, AiConfigSnapshotMeta } from "@shared/aiConfig/types";
import type { Clock } from "@/foundation/core/clock";
import { NotFound } from "@/foundation/core/errors";
import type { DeletedSnapshotInfo } from "./scanTypes";
import {
  collectDirSnapshot,
  snapshotKeyHash,
  type RememberedLink,
  type StoredDirSnapshot,
  type StoredEntryMeta,
} from "./snapshotHelpers";

/** 1 ファイルあたり残す通常の保存写しの最大件数（初めの中身・削除時の 1 件は別枠） */
export const MAX_SAVED_SNAPSHOTS = 20;
/** 写しと削除リンクの記憶を残す日数（ミリ秒） */
export const SNAPSHOT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class AiConfigSnapshotStore {
  private readonly root: string;
  private readonly entriesDir: string;
  private readonly linksFile: string;

  constructor(dataDir: string, private readonly clock: Clock) {
    this.root = path.join(dataDir, "file-snapshots", "ai-config");
    this.entriesDir = path.join(this.root, "entries");
    this.linksFile = path.join(this.root, "links.json");
  }

  private entryDir(realPath: string): string {
    return path.join(this.entriesDir, snapshotKeyHash(realPath));
  }

  private readMeta(dir: string): StoredEntryMeta | null {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) as StoredEntryMeta;
    } catch {
      return null;
    }
  }

  private async writeMeta(dir: string, meta: StoredEntryMeta): Promise<void> {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf8");
  }

  private readLinks(): Record<string, RememberedLink> {
    try {
      return JSON.parse(fs.readFileSync(this.linksFile, "utf8")) as Record<string, RememberedLink>;
    } catch {
      return {};
    }
  }

  private async writeLinks(links: Record<string, RememberedLink>): Promise<void> {
    await fsp.mkdir(this.root, { recursive: true });
    await fsp.writeFile(this.linksFile, JSON.stringify(links, null, 2), "utf8");
  }

  /** 実体パスの有効な写しが 1 件以上あるか（同期で一覧組み立てから呼ぶ） */
  hasSnapshot(realPath: string): boolean {
    return this.list(realPath).length > 0;
  }

  /** 消したリンクの記録を返す（期限切れなら null） */
  rememberedLinkRecord(linkAbsPath: string): RememberedLink | null {
    const rec = this.readLinks()[linkAbsPath];
    if (!rec) return null;
    return this.clock.now() - rec.deletedAt > SNAPSHOT_TTL_MS ? null : rec;
  }

  /** 消したリンクの行き先を覚えていれば返す（期限切れなら null） */
  rememberedLink(linkAbsPath: string): string | null {
    return this.rememberedLinkRecord(linkAbsPath)?.target ?? null;
  }

  /** 消したリンクの行き先を 30 日覚える */
  async rememberDeletedLink(linkAbsPath: string, target: string, logicalPath: string, scope: AiConfigScope): Promise<void> {
    const links = this.readLinks();
    links[linkAbsPath] = { linkAbsPath, target, logicalPath, scope, deletedAt: this.clock.now() };
    await this.writeLinks(links);
  }

  /** リンクを作り直したら記憶を消す */
  async forgetDeletedLink(linkAbsPath: string): Promise<void> {
    const links = this.readLinks();
    if (!links[linkAbsPath]) return;
    delete links[linkAbsPath];
    await this.writeLinks(links);
  }

  /** すべてのプロジェクトの分で削除済み（写しあり・または記憶リンクあり）の項目一覧 */
  deletedUserEntries(): DeletedSnapshotInfo[] {
    const out: DeletedSnapshotInfo[] = [];
    const seen = new Set<string>();
    const now = this.clock.now();
    try {
      for (const name of fs.readdirSync(this.entriesDir)) {
        const meta = this.readMeta(path.join(this.entriesDir, name));
        if (!meta || meta.scope !== "user" || !meta.deleted) continue;
        if (now - Date.parse(meta.deleted.saved_at) > SNAPSHOT_TTL_MS) continue;
        seen.add(meta.logicalPath);
        out.push({ logicalPath: meta.logicalPath, realPath: meta.realPath, isLink: false, linkTarget: null });
      }
    } catch {
      // まだ写し置き場がない
    }
    for (const rec of Object.values(this.readLinks())) {
      if (rec.scope !== "user" || now - rec.deletedAt > SNAPSHOT_TTL_MS || seen.has(rec.logicalPath)) continue;
      out.push({ logicalPath: rec.logicalPath, realPath: rec.linkAbsPath, isLink: true, linkTarget: rec.target });
    }
    return out;
  }

  /** 保存・削除の前に写しを 1 件残す（初回なら initial も別に残す） */
  async recordFile(args: { realPath: string; logicalPath: string; scope: AiConfigScope; content: string; deleted?: boolean }): Promise<AiConfigSnapshotMeta> {
    const dir = this.entryDir(args.realPath);
    await fsp.mkdir(dir, { recursive: true });
    const meta: StoredEntryMeta = this.readMeta(dir) ?? {
      realPath: args.realPath, logicalPath: args.logicalPath, scope: args.scope, initial: null, saved: [], deleted: null,
    };
    meta.logicalPath = args.logicalPath;
    meta.scope = args.scope;
    const nowIso = this.clock.iso();
    const size = Buffer.byteLength(args.content, "utf8");

    if (!meta.initial && !args.deleted) {
      const initId = `init-${this.clock.now()}-${crypto.randomBytes(3).toString("hex")}`;
      await fsp.writeFile(path.join(dir, `${initId}.content`), args.content, "utf8");
      meta.initial = { id: initId, saved_at: nowIso, initial: true, deleted: false, size, dir_files: null, unrestorable_files: [] };
      await this.writeMeta(dir, meta);
      return meta.initial;
    }

    const id = `${args.deleted ? "del" : "snap"}-${this.clock.now()}-${crypto.randomBytes(3).toString("hex")}`;
    await fsp.writeFile(path.join(dir, `${id}.content`), args.content, "utf8");
    const snap: AiConfigSnapshotMeta = {
      id, saved_at: nowIso, initial: false, deleted: args.deleted === true, size, dir_files: null, unrestorable_files: [],
    };
    if (args.deleted) {
      if (meta.deleted) await fsp.unlink(path.join(dir, `${meta.deleted.id}.content`)).catch(() => {});
      meta.deleted = snap;
    } else {
      meta.saved.unshift(snap);
      await this.pruneEntry(dir, meta);
    }
    await this.writeMeta(dir, meta);
    return snap;
  }

  /** フォルダごと消すときの写し（1MB 超・バイナリは名前と大きさだけ記録） */
  async recordDirectoryDelete(args: { realPath: string; logicalPath: string; scope: AiConfigScope }): Promise<AiConfigSnapshotMeta> {
    const payload = await collectDirSnapshot(args.realPath);
    const dir = this.entryDir(args.realPath);
    await fsp.mkdir(dir, { recursive: true });
    const meta: StoredEntryMeta = this.readMeta(dir) ?? {
      realPath: args.realPath, logicalPath: args.logicalPath, scope: args.scope, initial: null, saved: [], deleted: null,
    };
    const id = `dir-${this.clock.now()}-${crypto.randomBytes(3).toString("hex")}`;
    const raw = JSON.stringify(payload);
    await fsp.writeFile(path.join(dir, `${id}.dir.json`), raw, "utf8");
    const snap: AiConfigSnapshotMeta = {
      id, saved_at: this.clock.iso(), initial: false, deleted: true, size: Buffer.byteLength(raw, "utf8"),
      dir_files: payload.files.length, unrestorable_files: payload.unrestorable,
    };
    meta.deleted = snap;
    await this.writeMeta(dir, meta);
    return snap;
  }

  /** ファイル 1 件の有効な写し一覧を返す（新しい順。30 日超過分は cleanup 前でも除外） */
  list(realPath: string): AiConfigSnapshotMeta[] {
    const meta = this.readMeta(this.entryDir(realPath));
    if (!meta) return [];
    const cutoff = this.clock.now() - SNAPSHOT_TTL_MS;
    if (!fs.existsSync(meta.realPath)) {
      const latestTs = Math.max(
        meta.deleted ? Date.parse(meta.deleted.saved_at) : 0,
        meta.saved[0] ? Date.parse(meta.saved[0].saved_at) : 0,
        meta.initial ? Date.parse(meta.initial.saved_at) : 0,
      );
      if (latestTs > 0 && latestTs < cutoff) return [];
    }
    const deleted = meta.deleted && Date.parse(meta.deleted.saved_at) >= cutoff ? [meta.deleted] : [];
    const saved = meta.saved.filter((s) => Date.parse(s.saved_at) >= cutoff);
    return [...deleted, ...saved, ...(meta.initial ? [meta.initial] : [])];
  }

  /** 写しの中身を読む */
  async read(realPath: string, id: string): Promise<AiConfigSnapshotContent> {
    const dir = this.entryDir(realPath);
    const hit = this.list(realPath).find((s) => s.id === id);
    if (!hit) throw new NotFound("前の中身が見つかりません");
    if (hit.dir_files !== null) {
      const parsed = JSON.parse(await fsp.readFile(path.join(dir, `${hit.id}.dir.json`), "utf8")) as StoredDirSnapshot;
      return { meta: hit, content: parsed.files.map((f) => `--- ${f.rel} ---\n${f.content}`).join("\n\n") };
    }
    return { meta: hit, content: await fsp.readFile(path.join(dir, `${hit.id}.content`), "utf8") };
  }

  /** フォルダ削除の写しをファイル一覧として読む（復元用。list にある ID のみ受け付ける） */
  async readDirSnapshot(realPath: string, id: string): Promise<StoredDirSnapshot | null> {
    const hit = this.list(realPath).find((s) => s.id === id && s.dir_files !== null);
    if (!hit) return null;
    try {
      return JSON.parse(await fsp.readFile(path.join(this.entryDir(realPath), `${hit.id}.dir.json`), "utf8")) as StoredDirSnapshot;
    } catch {
      return null;
    }
  }

  private async pruneEntry(dir: string, meta: StoredEntryMeta): Promise<void> {
    const cutoff = this.clock.now() - SNAPSHOT_TTL_MS;
    const kept: AiConfigSnapshotMeta[] = [];
    for (const s of meta.saved) {
      if (kept.length < MAX_SAVED_SNAPSHOTS && Date.parse(s.saved_at) >= cutoff) kept.push(s);
      else await fsp.unlink(path.join(dir, `${s.id}.content`)).catch(() => {});
    }
    meta.saved = kept;
  }

  /** 起動時の片付け: 30 日過ぎた写し・存在しなくなったファイルの写し一式・30 日過ぎたリンク記憶を消す */
  async cleanup(): Promise<void> {
    const now = this.clock.now();
    const cutoff = now - SNAPSHOT_TTL_MS;
    try {
      for (const name of await fsp.readdir(this.entriesDir)) {
        const dir = path.join(this.entriesDir, name);
        const meta = this.readMeta(dir);
        if (!meta) continue;
        if (!fs.existsSync(meta.realPath)) {
          const latestTs = Math.max(
            meta.deleted ? Date.parse(meta.deleted.saved_at) : 0,
            meta.saved[0] ? Date.parse(meta.saved[0].saved_at) : 0,
            meta.initial ? Date.parse(meta.initial.saved_at) : 0,
          );
          if (latestTs > 0 && latestTs < cutoff) {
            await fsp.rm(dir, { recursive: true, force: true });
            continue;
          }
        }
        await this.pruneEntry(dir, meta);
        if (meta.deleted && Date.parse(meta.deleted.saved_at) < cutoff) {
          await fsp.unlink(path.join(dir, `${meta.deleted.id}.content`)).catch(() => {});
          await fsp.unlink(path.join(dir, `${meta.deleted.id}.dir.json`)).catch(() => {});
          meta.deleted = null;
        }
        await this.writeMeta(dir, meta);
      }
    } catch {
      // まだフォルダがない
    }
    const links = this.readLinks();
    let changed = false;
    for (const [k, rec] of Object.entries(links)) {
      if (now - rec.deletedAt > SNAPSHOT_TTL_MS) {
        delete links[k];
        changed = true;
      }
    }
    if (changed) await this.writeLinks(links);
  }
}
