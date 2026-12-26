// DB の控えの類いを消すところ: いま消せない理由・消すもの・失うもの。どれも、一覧に出すときと消す直前に同じ関数で見る
import fs from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import type { StorageListing, StorageRemoveOutcome } from "@/features/storage/core/index";
import { errorMessage } from "@shared/foundation/errors";
import type { StorageCheckNote } from "@shared/storage/types";
import { lastBackupAt } from "@/foundation/core/db/backup";
import { asidePlaces, asideTimeOf, folderMoveBackups, formerBackups, restoredCopy, updateBackups, type AsidePlaces, type BackupPlaces } from "./places";

export interface BackupRemovalDeps extends BackupPlaces {
  /** 控えに戻したあとのファイルの直しがまだなら、その ID（よけたものの名前に付く。済んでいれば null） */
  fixing(): string | null;
  /** 最後に控えに戻した・新しく始めたときの ID（なければ null） */
  replacedId(): string | null;
  /** 引っ越しを続ける・戻すのにまだ要る控えのフォルダ（all = 分からないので、どれも消さない） */
  neededMoveBackups(): readonly string[] | "all";
  /** 消した場所を「控えに戻しました」の知らせから外す */
  forget(roots: readonly string[]): void;
}

/** ID のない件の名前（よけたものの ID は日時なので重ならない） */
export const RESTORED_COPY = "restored-copy";
export const FORMER_BACKUPS = "former-backups";

const REPAIRING = "控えに戻したあとの直しが済むまで消せません（Kickoff を起動するたびに続けます）";

/** 1 件の、いま消すものと残すもの */
export interface RemovalPlan {
  files: string[];
  /** 残すものがあるときの理由（files が空なら、1 つも消せない） */
  kept: string | null;
}

/** 一覧の行に出す理由（1 つも消せなければ選べなくし、一部だけ残すなら行に添える） */
export const rowOfPlan = ({ files, kept }: RemovalPlan): Pick<StorageListing["items"][number], "blocked"> & { fact: string[] } =>
  files.length === 0 ? { blocked: kept, fact: [] } : { blocked: null, fact: kept === null ? [] : [kept] };

const warnings = (texts: readonly string[]): StorageCheckNote[] => [...new Set(texts)].map((text) => ({ tone: "warning", text, items: [] }));

async function removeFiles({ files, kept }: RemovalPlan, onPurging: () => void): Promise<StorageRemoveOutcome> {
  if (files.length === 0) return kept === null ? { kind: "gone" } : { kind: "kept", reason: kept };
  onPurging();
  let failed = 0;
  for (const file of files) {
    // 1 つ消せなくても、ほかは消す
    await rm(file, { recursive: true, force: true }).catch((e: unknown) => {
      failed++;
      console.warn(`[dbBackup] ${file} を消せませんでした: ${errorMessage(e)}`);
    });
  }
  if (failed > 0) return { kind: "kept", reason: "一部のファイルを消せませんでした（書き込みの許可を確かめて、もう一度試してください）", partly: "stopped" };
  return kept === null ? { kind: "purged" } : { kind: "purged", note: kept };
}

const modifiedAt = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;

/** 更新前の写し: 更新のあとに取った毎日の控えがない間は消せない（壊れたときに戻す先が、これだけのため）。書きかけの写しは、いつでも消せる */
export function updatePlan(deps: BackupPlaces, id: string): RemovalPlan {
  const { copy, unfinished } = updateBackups(deps);
  const file = [copy, ...unfinished].find((f) => f !== null && path.basename(f) === id) ?? null;
  if (file === null) return { files: [], kept: null };
  const last = lastBackupAt(deps.dataDir, deps.databaseId, deps.now());
  if (file === copy && (last === null || last <= modifiedAt(file))) return { files: [], kept: "更新のあとの毎日の控えがまだないので消せません（控えは 1 日 1 回取ります）" };
  return { files: [file], kept: null };
}

