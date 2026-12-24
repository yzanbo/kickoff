import { useEffect, useRef, useState } from "react";
import { editKeyColumns, editStatements } from "@shared/database/dbEdit";
import { connectionPlaceOf, runPlaceOf, tableConnectionOf } from "@shared/database/runPlace";
import { errorMessage } from "@shared/foundation/errors";
import { stampOf } from "@shared/foundation/leave";
import { DB_ENVIRONMENT_LABELS, type DbConnection, type DbRowEdit, type DbTableDetail } from "@shared/database/types";
import { dbApi, dbAt } from "@/features/database/ui/api";
import type { DbTableTab } from "@/features/database/ui/dbClientTabs";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { registerUnsaved } from "@/foundation/ui/document/unsaved";
import { confirm } from "@/foundation/ui/kit/ask";
import { useDbClient } from "@/features/database/ui/state/dbClientContext";
import { unsavedKey, unsavedTables } from "@/features/database/ui/state/tabFlags";
import { buildEdits, editCounts, editsAfterSave, NO_EDITS, saveRefusal, shownPlaceOf, type TableEdits } from "./tableEdits";
import { clipSql, confirmByEnvName, useSqlWrite } from "@/features/database/ui/write/useSqlWrite";

/**
 * テーブルのタブのまだ保存していない変更。タブを開いている間だけ持つ（データと構造を切り替えても残す。閉じるときは捨てるか聞く）。
 * 保存は流す SQL を見せて確かめてから 1 つのトランザクションで（⌘S・⌘⇧S のすべて保存も）。読み取り専用の接続は「書き込む」の間だけ書き換えられる。
 * rowsPlace は、出ている行を読んだ先の印（runPlaceOf。行がなければ undefined）
 */
