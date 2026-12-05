// プロジェクトのアイコンの手順（画像の保存・外す・読む、文字と種類の変更の確かめ）。HTTP を知らない（ルートは routes.ts）
import type { IconCrop, ProjectIconInfo } from "@shared/projects/icon";
import type { Project, ProjectPatch } from "@shared/projects/types";
import { isUserProject } from "@shared/projects/kinds";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { tx } from "@/foundation/core/db/tx";
import type { ProjectIconStore, StoredProjectIcon } from "./db/projectIcons";
import type { DatabaseSync } from "node:sqlite";
import type { ProjectStore } from "./db/projects";

/** 手順が使うもの（service の ProjectsCtx の一部） */
interface IconCtx {
  db: DatabaseSync;
  projects: ProjectStore;
}

/** 印の PNG と元の画像の大きさの上限（バイト。画面が 128px の PNG・長い辺 1024px の WebP に描き直して送るので、ふつうはずっと小さい） */
const IMAGE_MAX_BYTES = 1024 * 1024;
const SOURCE_MAX_BYTES = 8 * 1024 * 1024;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const startsWith = (data: Uint8Array, bytes: readonly number[], at = 0) => bytes.every((b, i) => data[at + i] === b);
const isPng = (data: Uint8Array) => startsWith(data, PNG_MAGIC);
// WebP は "RIFF" ＋ 4 バイトの長さ ＋ "WEBP"
const isWebp = (data: Uint8Array) => startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8);

/** 共通のアイコンは変えさせない（共通は名前・色と同じく Kickoff が決める） */
function requireIconEditable(project: Project) {
  if (!isUserProject(project)) throw new Conflict("Kickoff が用意したプロジェクトなので、アイコンは変えられません");
}

/** 送られた画像を確かめる（印は PNG、元の画像は WebP。どちらも画面が描き直したもの。SVG の仕掛けや GIF の動きはここまでに消えている） */
export function checkedIcon(image: Uint8Array, source: Uint8Array, crop: IconCrop): StoredProjectIcon {
  if (image.byteLength > IMAGE_MAX_BYTES || !isPng(image)) throw new Invalid("アイコンの画像の形が違います（PNG で 1 MB まで）");
  if (source.byteLength > SOURCE_MAX_BYTES || !isWebp(source)) throw new Invalid("元の画像の形が違います（WebP で 8 MB まで）");
  return { image, source, crop };
}

/** 画像を保存して、アイコンを画像にする（保存した時刻が画面の覚えの目印になる） */
export function saveProjectIcon(ctx: IconCtx, icons: ProjectIconStore, project: Project, icon: StoredProjectIcon): Project {
  requireIconEditable(project);
  return tx(ctx.db, () => {
    icons.put(project.id, icon);
    return ctx.projects.update(project.id, { icon_kind: "image", icon_image_at: new Date().toISOString() });
  });
}

/** 画像を外す（画像のアイコンだったなら頭文字に戻す。文字は残す） */
export function removeProjectIcon(ctx: IconCtx, icons: ProjectIconStore, project: Project): Project {
  requireIconEditable(project);
  return tx(ctx.db, () => {
    icons.remove(project.id);
    return ctx.projects.update(project.id, { icon_image_at: null, ...(project.icon_kind === "image" ? { icon_kind: null } : {}) });
  });
}

/** 保存した画像と保存した時刻（なければ 404） */
function findIcon(icons: ProjectIconStore, project: Project): { icon: StoredProjectIcon; at: string } {
  const at = project.icon_image_at;
  const icon = at === null ? undefined : icons.get(project.id);
  if (!icon || at === null) throw new NotFound("アイコンの画像がありません");
  return { icon, at };
}

/** 保存した画像（なければ 404） */
export const storedIcon = (icons: ProjectIconStore, project: Project): StoredProjectIcon => findIcon(icons, project).icon;

/** 範囲を選び直すダイアログに渡すもの */
export function iconInfo(icons: ProjectIconStore, project: Project): ProjectIconInfo {
  const { icon, at } = findIcon(icons, project);
  return { crop: icon.crop, image_at: at };
}

/** PATCH の種類と文字の組み合わせの確かめ（文字のないまま文字に・画像のないまま画像にしない。変えたあとの値で見る） */
export function requireIconPatchUsable(project: Project, patch: ProjectPatch) {
  // 共通は requirePatchable が先に断る（アイコンの項目は COMMON_PATCH_KEYS の外）
  if (patch.icon_kind === undefined && patch.icon_text === undefined) return;
  const kind = patch.icon_kind === undefined ? project.icon_kind : patch.icon_kind;
  const text = patch.icon_text === undefined ? project.icon_text : patch.icon_text;
  if (kind === "text" && text === null) throw new Invalid("アイコンの文字を入れてください");
  if (kind === "image" && project.icon_image_at === null) throw new Invalid("アイコンの画像を選んでください");
}
