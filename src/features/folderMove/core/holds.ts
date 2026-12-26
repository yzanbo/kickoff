// 引っ越しが済んでいないプロジェクトを止める理由（tasks・notes・meetingRecording の登録先に渡す）。止めないと、いまの名前のフォルダが別にできて、次の引っ越しでぶつかる
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { areaDirDecided, type createNoteDirs, type NoteFolderHold } from "@/features/notes/core/index";
import { areTextsWaiting, readMark, settleAt, settledRoots } from "./marks";
import type { FolderMoveRun } from "./run";
import { hasOldTraces, hasRecords } from "./tops";
import { unitKeyOf } from "./units";

const AREAS = Object.keys(MOVED_ROOTS) as MovedArea[];

const oldNames = (area: MovedArea): string[] => MOVED_ROOTS[area].map((r) => r.from);

/** 続ける・戻すのにまだ要る控え（記録を読めなければ、どれが要るか分からない） */
export function neededBackups({ record, failed }: Pick<FolderMoveRun, "record" | "failed">): readonly string[] | "all" {
  if (record === null) return failed === null ? [] : "all";
  return Object.values(record.record.units).flatMap(({ phase, starts, backup }) => (backup !== null && (phase === "moving" || phase === "undoing" || (phase === "moved" && starts > 0)) ? [backup] : []));
}

interface MoveHoldsDeps {
  db: DatabaseSync;
  /** 起動のときの引っ越しの結果 */
  run: FolderMoveRun;
  dirs: Pick<ReturnType<typeof createNoteDirs>, "dirOf" | "hiddenDirOf">;
  projectOf(id: number): Project | undefined;
  now(): string;
}

/** 止める理由（retry = 起動し直せば、もう一度試す） */
interface Waiting {
  reason: string;
  retry: boolean;
}

/** 置き場のすぐ下の名前（書き方の違いで守りをすり抜けないように、macOS と同じく大文字・小文字と濁点の書き方を区別しない） */
const keyOf = (name: string): string => name.normalize("NFC").toLowerCase();
const topOf = (file: string): string => keyOf(path.posix.normalize(file).split("/")[0]);

export function createMoveHolds(d: MoveHoldsDeps) {
  /** 誰も済ませていない置き場のすぐ下にある古い名前のフォルダと、ノートのフォルダの様子（読めないなら null）。フォルダをまだ決めていなければ、これから決まる場所を見る */
  const look = (project: Project): { old: string[]; root: boolean; empty: boolean } | null => {
    const closed = settledRoots(d.db);
    const found: string[] = [];
    let [root, empty] = [true, true];
    for (const area of AREAS) {
      const dir = area === "notes" ? d.dirs.dirOf(project) : d.dirs.hiddenDirOf(project);
      try {
        const names = fs.readdirSync(dir).map((n) => n.normalize("NFC"));
        if (!closed.has(unitKeyOf(dir))) found.push(...oldNames(area).filter((n) => names.includes(n)));
        if (area === "notes") empty = !MOVED_ROOTS[area].some((r) => names.includes(r.from) || names.includes(r.to));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") return null;
        if (area === "notes") root = false;
      }
    }
    return { old: [...new Set(found)], root, empty };
  };

  /** 済んでいなければ、その理由（済んでいれば null） */
  const waitingOf = (projectId: number): Waiting | null => {
    const project = d.projectOf(projectId);
    if (!project) return null;
    const key = unitKeyOf(d.dirs.dirOf(project));
    // AI に見せないノートのフォルダは、まだ決めていなければ、決めたあとで見る
    const roots = areaDirDecided(project, "ai_hidden") ? [key, unitKeyOf(d.dirs.hiddenDirOf(project))] : [key];
    const mark = readMark(d.db, projectId);
    if (mark && roots.every((root) => mark.dirs.includes(root))) return null;
    if (d.run.failed !== null) return { reason: d.run.failed, retry: true };
    // 同じフォルダを使うほかのプロジェクトが止まっていれば、こちらも止める（新しい名前のフォルダができると、見つからないものを見つかったと取り違える）。
    // 前にほかのフォルダで済ませていれば、起動のときの自分の結果は使わない（起動のあとで、またほかへ変えることがある）
    const unit = d.run.units.find((u) => u.state !== "done" && (u.key === key || (!mark && u.project_ids.includes(projectId))));
    if (unit) return { reason: unit.reason ?? "", retry: unit.state !== "outside" };
    const phase = d.run.record?.unit(key)?.phase;
    if (phase === "moving" || phase === "undoing") return { reason: "このノートのフォルダは、引っ越しの途中です", retry: true };
    // 起動のあとで作った・ノートのフォルダを決めた・変えたプロジェクト
    const at = look(project);
    if (!at) return null;
    if (at.old.length > 0) return { reason: `前の名前のフォルダ「${at.old.join("」「")}」があります`, retry: true };
    if (!at.root) {
      if (mark) return null;
      // 記録があるのにフォルダごとなければ、見失っている。記録もなければ、まだ何も作っていないだけなので、止めも済ませもしない
      return hasOldTraces(d.db, { projectIds: [projectId], common: isCommonProject(project) }) ? { reason: `ノートのフォルダが見つかりません: ${d.dirs.dirOf(project)}`, retry: true } : null;
    }
    // タスクや録音の記録があるのに空なら、あとから前のノートを写し入れるかもしれないので、止めずに、覚えもしない
    if (at.empty && hasRecords(d.db, project)) return null;
    // 動かすものがなければ、ここで済んだことにする（フォルダをまだ決めていなければ、決めてから）
    if (areaDirDecided(project, "notes")) settleAt(d.db, projectId, { key, roots, now: d.now(), empty: at.empty, textsDone: !areTextsWaiting(d.db, key, d.run.record?.unit(key) !== undefined), moved: false });
    return null;
  };

  const reasonOf = (projectId: number): string | null => {
    const waiting = waitingOf(projectId);
    return waiting && `フォルダの引っ越しが済んでいないので、いまは使えません（${waiting.reason}）${waiting.retry ? "。Kickoff を起動し直すと、もう一度試します" : ""}`;
  };

  return {
    reasonOf,
    notes: {
      pending: (project) => waitingOf(project.id) !== null,
      /** 古い名前のフォルダとその中を、動かさせない（動かすと、記録が付いていかず、次の引っ越しの手順ともずれる） */
      refusalOf: (project, area, file) => (MOVED_ROOTS[area].some((r) => keyOf(r.from) === topOf(file)) ? reasonOf(project.id) : null),
      /** 新しい名前のフォルダの中へ、先に作らせない・入れさせない（次の引っ越しで、名前がぶつかる） */
      refusalOfTarget: (project, area, file) => (MOVED_ROOTS[area].some((r) => keyOf(r.to) === topOf(file)) ? reasonOf(project.id) : null),
    } satisfies NoteFolderHold,
  };
}
