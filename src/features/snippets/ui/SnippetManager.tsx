import "./SnippetManager.css";
import { ArrowDown, ArrowUp, MessageSquareQuote, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { NewSnippetBody, Snippet } from "@shared/snippets/types";
import { isActiveUserProject, isCommonProject, projectOwnerLabel } from "@shared/projects/kinds";
import { moveWithin, snippetLabel, snippetsFor } from "@shared/snippets/snippets";
import { useAllSnippets } from "@/features/snippets/ui/store";
import { useProjects } from "@/features/projects/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { confirmDeleteSnippet, createSnippet, reorderSnippets, updateSnippet } from "./snippetActions";
import { SnippetForm } from "./SnippetForm";
import { scopeLabel, snippetScopes } from "./snippetScopes";
import { newSnippetDraftKey } from "./snippetDraft";

/** 編集している行（新しく作るなら "new"） */
export type SnippetEditing = number | "new" | null;

/**
 * 定型文の一覧と編集（設定の「定型文」・プロジェクトの設定の「定型文」・チャット欄の帯の「定型文を管理」で同じ部品）。
 * 一覧は 1 つで、projectId を渡すとそのプロジェクト（共通も）で使うもの（すべてのプロジェクトのものと、そこだけのもの）を出し、範囲は 2 つから選ぶ。
 * null ならすべてを出し、範囲は すべてのプロジェクト・共通・各プロジェクトから選ぶ（snippetScopes）。↑↓ の並べ替えは、見えている中で隣と入れ替える（見えないものの位置は変えない）
 */
export function SnippetManager({ projectId, initialEditing = null }: { projectId: number | null; initialEditing?: SnippetEditing }) {
  const all = useAllSnippets();
  const { projects, projectName } = useProjects();
  const [editing, setEditing] = useState<SnippetEditing>(initialEditing);
  const shown = projectId === null ? all : snippetsFor(all, projectId);
  const commonId = projects.find(isCommonProject)?.id ?? null;
  const scopes = snippetScopes(projectId, { commonId, projects: projects.filter(isActiveUserProject) });
  const nameOf = (id: number) => projectName(id) || undefined;
  const move = (id: number, delta: number) => {
    const ids = moveWithin(
      all.map((s) => s.id),
      shown.map((s) => s.id),
      id,
      delta,
    );
    if (ids) void reorderSnippets(ids).catch(reportFailure("並べ替えられませんでした"));
  };
  const save = async (snippet: Snippet | null, body: NewSnippetBody) => {
    if (snippet) await updateSnippet(snippet.id, body);
    else await createSnippet(body);
    setEditing(null);
  };
  // 新しく作るときの範囲は、プロジェクト・共通の中ならそこだけ（そのために作ることが多いため）、設定ならすべてのプロジェクト
  const blank: NewSnippetBody = {
    label: null,
    text: "",
    project_id: projectId,
  };
  return (
    <div className="manage-list">
      <div className="manage-list-head">
        <span className="muted small">
          {projectId === null
            ? `すべての定型文 ${all.length} 件`
            : `${projectOwnerLabel(projectId === commonId)}で使う定型文 ${shown.length} 件（すべてのプロジェクトのものを含む）`}
        </span>
        <button type="button" className="btn" disabled={editing === "new"} onClick={() => setEditing("new")}>
          <Plus size={13} aria-hidden />
          定型文を追加
        </button>
      </div>
      {editing === "new" && (
        <SnippetForm draftKey={newSnippetDraftKey(projectId)} initial={blank} scopes={scopes} saveLabel="追加" onSave={(body) => save(null, body)} onCancel={() => setEditing(null)} />
      )}
      {shown.length === 0 && editing !== "new" ? (
        <EmptyState
          icon={MessageSquareQuote}
          title="定型文はまだありません"
          className="snippet-empty"
          actions={
            <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
              定型文を追加
            </button>
          }
        >
          よく送る指示を定型文にしておくと、チャット欄の中の帯から押すだけで入力欄に入れられます。範囲を「すべてのプロジェクト」にしたものは、どのプロジェクトでも共通のチャットでも使えます。
        </EmptyState>
      ) : (
        <ul className="manage-list-items">
          {shown.map((s, i) =>
            editing === s.id ? (
              <li key={s.id}>
                <SnippetForm draftKey={String(s.id)} initial={s} scopes={scopes} saveLabel="保存" onSave={(body) => save(s, body)} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={s.id} className="manage-list-row" onDoubleClick={() => setEditing(s.id)}>
                <div className="manage-list-moves">
                  <IconButton icon={ArrowUp} iconSize={13} label="1 つ上へ" disabled={i === 0} onClick={() => move(s.id, -1)} />
                  <IconButton icon={ArrowDown} iconSize={13} label="1 つ下へ" disabled={i === shown.length - 1} onClick={() => move(s.id, 1)} />
                </div>
                <div className="manage-list-body">
                  <div className="manage-list-title">
                    <span className="manage-list-name">{snippetLabel(s)}</span>
                    <span className={cx("manage-list-scope tag", s.project_id === null && "accent")} data-look="outline">{scopeLabel(s, { commonId, here: projectId, nameOf })}</span>
                  </div>
                  <p className="manage-list-text">{s.text}</p>
                </div>
                <div className="manage-list-actions">
                  <IconButton icon={Pencil} iconSize={13} label="編集" title="編集（ダブルクリックでも）" onClick={() => setEditing(s.id)} />
                  <IconButton icon={Trash2} iconSize={13} label="削除" onClick={() => void confirmDeleteSnippet(s).catch(reportFailure("削除できませんでした"))} />
                </div>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