export function useTableEdits(tab: DbTableTab, connection: DbConnection, detail: (DbTableDetail & { place: string }) | undefined, rowsPlace: string | undefined, worktree: string | null, onSaved: () => void) {
  const client = useDbClient();
  const [edits, setEdits] = useState<TableEdits>(NO_EDITS);
  // 保存は、書き直している欄を決めた直後のいちばん新しい変更で（描き直しを待たない）
  const latest = useRef(edits);
  // 変更を書き始めたときの、流す先（つなぎ先を編集したあとに、前の DB の行に書いた変更を新しい DB に保存しない）
  const place = runPlaceOf(tableConnectionOf(connection, tab.path), worktree);
  const writtenAt = useRef(place);
  // 流している保存（重ねて頼まれたら、終わるのを待ってから、残った変更を保存する）
  const running = useRef<Promise<boolean> | null>(null);
  const [openId] = useState(() => crypto.randomUUID());
  const action = useAction<"save">();
  const saving = action.busy === "save";
  const write = useSqlWrite(connection, false);
  const keyColumns = detail ? editKeyColumns(detail) : null;
  const counts = editCounts(edits);
  const flag = unsavedKey(client.surfaceKey, tab.key);
  const dirty = counts.total > 0;

  useEffect(() => unsavedTables.set(flag, dirty), [flag, dirty]);
  useEffect(() => () => unsavedTables.set(flag, false), [flag]);

  /** 変更を足す・直す（書き込むの 10 分を数え直す） */
  const change = (f: (e: TableEdits) => TableEdits) => {
    if (editCounts(latest.current).total === 0) writtenAt.current = shownPlaceOf(place, [detail?.place, rowsPlace]);
    const next = f(latest.current);
    latest.current = next;
    setEdits(next);
    action.reset();
    write.touch();
  };

  /** 流す SQL を見せて確かめる（保存する変更の一覧を返す。やめたら null。組めなければ投げる） */
  const confirmSave = async (current: TableEdits, n: number): Promise<DbRowEdit[] | null> => {
    const list = buildEdits(current, keyColumns);
    const sql = editStatements(connection.engine, tab.path, tab.name, list)
      .map((s) => `${s.preview};`)
      .join("\n");
    const title = `「${connection.name}」（${DB_ENVIRONMENT_LABELS[connection.environment]}）の ${tab.name} に ${n.toLocaleString()} 件の変更を保存しますか？`;
    const message = `${clipSql(sql)}\n\n1 つのトランザクションで流し、1 つでも失敗したらすべて取り消します。`;
    // 保存はいつも SQL を見せて確かめる。読み取り専用でなく「環境の名前を打たないと流せない」の接続は、名前も打たせる
    const ok =
      !write.on && connection.write_check === "env_name"
        ? await confirmByEnvName(connection, title, message, "保存")
        : await confirm({ title, message, confirmLabel: "保存", danger: write.on || connection.environment === "production" });
    return ok ? list : null;
  };

  const save = async (): Promise<boolean> => {
    if (running.current) await running.current;
    // 書き直している欄があれば、先に決める（欄の blur で変更に入る）
    const active = document.activeElement;
    if (active instanceof HTMLTextAreaElement && active.classList.contains("db-grid-editor")) active.blur();
    const current = latest.current;
    const n = editCounts(current).total;
    if (n === 0) return true;
    const refusal = saveRefusal({ count: n, locked: connection.read_only && !write.on, writtenAt: writtenAt.current, place });
    if (refusal) {
      action.setError(refusal);
      return false;
    }
    const list = await confirmSave(current, n).catch((e: unknown) => {
      action.setError(errorMessage(e));
      return null;
    });
    if (!list) return false;
    const done = action.run("save", async () => {
      await dbApi("POST /api/projects/:projectId/db-connections/:connectionId/edits", { ...dbAt(client.projectId, connection.id, worktree), body: { path: tab.path, table: tab.name, edits: list, write: write.on, place: connectionPlaceOf(tableConnectionOf(connection, tab.path)) } });
      // 保存している間に書き足した分は、未保存のまま残す
      const { left, missed } = editsAfterSave(current, latest.current);
      latest.current = left;
      setEdits(left);
      write.touch();
      onSaved();
      if (missed > 0) throw new Error(`保存している間に、足した行 ${missed.toLocaleString()} 件を書き換えました。その書き換えは保存していないので、表を見て書き直してください`);
    });
    running.current = done;
    return done.finally(() => {
      if (running.current === done) running.current = null;
    });
  };

  /** 変更をすべて捨てる（確かめてから） */
  const discard = async () => {
    if (!dirty) return;
    const ok = await confirm({ title: "保存していない変更を取り消しますか？", message: `${counts.total.toLocaleString()} 件の変更を捨てます。`, confirmLabel: "取り消す", danger: true });
    if (!ok) return;
    latest.current = NO_EDITS;
    setEdits(NO_EDITS);
    action.reset();
  };

  // 未保存の登録簿に出す（⌘⇧S のすべて保存・入れ物が離れる前の確かめ。「保存しない」なら確かめずに捨てる）
  const saveRef = useLatest(save);
  const surface = client.unsavedSurface;
  useEffect(
    () =>
      registerUnsaved({
        // 同じ表を 2 つのウィンドウで開いていても、変更は別々なので、開いた所ごとに分ける
        key: `${flag}\n${openId}`,
        surface,
        title: tab.name,
        dirty: () => editCounts(latest.current).total > 0,
        save: async () => ((await saveRef.current()) ? { ok: true, hash: null } : { ok: false }),
        stamp: () => stampOf(JSON.stringify(latest.current)),
        step: "confirm",
        exit: "ask",
        kept: () => false,
        discard: () => {
          const written = latest.current;
          latest.current = NO_EDITS;
          setEdits(NO_EDITS);
          return () => {
            latest.current = written;
            setEdits(written);
          };
        },
      }),
    [flag, surface, tab.name, openId],
  );

  const isTable = detail?.kind === "table";
  return {
    edits,
    counts,
    keyColumns,
    /** 書き換えられるか（テーブルで、読み取り専用でないか書き込むの間） */
    writable: isTable && (!connection.read_only || write.on),
    isTable,
    write,
    saving,
    error: action.error,
    change,
    save,
    discard,
  };
}

export type TableEditsState = ReturnType<typeof useTableEdits>;
