import type { DatabaseSync } from "node:sqlite";
import type { NewSnippetBody, Snippet, SnippetInGroup, SnippetPatch, SnippetScope } from "@shared/snippets/types";
import { snippetLabel } from "@shared/snippets/snippets";
import type { Notify } from "@/foundation/core/db/common";
import { tx } from "@/foundation/core/db/tx";
import { snippetsTable } from "@/features/snippets/core/schema";

export type SnippetStore = ReturnType<typeof createSnippetStore>;

type SnippetDbRow = ReturnType<ReturnType<typeof snippetsTable.on>["list"]>[number];

/** 範囲の表の行（プロジェクトかグループのどちらか 1 つ） */
interface ScopeRow {
  snippet_id: number;
  project_id: number | null;
  project_group_id: number | null;
}

/** 範囲の行を定型文ごとに束ねたもの（ゴミ箱のプロジェクトも含む） */
interface StoredScope {
  project_ids: number[];
  project_group_ids: number[];
}

/** 範囲の行がない定型文の範囲（すべてのプロジェクトのもの） */
const noStoredScope = (): StoredScope => ({ project_ids: [], project_group_ids: [] });

/**
 * 定型文（snippets の表と範囲の snippet_scopes の表）。一覧は 1 つで、1 件ずつ使う範囲を持つ。
 * 並び順 position はすべての定型文で 1 つの並び（新しいものは最後）。
 * ゴミ箱のプロジェクトは範囲に出さず、範囲のプロジェクトがみなゴミ箱にある（グループも選んでいない）定型文は一覧から外す（戻すとまた出る。trashedProjects は projects の店から）。
 * 範囲を変えるときも、ゴミ箱のプロジェクトの行は残す（画面には見えていないので、送られた範囲に入っていなくても外さない）
 */
