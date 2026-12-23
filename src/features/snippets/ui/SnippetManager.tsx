import "./SnippetManager.css";
import { ArrowDown, ArrowUp, MessageSquareQuote, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { NewSnippetBody, Snippet } from "@shared/snippets/types";
import { isCommonProject, projectOwnerLabel } from "@shared/projects/kinds";
import { allProjectsScope, moveBy, projectScope, snippetLabel } from "@shared/snippets/snippets";
import { useAllSnippets, useProjectSnippets } from "@/features/snippets/ui/store";
import { useProjectGroups, useProjects } from "@/features/projects/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { confirmDeleteSnippet, createSnippet, reorderShown, updateSnippet } from "./snippetActions";
import { SnippetForm } from "./SnippetForm";
import { NO_SCOPE_LABEL, scopeLabel } from "./snippetScopes";
import { newSnippetDraftKey } from "./snippetDraft";
import { SNIPPET_LIST_ITEM_NAMES } from "@shared/snippets/settingsNames";

/** 一覧の範囲のバッジ（すべては目立たせ、使うプロジェクトがないものは注意の色。切れても全部を乗せたときに出す） */
function ScopeTag({ scope, label }: { scope: Snippet["scope"]; label: string }) {
  const none = label === NO_SCOPE_LABEL;
  return (
    <span className={cx("manage-list-scope tag", scope.all_projects && "accent", none && "warn")} data-look="outline" title={label}>
      {label}
    </span>
  );
}

/** 編集している行（新しく作るなら "new"） */
export type SnippetEditing = number | "new" | null;

/**
 * 定型文の一覧と編集（設定の「定型文」・プロジェクトの設定の「定型文」・定型文の列の「定型文を管理」で同じ部品）。
 * 一覧は 1 つで、projectId を渡すとそのプロジェクト（共通も）で使うもの（すべてのプロジェクト・そこを選んだもの・そこの入っているグループを選んだもの）を出す。
 * null ならすべてを出す。範囲の欄はどちらも同じ（SnippetScopeField）。↑↓ の並べ替えは、見えている中で隣と入れ替える（見えないものの位置は変えない）
 */
export function SnippetManager({ projectId, initialEditing = null }: { projectId: number | null; initialEditing?: SnippetEditing }) {
  const all = useAllSnippets();
  const shown = useProjectSnippets(projectId);
  const { projects } = useProjects();
  const { groups } = useProjectGroups().layout;
  const [editing, setEditing] = useState<SnippetEditing>(initialEditing);
  const commonId = projects.find(isCommonProject)?.id ?? null;
  const context = { projects, groups, here: projectId };
  const move = (id: number, delta: number) =>
    reorderShown(
      moveBy(
        shown.map((s) => s.id),
        id,
        delta,
      ),
    );
  const save = async (snippet: Snippet | null, body: NewSnippetBody) => {
    if (snippet) await updateSnippet(snippet.id, body);
    else await createSnippet(body);
    setEditing(null);
  };
  // 新しく作るときの範囲は、プロジェクト・共通の中ならそこだけ（そのために作ることが多いため）、設定ならすべてのプロジェクト
  const blank: NewSnippetBody = {
    label: null,
    text: "",
    scope: projectId === null ? allProjectsScope() : projectScope(projectId),
  };
  // 追加のボタンの文言は設定の項目の名前（⌘K の行と同じ言葉。設定の外のダイアログでも同じ文言）
  const addLabel = SNIPPET_LIST_ITEM_NAMES[projectId === null ? "app" : "project"].label;
  return (
    <div className="manage-list">
      <div className="manage-list-head">
        <span className="muted small">
          {projectId === null
            ? `すべての定型文 ${all.length} 件`
            : `${projectOwnerLabel(projectId === commonId)}で使う定型文 ${shown.length} 件（すべてのプロジェクト・ほかのプロジェクトと一緒のものを含む）`}
        </span>
        <button type="button" className="btn" disabled={editing === "new"} onClick={() => setEditing("new")}>
          <Plus size={13} aria-hidden />
          {addLabel}
        </button>
      </div>
      {editing === "new" && (
        <SnippetForm draftKey={newSnippetDraftKey(projectId)} initial={blank} projects={projects} groups={groups} here={projectId} saveLabel="追加" onSave={(body) => save(null, body)} onCancel={() => setEditing(null)} />
      )}
      {shown.length === 0 && editing !== "new" ? (
        <EmptyState
          icon={MessageSquareQuote}
          title="定型文はまだありません"
          className="snippet-empty"
          actions={
            <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
              {addLabel}
            </button>
          }
        >
          よく送る指示を定型文にしておくと、チャット欄の中の定型文の列から押すだけで入力欄に入れられます。範囲を「すべてのプロジェクト」にしたものは、どのプロジェクトでも共通のチャットでも使えます。
        </EmptyState>
      ) : (
        <ul className="manage-list-items">
          {shown.map((s, i) =>
            editing === s.id ? (
              <li key={s.id}>
                <SnippetForm draftKey={String(s.id)} initial={s} projects={projects} groups={groups} here={projectId} saveLabel="保存" onSave={(body) => save(s, body)} onCancel={() => setEditing(null)} />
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
                    <ScopeTag scope={s.scope} label={scopeLabel(s.scope, context)} />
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
