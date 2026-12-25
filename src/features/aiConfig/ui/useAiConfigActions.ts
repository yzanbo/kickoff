// AI の設定タブのファイル作成・削除・前の中身と復元の操作フック
import { useRef, useState } from "react";
import type {
  AiConfigEntry,
  AiConfigFileContent,
  AiConfigFormat,
  AiConfigScope,
  AiConfigSnapshotContent,
  AiConfigSnapshotMeta,
} from "@shared/aiConfig/types";
import { errorMessage } from "@shared/foundation/errors";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { confirm, prompt } from "@/foundation/ui/kit/ask";
import { deleteConfirmCopy } from "./aiConfigModel";
import { aiConfigApi } from "./api";

export function useAiConfigActions(args: {
  projectId: number;
  worktree: string | null;
  /** 作業場所を替えた回数（待つ間に替わったら、前の作業場所の答えを使わない。行って戻っても見分ける） */
  moves: number;
  /** ファイルを開くたびに増える番号（待つ間に増えたら、前のファイルの答えを見せない） */
  opens: () => number;
  /** 書きかけを離れてよいか聞いている途中か */
  leaving: () => boolean;
  file: AiConfigFileContent | null;
  loadList: () => Promise<void>;
  openPath: (filePath: string, line?: number, opts?: { skipConfirm?: boolean }) => Promise<void>;
  onError: (msg: string | null) => void;
  onClearedFile: () => void;
  /** 消したファイルを選ぶ（書きかけを離れるのをやめたら false） */
  onSelectDeleted: (filePath: string) => Promise<boolean>;
}) {
  const [snapshots, setSnapshots] = useState<AiConfigSnapshotMeta[]>([]);
  const [activeSnapshot, setActiveSnapshot] = useState<AiConfigSnapshotContent | null>(null);
  const [deletedTarget, setDeletedTarget] = useState<{ path: string; format: AiConfigFormat; scope: AiConfigScope } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const latest = useLatest(args);
  /** 前の中身の頼みの番号（続けて選んだら、最後に選んだものを見せる） */
  const viewSeq = useRef(0);
  /**
   * いまの作業場所とファイルで頼む。答えが届いたときに、place はまだ同じ作業場所か・file はそのうえでほかのファイルを開いていないか。
   * 確かめのダイアログの間にも替わるので、頼む先（latest.current）を読むのと同時に呼ぶ
   */
  const here = () => {
    const { moves, opens } = latest.current;
    const opened = opens();
    const place = () => latest.current.moves === moves;
    return { place, file: () => place() && opens() === opened };
  };

  const loadSnapshots = async (filePath: string) => {
    const { projectId, worktree } = latest.current;
    const still = here();
    const query = worktree ? { worktree, path: filePath } : { path: filePath };
    try {
      const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", { params: { projectId }, query });
      if (still.file()) setSnapshots(res.snapshots);
    } catch {
      if (still.file()) setSnapshots([]);
    }
  };

  const createEntry = async (entry: AiConfigEntry) => {
    const { projectId, worktree, loadList, openPath, onError } = latest.current;
    const still = here();
    if (entry.create_warnings.length > 0) {
      const ok = await confirm({
        title: `「${entry.display_path}」を作りますか？`,
        message: entry.create_warnings.join("\n"),
        confirmLabel: "作る",
      });
      if (!ok) return;
    }
    let folderName: string | undefined;
    if (entry.create_folder_template) {
      const ans = await prompt({
        title: entry.create_folder_template.label,
        label: "スキルのフォルダ名",
        placeholder: "my-skill",
        confirmLabel: "作る",
      });
      if (!ans || !ans.value.trim()) return;
      folderName = ans.value.trim();
    }
    onError(null);
    const query = worktree ? { worktree } : {};
    const body = folderName ? { path: entry.path, folder_name: folderName } : { path: entry.path };
    // 待つ間にほかのファイルを開いた・開こうとしていたら、一覧に足すだけにする（書きかけがあれば、openPath が離れる前に確かめる）
    const openMade = async (path: string) => {
      if (still.file() && !latest.current.leaving()) await openPath(path);
    };
    try {
      const created = await aiConfigApi("POST /api/projects/:projectId/ai-config/create", { params: { projectId }, query, body });
      await loadList();
      await openMade(created.path);
    } catch (e) {
      if (still.place()) onError(errorMessage(e));
    }
  };

  const deleteCurrent = async () => {
    const { projectId, worktree, file, loadList, onError, onClearedFile } = latest.current;
    const still = here();
    if (!file || file.read_only) return;
    const copy = deleteConfirmCopy(file, file.linked_by);
    const ok = await confirm({ title: copy.title, message: copy.message, confirmLabel: copy.confirmLabel, danger: true });
    if (!ok) return;
    onError(null);
    const query = worktree ? { worktree, path: file.path } : { path: file.path };
    // 番号でなくパスを比べる（ほかを開いてから同じファイルに戻っていたら、消えたファイルなので空にする）
    const clearIfOpen = () => {
      if (!still.place() || latest.current.file?.path !== file.path) return;
      setActiveSnapshot(null);
      onClearedFile();
    };
    try {
      await aiConfigApi("DELETE /api/projects/:projectId/ai-config/file", { params: { projectId }, query });
      clearIfOpen();
      await loadList();
    } catch (e) {
      if (still.place()) onError(errorMessage(e));
    }
  };

  const viewSnapshot = async (targetPath: string, id: string) => {
    const { projectId, worktree, onError } = latest.current;
    const still = here();
    const seq = ++viewSeq.current;
    const wanted = () => still.file() && seq === viewSeq.current;
    onError(null);
    const query = worktree ? { worktree, path: targetPath, id } : { path: targetPath, id };
    try {
      const snap = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshot", { params: { projectId }, query });
      if (wanted()) setActiveSnapshot(snap);
    } catch (e) {
      if (wanted()) onError(errorMessage(e));
    }
  };

  const openDeletedHistory = async (entry: AiConfigEntry) => {
    if (!(await latest.current.onSelectDeleted(entry.path))) return;
    const { projectId, worktree } = latest.current;
    const still = here();
    setDeletedTarget({ path: entry.path, format: entry.format, scope: entry.scope });
    const query = worktree ? { worktree, path: entry.path } : { path: entry.path };
    const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", { params: { projectId }, query }).catch(() => ({
      snapshots: [],
    }));
    if (!still.file()) return;
    setSnapshots(res.snapshots);
    if (res.snapshots[0]) await viewSnapshot(entry.path, res.snapshots[0].id);
  };

  const restoreActiveSnapshot = async () => {
    const { projectId, worktree, file, loadList, openPath, onError } = latest.current;
    const targetPath = file?.path ?? deletedTarget?.path ?? null;
    if (!targetPath || !activeSnapshot) return;
    setRestoring(true);
    onError(null);
    const still = here();
    const query = worktree ? { worktree } : {};
    const body = { path: targetPath, id: activeSnapshot.meta.id };
    try {
      await aiConfigApi("POST /api/projects/:projectId/ai-config/restore", { params: { projectId }, query, body });
      if (still.file()) {
        setActiveSnapshot(null);
        setDeletedTarget(null);
      }
      await loadList();
      if (still.file()) await openPath(targetPath, undefined, { skipConfirm: true });
    } catch (e) {
      if (still.place()) onError(errorMessage(e));
    }
    setRestoring(false);
  };

  const resetHistoryState = () => {
    setSnapshots([]);
    setActiveSnapshot(null);
    setDeletedTarget(null);
  };

  return {
    snapshots,
    activeSnapshot,
    deletedTarget,
    restoring,
    setActiveSnapshot,
    loadSnapshots,
    resetHistoryState,
    createEntry,
    deleteCurrent,
    viewSnapshot,
    openDeletedHistory,
    restoreActiveSnapshot,
  };
}
