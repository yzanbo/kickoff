// AI の設定タブのファイル作成・削除・前の中身と復元の操作フック
import { useState } from "react";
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
  file: AiConfigFileContent | null;
  loadList: () => Promise<void>;
  openPath: (filePath: string, line?: number, opts?: { skipConfirm?: boolean }) => Promise<void>;
  onError: (msg: string | null) => void;
  onClearedFile: () => void;
  onSelectDeleted: (filePath: string) => void;
}) {
  const [snapshots, setSnapshots] = useState<AiConfigSnapshotMeta[]>([]);
  const [activeSnapshot, setActiveSnapshot] = useState<AiConfigSnapshotContent | null>(null);
  const [deletedTarget, setDeletedTarget] = useState<{ path: string; format: AiConfigFormat; scope: AiConfigScope } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const latest = useLatest(args);
  /** いまの作業場所で頼む（返す関数は、答えが届いたときにまだ同じ作業場所か） */
  const here = () => {
    const { moves } = latest.current;
    return () => latest.current.moves === moves;
  };

  const loadSnapshots = async (filePath: string) => {
    const { projectId, worktree } = latest.current;
    const still = here();
    const query = worktree ? { worktree, path: filePath } : { path: filePath };
    try {
      const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", { params: { projectId }, query });
      if (still()) setSnapshots(res.snapshots);
    } catch {
      if (still()) setSnapshots([]);
    }
  };

  const createEntry = async (entry: AiConfigEntry) => {
    const { projectId, worktree, loadList, openPath, onError } = latest.current;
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
    const still = here();
    const query = worktree ? { worktree } : {};
    const body = folderName ? { path: entry.path, folder_name: folderName } : { path: entry.path };
    try {
      const created = await aiConfigApi("POST /api/projects/:projectId/ai-config/create", { params: { projectId }, query, body });
      await loadList();
      if (still()) await openPath(created.path, undefined, { skipConfirm: true });
    } catch (e) {
      if (still()) onError(errorMessage(e));
    }
  };

  const deleteCurrent = async () => {
    const { projectId, worktree, file, loadList, onError, onClearedFile } = latest.current;
    if (!file || file.read_only) return;
    const copy = deleteConfirmCopy(file, file.linked_by);
    const ok = await confirm({ title: copy.title, message: copy.message, confirmLabel: copy.confirmLabel, danger: true });
    if (!ok) return;
    onError(null);
    const still = here();
    const query = worktree ? { worktree, path: file.path } : { path: file.path };
    try {
      await aiConfigApi("DELETE /api/projects/:projectId/ai-config/file", { params: { projectId }, query });
      if (still()) {
        setActiveSnapshot(null);
        onClearedFile();
      }
      await loadList();
    } catch (e) {
      if (still()) onError(errorMessage(e));
    }
  };

  const viewSnapshot = async (targetPath: string, id: string) => {
    const { projectId, worktree, onError } = latest.current;
    const still = here();
    onError(null);
    const query = worktree ? { worktree, path: targetPath, id } : { path: targetPath, id };
    try {
      const snap = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshot", { params: { projectId }, query });
      if (still()) setActiveSnapshot(snap);
    } catch (e) {
      if (still()) onError(errorMessage(e));
    }
  };

  const openDeletedHistory = async (entry: AiConfigEntry) => {
    const { projectId, worktree, onSelectDeleted } = latest.current;
    const still = here();
    setDeletedTarget({ path: entry.path, format: entry.format, scope: entry.scope });
    onSelectDeleted(entry.path);
    const query = worktree ? { worktree, path: entry.path } : { path: entry.path };
    const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", { params: { projectId }, query }).catch(() => ({
      snapshots: [],
    }));
    if (!still()) return;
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
      if (still()) {
        setActiveSnapshot(null);
        setDeletedTarget(null);
      }
      await loadList();
      if (still()) await openPath(targetPath, undefined, { skipConfirm: true });
    } catch (e) {
      if (still()) onError(errorMessage(e));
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
