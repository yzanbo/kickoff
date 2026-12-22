// まだ表示していないコードのタブの、残っている書きかけ（控え）。タブは表に出すまでファイルを読み込まず、未保存の登録簿に載らないので、
// タブの「●」と閉じる前の確かめは、控えも見る
import { stampOf } from "@shared/foundation/leave";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { registerUnsaved, unsavedEntries, type SaveResult } from "@/foundation/ui/document/unsaved";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { baseName } from "@/foundation/ui/lib/format";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { workplaceKey, type WorkplaceRef } from "@/foundation/ui/workplace/workplace";
import { filesApi } from "./api";
import { fileDocKey, fileDraftOf } from "./fileDrafts";

interface DraftTab {
  path: string;
  staged?: boolean;
  line?: number;
  edit?: boolean;
}

/** タブのファイルの控えの設定（差分のタブと、控えを残さないファイルは undefined） */
export const storedDraftOf = (root: string, tab: DraftTab) =>
  tab.staged !== undefined && tab.line === undefined && !tab.edit ? undefined : fileDraftOf(tab.path)?.(fileDocKey(root, tab.path));

/**
 * 閉じる前の確かめの間だけ、控えを未保存の登録簿に出す（at はタブの置き場所）。保存は、ファイルを開かずに控えの文を書く（ほかで変わっていれば失敗を知らせる）。
 * もう表示したタブ（登録簿に載っている）と、控えのないタブでは何もしない。やめるときは返り値を呼ぶ
 */
export function registerStoredDraft(place: WorkplaceRef, tab: DraftTab, at: string): () => void {
  const root = workplaceKey(place);
  const setting = storedDraftOf(root, tab);
  if (!setting || readSetting(setting) === null || unsavedEntries().some((e) => e.tab === at)) return () => {};
  const save = async (): Promise<SaveResult> => {
    const draft = readSetting(setting);
    if (draft === null) return { ok: true, hash: null };
    try {
      const { hash } = await filesApi("PUT /api/projects/:projectId/file", { ...workdirInput(place), body: { path: tab.path, content: draft.text, base_hash: draft.hash } });
      // 書いている間に、ほかの所で書き足した控えは消さない
      if (readSetting(setting)?.text === draft.text) writeSetting(setting, null);
      return { ok: true, hash };
    } catch (e) {
      reportFailure(`「${baseName(tab.path)}」を保存できませんでした。タブを開いて確かめてください`)(e);
      return { ok: false };
    }
  };
  return registerUnsaved({
    key: fileDocKey(root, tab.path),
    surface: "files",
    title: baseName(tab.path),
    dirty: () => readSetting(setting) !== null,
    save,
    discard: () => {
      const draft = readSetting(setting);
      writeSetting(setting, null);
      return () => void writeSetting(setting, draft);
    },
    stamp: () => stampOf(readSetting(setting)?.text ?? ""),
    step: "body",
    exit: "ask",
    kept: () => true,
    tab: at,
    file: { root, path: tab.path },
  });
}
