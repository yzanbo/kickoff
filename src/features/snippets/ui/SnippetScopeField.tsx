import "./SnippetScopeField.css";
import { useState } from "react";
import type { SnippetScope } from "@shared/snippets/types";
import { isScopeEmpty } from "@shared/snippets/snippets";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { filterScopeChoices, scopeChoices, toggleScopeChoice, usedProjectNames, type ScopeChoice, type ScopeProject } from "./snippetScopes";

/** チェックの一覧に絞り込みの欄を出す数（これより多いとき） */
const FILTER_FROM = 8;

type ScopeMode = "all" | "picked";

/** 一覧の見出しごとのまとまり（タグ・プロジェクト）。中身がなければ出さない */
function ChoiceGroup({ title, choices, onToggle }: { title: string; choices: ScopeChoice[]; onToggle: (choice: ScopeChoice, on: boolean) => void }) {
  if (choices.length === 0) return null;
  return (
    <div className="snippet-scope-group" role="group" aria-label={title}>
      <span className="snippet-scope-group-title">{title}</span>
      {choices.map((c) => (
        <CheckField key={`${c.kind}:${c.value}`} className="snippet-scope-choice" label={c.label} checked={c.checked} onChange={(on) => onToggle(c, on)} />
      ))}
    </div>
  );
}

/**
 * 定型文の使う範囲: 並べたボタン「すべてのプロジェクト / 選んだプロジェクト」と、選んだプロジェクトのときのチェックの一覧（タグ・共通・プロジェクト）。
 * 一覧の下に、選んだものから決まる「いま使うプロジェクト」（タグの付け忘れに気づけるように）。1 つも選んでいなければ保存できないことを添える。
 * 「すべて」に切り替えても選んでいたものは残し（戻すとまた付いている）、初めて「選んだプロジェクト」にしたときは開いているプロジェクトにチェックを付けて始める
 */
export function SnippetScopeField({ scope, onChange, projects, here }: { scope: SnippetScope; onChange: (scope: SnippetScope) => void; projects: readonly ScopeProject[]; here: number | null }) {
  const [query, setQuery] = useState("");
  const choices = scopeChoices(scope, { projects, here });
  const shown = filterScopeChoices(choices, query);
  const used = usedProjectNames(scope, projects);
  const setMode = (mode: ScopeMode) => {
    if (mode === "all") return onChange({ ...scope, all_projects: true });
    const picked = { ...scope, all_projects: false };
    onChange(isScopeEmpty(picked) && here !== null ? { ...picked, project_ids: [here] } : picked);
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
          { value: "picked", label: "選んだプロジェクト", tip: "チェックしたプロジェクトと、チェックしたタグの付いたプロジェクトのチャットで使います" },
        ]}
      />
      {!scope.all_projects && (
        <div className="snippet-scope-picker">
          {choices.length > FILTER_FROM && <SearchField value={query} onChange={setQuery} placeholder="プロジェクト・タグを絞り込む" label="プロジェクト・タグを絞り込む" />}
          <div className="snippet-scope-list">
            <ChoiceGroup title="タグ（付いたプロジェクトすべてで使う）" choices={shown.filter((c) => c.kind === "tag")} onToggle={toggle} />
            <ChoiceGroup title="プロジェクト" choices={shown.filter((c) => c.kind === "project")} onToggle={toggle} />
            {shown.length === 0 && <span className="muted small">「{query.trim()}」に合うプロジェクト・タグはありません</span>}
          </div>
          <span className="field-help">
            いま使うプロジェクト: <span className="snippet-scope-used">{used && used.length > 0 ? used.join("・") : "なし"}</span>
          </span>
          {isScopeEmpty(scope) && (
            <span className="field-help snippet-scope-empty" role="alert">
              プロジェクトかタグを 1 つ以上選んでください
            </span>
          )}
        </div>
      )}
    </Field>
  );
}
