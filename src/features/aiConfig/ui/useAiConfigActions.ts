// AI の設定タブのファイル作成・削除・前の中身と復元の操作フック
import { useCallback, useState } from "react";
import type {
  AiConfigEntry,
  AiConfigFileContent,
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
  file: AiConfigFileContent | null;
  loadList: () => Promise<void>;
  openPath: (filePath: string, line?: number, opts?: { skipConfirm?: boolean }) => Promise<void>;
  onError: (msg: string | null) => void;
  onClearedFile: () => void;
  onSelectDeleted: (filePath: string) => void;
}) {
  const [snapshots, setSnapshots] = useState<AiConfigSnapshotMeta[]>([]);
  const [activeSnapshot, setActiveSnapshot] = useState<AiConfigSnapshotContent | null>(null);
  const [deletedTargetPath, setDeletedTargetPath] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const latest = useLatest(args);

  const loadSnapshots = useCallback(
    async (filePath: string) => {
      const { projectId, worktree } = latest.current;
      try {
        const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", {
          params: { projectId },
          query: { ...(worktree ? { worktree } : {}), path: filePath },
        });
        setSnapshots(res.snapshots);
      } catch {
        setSnapshots([]);
      }
    },
    [latest],
  );

  const createEntry = useCallback(
    async (entry: AiConfigEntry) => {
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
      try {
        const created = await aiConfigApi("POST /api/projects/:projectId/ai-config/create", {
          params: { projectId },
          query: worktree ? { worktree } : {},
          body: { path: entry.path, ...(folderName ? { folder_name: folderName } : {}) },
        });
        await loadList();
        await openPath(created.path, undefined, { skipConfirm: true });
      } catch (e) {
        onError(errorMessage(e));
      }
    },
    [latest],
  );

  const deleteCurrent = useCallback(async () => {
    const { projectId, worktree, file, loadList, onError, onClearedFile } = latest.current;
    if (!file || file.read_only) return;
    const copy = deleteConfirmCopy(file, file.linked_by);
    const ok = await confirm({ title: copy.title, message: copy.message, confirmLabel: copy.confirmLabel, danger: true });
    if (!ok) return;
    onError(null);
    try {
      await aiConfigApi("DELETE /api/projects/:projectId/ai-config/file", {
        params: { projectId },
        query: { ...(worktree ? { worktree } : {}), path: file.path },
      });
      setActiveSnapshot(null);
      onClearedFile();
      await loadList();
    } catch (e) {
      onError(errorMessage(e));
    }
  }, [latest]);

  const viewSnapshot = useCallback(
    async (targetPath: string, id: string) => {
      const { projectId, worktree, onError } = latest.current;
      onError(null);
      try {
        const snap = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshot", {
          params: { projectId },
          query: { ...(worktree ? { worktree } : {}), path: targetPath, id },
        });
        setActiveSnapshot(snap);
      } catch (e) {
        onError(errorMessage(e));
      }
    },
    [latest],
  );

  const openDeletedHistory = useCallback(
    async (entry: AiConfigEntry) => {
      const { projectId, worktree, onSelectDeleted } = latest.current;
      setDeletedTargetPath(entry.path);
      onSelectDeleted(entry.path);
      const res = await aiConfigApi("GET /api/projects/:projectId/ai-config/snapshots", {
        params: { projectId },
        query: { ...(worktree ? { worktree } : {}), path: entry.path },
      }).catch(() => ({ snapshots: [] }));
      setSnapshots(res.snapshots);
      if (res.snapshots[0]) await viewSnapshot(entry.path, res.snapshots[0].id);
    },
    [latest, viewSnapshot],
  );

  const restoreActiveSnapshot = useCallback(async () => {
    const { projectId, worktree, file, loadList, openPath, onError } = latest.current;
    const targetPath = file?.path ?? deletedTargetPath;
    if (!targetPath || !activeSnapshot) return;
    setRestoring(true);
    onError(null);
    try {
      await aiConfigApi("POST /api/projects/:projectId/ai-config/restore", {
        params: { projectId },
        query: worktree ? { worktree } : {},
        body: { path: targetPath, id: activeSnapshot.meta.id },
      });
      setActiveSnapshot(null);
      setDeletedTargetPath(null);
      await loadList();
      await openPath(targetPath, undefined, { skipConfirm: true });
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setRestoring(false);
    }
  }, [activeSnapshot, deletedTargetPath, latest]);

  const resetHistoryState = useCallback(() => {
    setActiveSnapshot(null);
    setDeletedTargetPath(null);
  }, []);

  return {
    snapshots,
    activeSnapshot,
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