export function updateNotes(deps: Pick<BackupRemovalDeps, keyof BackupPlaces | "replacedId">, ids: readonly string[]): StorageCheckNote[] {
  const { copy } = updateBackups(deps);
  if (copy === null || !ids.includes(path.basename(copy))) return [];
  const replaced = deps.replacedId();
  const swappedAfter = replaced !== null && (asideTimeOf(replaced)?.getTime() ?? 0) > modifiedAt(copy);
  return warnings(["更新前の Kickoff には戻せなくなります。", ...(swappedAfter ? ["写したあとで控えに戻したか新しく始めたので、いまのデータにない会話が入っていることがあります。"] : [])]);
}

export const removeUpdate = (deps: BackupPlaces, id: string, onPurging: () => void): Promise<StorageRemoveOutcome> => removeFiles(updatePlan(deps, id), onPurging);

/** 直しが触るフォルダは、済むまで残す。DB のファイルは、起動できたあとは使わないので消せる */
export const asidePlan = ({ id, database, folders }: AsidePlaces, fixing: string | null): RemovalPlan =>
  id === fixing && folders.length > 0 ? { files: database, kept: `ゴミ箱・添付などのファイルは、${REPAIRING}` } : { files: [...database, ...folders], kept: null };

function replacedPlan(deps: BackupRemovalDeps, id: string): RemovalPlan {
  if (id === RESTORED_COPY) return { files: [restoredCopy(deps)].flatMap((f) => f ?? []), kept: null };
  if (id === FORMER_BACKUPS) return { files: formerBackups(deps), kept: null };
  const one = asidePlaces(deps).find((p) => p.id === id);
  return one ? asidePlan(one, deps.fixing()) : { files: [], kept: null };
}

export function replacedNotes(deps: BackupRemovalDeps, ids: readonly string[]): StorageCheckNote[] {
  const fixing = deps.fixing();
  const aside = asidePlaces(deps).flatMap((one) => {
    if (!ids.includes(one.id)) return [];
    const { files } = asidePlan(one, fixing);
    const folders = one.folders.some((f) => files.includes(f));
    if (one.database.length === 0) return folders ? ["別に残したゴミ箱のもの・添付などを、ここから取り出すことはできなくなります。"] : [];
    return ["失われた会話を、ここから取り出すことはできなくなります。", ...(folders ? ["別に残したゴミ箱のもの・添付なども消えます。"] : [])];
  });
  return warnings([
    ...aside,
    ...(ids.includes(RESTORED_COPY) ? ["戻した控えを、更新前の Kickoff で開けなくなります。"] : []),
    ...(ids.includes(FORMER_BACKUPS) ? ["前のデータベースに戻せなくなります。"] : []),
  ]);
}

export async function removeReplaced(deps: BackupRemovalDeps, id: string, onPurging: () => void): Promise<StorageRemoveOutcome> {
  const plan = replacedPlan(deps, id);
  try {
    return await removeFiles(plan, onPurging);
  } finally {
    // 途中で消せなくなっても、もうない場所は知らせから外す
    deps.forget(plan.files.filter((file) => !fs.existsSync(file)));
  }
}

type MoveDeps = Pick<BackupRemovalDeps, keyof BackupPlaces | "neededMoveBackups">;

/** 引っ越しの控え: まだ要る回の分は残す */
export function folderMovePlan(deps: MoveDeps): RemovalPlan {
  const all = folderMoveBackups(deps);
  const needed = deps.neededMoveBackups();
  if (needed === "all") return { files: [], kept: all.length === 0 ? null : "引っ越しの様子を確かめられないので消せません" };
  // 控えの名前は取った日時なので、保存先の書き方（リンクなど）が違っても名前で見分けられる
  const names = new Set(needed.map((dir) => path.basename(dir)));
  const files = all.filter((dir) => !names.has(path.basename(dir)));
  const left = all.length - files.length;
  if (left === 0) return { files, kept: null };
  return { files, kept: `${files.length === 0 ? "" : `${left} 回分は、`}引っ越しが済むまで消せません（続けるか、戻すときに使います）` };
}

export const folderMoveNotes = (): StorageCheckNote[] => warnings(["引っ越す前のデータベースとノートの文を、ここから取り出すことはできなくなります。"]);
export const removeFolderMove = (deps: MoveDeps, onPurging: () => void): Promise<StorageRemoveOutcome> => removeFiles(folderMovePlan(deps), onPurging);
