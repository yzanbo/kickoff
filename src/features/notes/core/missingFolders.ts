// 守るフォルダが Kickoff の外（Finder など）で消えた・名前を変えられたのを見つけて知らせ、元のフォルダが戻る前に空のフォルダを作り直さないようにする。
// 知らせるかの決まりは missingFolderModel.ts、中にあるはずのものは登録した機能（FixedFolder の expected）が答える
import fs from "node:fs/promises";
import path from "node:path";
import { createSerial } from "@shared/foundation/serial";
import { FOLDER_MISSING } from "@shared/notes/api";
import type { BusEvent } from "@shared/foundation/contract";
import { areaOrNotes, NOTE_AREAS, type NoteArea } from "@shared/notes/areas";
import type { MissingNoteFolder } from "@shared/notes/types";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { Conflict } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import { isDirectory } from "@/foundation/core/system/paths";
import type { MissingFolderStore } from "./db/missingFolders";
import type { FixedFolder, FixedFolders } from "./fixedFolders";
import { nextMissing, type MissingMemo } from "./missingFolderModel";

interface MissingFoldersDeps {
  store: MissingFolderStore;
  fixed: Pick<FixedFolders, "of">;
  /** 置き場のフォルダ（使えない置き場なら null） */
  dirOf(project: Project, area: NoteArea): string | null;
  /** 知らせの出る・消えるが変わった */
  changed(project: Project, area: NoteArea): void;
}

/** いまの様子（memo が null なら消えていない。exists は、新しくできたものでもフォルダがあるか） */
interface MissingState {
  memo: MissingMemo | null;
  exists: boolean;
}

/** フォルダがあるか（読めないなど、ないとは言い切れないときは null） */
async function existsFor(dir: string): Promise<boolean | null> {
  return fs.stat(dir).then(
    () => true,
    (e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? false : null),
  );
}

export type MissingFolders = ReturnType<typeof createMissingFolders>;

export function createMissingFolders(d: MissingFoldersDeps) {
  // 見てから覚えるまでの間に、作り直した・閉じたことを古い見方で上書きしない
  const serial = createSerial<string>();
  const inTurn = <T>(project: Project, area: NoteArea, folder: string, work: () => Promise<T>) => serial(`${project.id}:${area}:${folder}`, work);

  /** 見直して、覚え直す（置き場そのものを読めないときは別の問題なので、何も決めずに null） */
  async function look(project: Project, area: NoteArea, folder: FixedFolder): Promise<MissingState | null> {
    const dir = d.dirOf(project, area);
    if (!folder.expected || dir === null || !(await isDirectory(dir))) return null;
    const exists = await existsFor(path.join(dir, folder.path));
    if (exists === null) return null;
    const before = d.store.get(project.id, area, folder.path);
    const back = exists && before !== null && (await Promise.all(before.lost.map((file) => existsFor(path.join(dir, file))))).includes(true);
    const memo = nextMissing(before, { exists, expected: await folder.expected(project, area), back });
    if (memo !== before) {
      d.store.set(project.id, area, folder.path, memo);
      d.changed(project, area);
    }
    return { memo, exists };
  }

  const folderOf = (area: NoteArea, folder: string) => d.fixed.of(area).find((f) => f.path === folder);

  return {
    /** 見直して、画面に知らせるもの（× で閉じたものは入れない） */
    async list(project: Project, area: NoteArea): Promise<MissingNoteFolder[]> {
      const found: MissingNoteFolder[] = [];
      for (const folder of d.fixed.of(area)) {
        const state = await inTurn(project, area, folder.path, () => look(project, area, folder));
        if (state?.memo && !state.memo.dismissed) found.push({ path: folder.path, label: folder.label, recreated: state.exists });
      }
      return found;
    },

    /** フォルダが消えたままで、新しくもできていないか（× で閉じたあとも。会議の録音が、確かめずに作ったことを知らせる） */
    async isGone(project: Project, area: NoteArea, path: string): Promise<boolean> {
      const folder = folderOf(area, path);
      const state = folder ? await inTurn(project, area, path, () => look(project, area, folder)) : null;
      return state?.memo != null && !state.exists;
    },

    /**
     * 中に新しく作る前に確かめる。元のフォルダが消えていれば（× で閉じたあとも）409 で断り、recreate なら新しいフォルダを作って、元のフォルダのことは忘れる
     * （断らずに作ると、元のフォルダを戻すときに同じ名前でぶつかるため）
     */
    async ensure(project: Project, area: NoteArea, path: string, recreate: boolean): Promise<void> {
      const folder = folderOf(area, path);
      if (!folder) return;
      await inTurn(project, area, path, async () => {
        const state = await look(project, area, folder);
        if (!state?.memo) return;
        if (!recreate) throw new Conflict(`元の「${folder.label}」のフォルダが見つかりません（Kickoff の外で消した・名前を変えた・動かしたため）。元の場所に戻してください。新しく作るときは、利用者が Kickoff の画面から作ります`, FOLDER_MISSING);
        await fs.mkdir(`${d.dirOf(project, area)}/${path}`, { recursive: true });
        d.store.set(project.id, area, path, null);
        d.changed(project, area);
      });
    },

    /** 知らせを × で閉じる（いま知らせていなければ何もしない） */
    async dismiss(project: Project, area: NoteArea, path: string): Promise<void> {
      const folder = folderOf(area, path);
      if (!folder) return;
      await inTurn(project, area, path, async () => {
        const state = await look(project, area, folder);
        if (!state?.memo || state.memo.dismissed) return;
        // 新しいフォルダができていれば「戻った」とみなすので、覚えも残さない
        d.store.set(project.id, area, path, state.exists ? null : { ...state.memo, dismissed: true });
        d.changed(project, area);
      });
    },
  };
}

/** ノートが変わるたびと、起動したときに見直す（Finder で消されたことは、ノートのフォルダの見張りの知らせで分かる） */
export function watchMissingFolders(d: { missing: Pick<MissingFolders, "list">; projects: Pick<ProjectStore, "get" | "list">; subscribe(fn: (e: BusEvent) => void): () => void; log: Log }) {
  let closed = false;
  const look = (project: Project, area: NoteArea) =>
    void d.missing.list(project, area).catch((e: unknown) => {
      // 止めたあとは DB が閉じている
      if (!closed) d.log.warn("見つからないフォルダを確かめられませんでした", e);
    });
  const unsubscribe = d.subscribe((e) => {
    const project = e.type === "notes" ? d.projects.get(e.project_id) : undefined;
    if (e.type === "notes" && project) look(project, areaOrNotes(e.area));
  });
  return {
    start(): void {
      for (const project of d.projects.list()) for (const area of NOTE_AREAS) look(project, area);
    },
    stop(): void {
      closed = true;
      unsubscribe();
    },
  };
}