export function createSnippetStore(db: DatabaseSync, onChange: Notify, trashedProjects: () => Set<number>) {
  // 作る・変えるは、範囲の行を書き終えてから 1 回だけ知らせる（行の表の知らせは、範囲を書く前に出てしまう）
  let quiet = false;
  const rows = snippetsTable.on(db, (change) => {
    if (quiet) return;
    if (change.kind === "delete") onChange({ type: "snippet_deleted", id: Number(change.id) });
    else publish(change.row);
  });
  const selectScopes = db.prepare("SELECT snippet_id, project_id, project_group_id FROM snippet_scopes ORDER BY rowid");
  const selectScopesOf = db.prepare("SELECT snippet_id, project_id, project_group_id FROM snippet_scopes WHERE snippet_id = ? ORDER BY rowid");
  const deleteScopes = db.prepare("DELETE FROM snippet_scopes WHERE snippet_id = ?");
  const insertScope = db.prepare("INSERT INTO snippet_scopes (snippet_id, project_id, project_group_id) VALUES (?, ?, ?)");
  const deleteGroupScopes = db.prepare("DELETE FROM snippet_scopes WHERE project_group_id = ?");

  const group = (list: ScopeRow[]): Map<number, StoredScope> => {
    const out = new Map<number, StoredScope>();
    for (const r of list) {
      let s = out.get(r.snippet_id);
      if (!s) out.set(r.snippet_id, (s = noStoredScope()));
      if (r.project_id !== null) s.project_ids.push(r.project_id);
      else if (r.project_group_id !== null) s.project_group_ids.push(r.project_group_id);
    }
    return out;
  };
  const scopesOf = (id: number): StoredScope => group(selectScopesOf.all(id) as unknown as ScopeRow[]).get(id) ?? noStoredScope();

  /** 行と範囲の行から定型文にする（ゴミ箱のプロジェクトを範囲から除く）。範囲のプロジェクトがみなゴミ箱にあるなら null = 一覧に出さない */
  const toSnippet = (row: SnippetDbRow, stored: StoredScope, trashed: Set<number>): Snippet | null => {
    const { all_projects, ...rest } = row;
    const project_ids = stored.project_ids.filter((id) => !trashed.has(id));
    if (!all_projects && stored.project_group_ids.length === 0 && stored.project_ids.length > 0 && project_ids.length === 0) return null;
    const scope: SnippetScope = { all_projects, project_ids: all_projects ? [] : project_ids, project_group_ids: all_projects ? [] : stored.project_group_ids };
    return { ...rest, scope };
  };
  /** ゴミ箱を見ずに定型文にする（ゴミ箱のプロジェクトを除かないので、いつも定型文になる） */
  const toStoredSnippet = (row: SnippetDbRow): Snippet => {
    const { all_projects, ...rest } = row;
    const stored = scopesOf(row.id);
    return { ...rest, scope: all_projects ? { all_projects, project_ids: [], project_group_ids: [] } : { all_projects, ...stored } };
  };
  /** 一覧に出すものなら知らせる（出さないものは null） */
  const publish = (row: SnippetDbRow): Snippet | null => {
    const snippet = toSnippet(row, scopesOf(row.id), trashedProjects());
    if (snippet) onChange({ type: "snippet", snippet });
    return snippet;
  };
  /** 知らせずに書き、終わったら 1 回だけ知らせる（応答は、範囲のプロジェクトがみなゴミ箱にあっても返す） */
  const writeQuietly = (fn: () => SnippetDbRow): Snippet => {
    quiet = true;
    let row: SnippetDbRow;
    try {
      row = tx(db, fn);
    } finally {
      quiet = false;
    }
    return publish(row) ?? toStoredSnippet(row);
  };
  /** 範囲の行を書き直す（ゴミ箱のプロジェクトの行は、送られた範囲になくても残す） */
  const writeScope = (id: number, scope: SnippetScope) => {
    const trashed = trashedProjects();
    const keep = scope.all_projects ? [] : scopesOf(id).project_ids.filter((p) => trashed.has(p));
    deleteScopes.run(id);
    if (scope.all_projects) return;
    for (const p of [...new Set([...scope.project_ids, ...keep])]) insertScope.run(id, p, null);
    for (const g of scope.project_group_ids) insertScope.run(id, null, g);
  };

  const get = (id: number): Snippet | undefined => {
    const row = rows.get(id);
    return row ? (toSnippet(row, scopesOf(id), trashedProjects()) ?? undefined) : undefined;
  };
  const list = (): Snippet[] => {
    const trashed = trashedProjects();
    const scopes = group(selectScopes.all() as unknown as ScopeRow[]);
    return rows.list().flatMap((r) => toSnippet(r, scopes.get(r.id) ?? noStoredScope(), trashed) ?? []);
  };
  return {
    get,
    list,
    /** 作る（範囲はそろえてから渡す。normalizeScope） */
    create: (body: NewSnippetBody): Snippet =>
      writeQuietly(() => {
        const row = rows.insert({ all_projects: body.scope.all_projects, label: body.label, text: body.text });
        writeScope(row.id, body.scope);
        return row;
      }),
    /** 書いた項目だけ変える（scope は丸ごと置き換える） */
    update: (id: number, patch: SnippetPatch): Snippet =>
      writeQuietly(() => {
        const row = rows.update(id, { all_projects: patch.scope?.all_projects, label: patch.label, text: patch.text });
        if (patch.scope) writeScope(id, patch.scope);
        return row;
      }),
    /** ids の順に並べ直す（書いていない定型文は、いまの順のまま後ろに続ける） */
    reorder(ids: number[]): Snippet[] {
      rows.reorder(ids);
      return list();
    },
    delete(id: number) {
      rows.remove(id);
    },
    /** そのプロジェクトのグループを範囲に選んでいる定型文（並び順） */
    inGroup(groupId: number): SnippetInGroup[] {
      const scopes = group(selectScopes.all() as unknown as ScopeRow[]);
      return rows.list().flatMap((row) => {
        const scope = scopes.get(row.id);
        if (!scope?.project_group_ids.includes(groupId)) return [];
        return [{ id: row.id, name: snippetLabel(row), shared: scope.project_ids.length + scope.project_group_ids.length > 1 }];
      });
    },
    /**
     * どの定型文の範囲からもグループを外し、代わりに projectIds を足す（もうあるものは足さない）。
     * 残った範囲がゴミ箱のプロジェクトだけになった定型文は一覧から隠れるので、開いている画面からも外れるように消えたと知らせる
     */
    replaceGroup(groupId: number, projectIds: readonly number[]): void {
      const changed = this.inGroup(groupId);
      deleteGroupScopes.run(groupId);
      for (const { id } of changed) {
        const has = scopesOf(id).project_ids;
        for (const p of projectIds) if (!has.includes(p)) insertScope.run(id, p, null);
        const row = rows.get(id);
        if (row && !publish(row)) onChange({ type: "snippet_deleted", id });
      }
    },
  };
}
