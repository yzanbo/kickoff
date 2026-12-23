import "./SnippetScopeField.css";
import { useState } from "react";
import type { ProjectGroup } from "@shared/projects/groups";
import type { SnippetScope } from "@shared/snippets/types";
import { isScopeEmpty } from "@shared/snippets/snippets";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { filterScopeChoices, liveScope, scopeChoices, toggleScopeChoice, usedProjectNames, type ScopeChoice, type ScopeProject } from "./snippetScopes";

/** チェックの一覧に絞り込みの欄を出す数（これより多いとき） */
const FILTER_FROM = 8;

type ScopeMode = "all" | "picked";

/** 一覧の見出しごとのまとまり（グループ・プロジェクト）。中身がなければ出さない */
function ChoiceGroup({ title, choices, onToggle }: { title: string; choices: ScopeChoice[]; onToggle: (choice: ScopeChoice, on: boolean) => void }) {
  if (choices.length === 0) return null;
  return (
    <div className="snippet-scope-group" role="group" aria-label={title}>
      <span className="snippet-scope-group-title">{title}</span>
      {choices.map((c) => (
        <CheckField key={`${c.kind}:${c.id}`} className="snippet-scope-choice" label={c.label} checked={c.checked} onChange={(on) => onToggle(c, on)} />
      ))}
    </div>
  );
}

/**
 * 定型文の使う範囲: 並べたボタン「すべてのプロジェクト / 選んだプロジェクト」と、選んだプロジェクトのときのチェックの一覧（グループ・共通・プロジェクト）。
 * 一覧の下に、選んだものから決まる「いま使うプロジェクト」（グループへの入れ忘れに気づけるように）。1 つも選んでいなければ保存できないことを添える。
 * 「すべて」に切り替えても選んでいたものは残し（戻すとまた付いている）、初めて「選んだプロジェクト」にしたときは開いているプロジェクトにチェックを付けて始める
 */
export function SnippetScopeField({ scope, onChange, projects, groups, here }: { scope: SnippetScope; onChange: (scope: SnippetScope) => void; projects: readonly ScopeProject[]; groups: readonly ProjectGroup[]; here: number | null }) {
  const [query, setQuery] = useState("");
  const choices = scopeChoices(scope, { projects, groups, here });
  const shown = filterScopeChoices(choices, query);
  const used = usedProjectNames(scope, projects);
  const setMode = (mode: ScopeMode) => {
    if (mode === "all") return onChange({ ...scope, all_projects: true });
    const picked = { ...scope, all_projects: false };
    onChange(isScopeEmpty(liveScope(picked, groups)) && here !== null ? { ...picked, project_ids: [here] } : picked);
  };
  const toggle = (choice: ScopeChoice, on: boolean) => onChange(toggleScopeChoice(scope, choice, on));
  return (
    <Field as="div" label="使う範囲">
      <Segmented<ScopeMode>
        label="使う範囲"
        value={scope.all_projects ? "all" : "picked"}
        onChange={setMode}
        options={[
          { value: "all", label: "すべてのプロジェクト", tip: "どのプロジェクトのチャットでも、共通のチャットでも使います" },
          { value: "picked", label: "選んだプロジェクト", tip: "チェックしたプロジェクトと、チェックしたグループに入っているプロジェクトのチャットで使います" },
        ]}
      />
      {!scope.all_projects && (
        <div className="snippet-scope-picker">
          {choices.length > FILTER_FROM && <SearchField value={query} onChange={setQuery} placeholder="プロジェクト・グループを絞り込む" label="プロジェクト・グループを絞り込む" />}
          <div className="snippet-scope-list">
            <ChoiceGroup title="プロジェクトのグループ（入っているプロジェクトすべてで使う）" choices={shown.filter((c) => c.kind === "group")} onToggle={toggle} />
            <ChoiceGroup title="プロジェクト" choices={shown.filter((c) => c.kind === "project")} onToggle={toggle} />
            {shown.length === 0 && <span className="muted small">「{query.trim()}」に合うプロジェクト・グループはありません</span>}
          </div>
          <span className="field-help">
            いま使うプロジェクト: <span className="snippet-scope-used">{used && used.length > 0 ? used.join("・") : "なし"}</span>
          </span>
          {isScopeEmpty(liveScope(scope, groups)) && (
            <span className="field-help snippet-scope-empty" role="alert">
              プロジェクトかグループを 1 つ以上選んでください
            </span>
          )}
        </div>
      )}
    </Field>
  );
}
