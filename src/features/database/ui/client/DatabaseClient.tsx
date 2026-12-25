import "./DatabaseClient.css";
import { PanelLeftOpen, Table2 } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import type { DbConnection, DbObjectKind, DbObjectPath, DbRowFilter } from "@shared/database/types";
import { useShownHere } from "@/features/palette/ui";
import { dbConnectionRecentRef, dbTableRecentRef } from "@/features/database/ui/dbPaletteModel";
import { useDragSize } from "@/foundation/ui/kit/drag/useDragSize";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { cx } from "@/foundation/ui/lib/cx";
import { matchKeyOf } from "@/foundation/ui/commands";
import { closeTab, keepTab } from "@/features/database/ui/tabList";
import { databaseKeys } from "@/features/database/ui/keys";
import { useTabs } from "@/foundation/ui/kit/tabs/useTabs";
import { closeConnectionTabs, openErTab, openNoteTab, openNewSqlTab, openPreviewTab, openTableTab, setSqlConnection, tableTabKey, type DbClientTab, type DbClientTabs } from "@/features/database/ui/dbClientTabs";
import { storage } from "@/features/database/ui/storage";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { useDbConnections } from "@/features/database/ui/state/connectionsStore";
import { SideNote } from "@/features/notes/ui";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ConnectionMenu } from "@/features/database/ui/connection/ConnectionMenu";
import { openConnectionDialog, openCopyConnectionDialog, openImportConnectionDialog } from "@/features/database/ui/connection/connectionDialogs";
import { DbClientContext, type DbClientActions } from "@/features/database/ui/state/dbClientContext";
import { DbClientDialogs, type DbDialog } from "./DbClientDialogs";
import { DbHome } from "./DbHome";
import { DbInsideList, DbList } from "./DbList";
import { DbTabPages } from "./DbTabPage";
import { canCloseDbTab, takeGoneConnections } from "./dbTabClose";
import { insideAfterShown, insideAfterTab } from "./insideModel";
import { DB_MAIN_KEEP, dbClientLayout } from "./narrowModel";
import { useDbClientLayout } from "./useDbClientLayout";
import { dbSurfaceKey, type DbSurface } from "@/features/database/ui/state/surface";
import { useUnsavedSurface } from "@/foundation/ui/document/unsaved";
import { treeKey } from "@/features/database/ui/tree/treeKeys";
import { useDbClientTabs } from "@/features/database/ui/state/useDbClientTabs";
import { useDbClientRequests } from "@/features/database/ui/state/dbClientRequests";
import { createConnectionNote } from "@/features/database/ui/connection/dbNote";
import { DbBreadcrumb, DbTabStrip } from "./DbTabParts";
import { finishSession } from "@/features/database/ui/state/sqlSessions";
import { unsavedKey, unsavedTables } from "@/features/database/ui/state/tabFlags";

/**
 * DB クライアント（左に接続の一覧と木、右にタブ（テーブル・SQL））。プロジェクトの「DB」の画面・その別ウィンドウ・全 DB で同じものを使い、
 * 開いているタブと木の開き具合は置き場所（surface）ごとに覚える。worktree: SQLite のファイルを開く作業場所（null なら本体）。狭い所では左の一覧を隠し（左上のボタンで重ねて出す）、タブの上にパンくずを出す。
 * 表の変更は、入れ物が渡す未保存の登録簿の置き場所の名前（UnsavedSurfaceContext。なければ置き場所ごとの名前）で出す（入れ物が離れる前に聞く）。
 * inside: 全 DB の右（surface が all）で、全 DB の左で選んだ接続。渡せば左の一覧はその接続の中身だけにし、接続の一覧のホームも出さない（接続は全 DB の左に並ぶ）。
 * ほかの接続のタブを押したら、全 DB の左の選択をその接続へ移す（onSelect。タブは残す）。
 * shown: 利用者に見せている（表のタブのテーブルとその接続を ⌘K の「いま見ているもの」にする。全 DB は渡さない）
 */
export function DatabaseClient({ projectId, surface, worktree, inside, shown = false }: { projectId: number; surface: DbSurface; worktree: string | null; inside?: { connectionId: number; onSelect: (connectionId: number) => void }; shown?: boolean }) {
  const surfaceKey = dbSurfaceKey(surface);
  const unsavedSurface = useUnsavedSurface(`database:${surfaceKey}`);
  const connections = useDbConnections(projectId);
  const list = connections.data ?? [];
  const byId = new Map(list.map((c) => [c.id, c]));
  const insideConnection = inside === undefined ? undefined : byId.get(inside.connectionId);
  /** テーブル・列を探す接続（全 DB の右では選んだ接続だけ） */
  const findIn = inside === undefined ? list : insideConnection ? [insideConnection] : [];
  const { state, update: writeTabs } = useDbClientTabs(surfaceKey);
  // 聞いている間（閉じる前の確かめなど）に選び直されていてもよいよう、いまの選びと比べる
  const insideNow = useLatest(inside);
  /**
   * タブの並びを書き換える。全 DB の右で、表のタブが別の接続のものに替わったら（閉じて隣へ移る・タブを開くなども）、左の選択と木もその接続へ移す
   * （左で選び直しても表のタブは替わらないので、残った前の接続のタブで選択を引き戻さない）
   */
  const update = (fn: (s: DbClientTabs) => DbClientTabs) => {
    const { before, after } = writeTabs(fn);
    const follow = insideAfterShown(insideNow.current?.connectionId ?? null, before.active, after.tabs.find((t) => t.key === after.active) ?? null);
    if (follow !== null) insideNow.current?.onSelect(follow);
  };
  const [hidden, setHidden] = useSetting(storage.settings.listHidden);
  const [dialog, setDialog] = useState<DbDialog | null>(null);
  const [mainOnly, setMainOnly] = useState<ReadonlySet<number>>(new Set());
  const menu = useContextMenu<DbConnection>();
  const width = useDragSize({ setting: storage.settings.listWidth, min: 180, keep: DB_MAIN_KEEP });
  // 狭い所では左の一覧を自動で隠し（overlayList。重ねて出し、右にパンくず）、中身を狭い形にする（compact。テーブルの表示の切り替えはアイコンだけ・行の詳細は下に重ねる）
  const { ref: root, overlayList, compact } = useDbClientLayout(surface.kind, width.size);
  const [overlay, setOverlay] = useState(false);
  const tabs = useTabs({
    keys: state.tabs.map((t) => t.key),
    value: state.active,
    onChange: (key) => {
      update((s) => ({ ...s, active: key }));
      // 全 DB の右: 左で選び直したあと、表に出たままの前の接続のタブを押し直したときも、左の選択と木をその接続へ
      // （表のタブが替わったときは update も同じ所へ移すが、選び直しは同じ値なので往復しない）
      const follow = insideAfterTab(inside?.connectionId ?? null, state.tabs.find((t) => t.key === key));
      if (follow !== null) inside?.onSelect(follow);
    },
    label: "DB のタブ",
  });

  /** 接続を選ぶ（木で開いて一覧を出す） */
  const focusConnection = (connectionId: number) => {
    const open = readSetting(storage.settings.treeOpen(surfaceKey));
    if (!open.includes(treeKey.connection(connectionId))) writeSetting(storage.settings.treeOpen(surfaceKey), [...open, treeKey.connection(connectionId)]);
    // 描いたばかり（預けた頼み）だと並べ方がまだ測れていないので、その場で幅を測る
    if (dbClientLayout(surface.kind, root.current?.clientWidth ?? 0, width.size).overlayList) setOverlay(true);
    else setHidden(false);
  };

  // 消した接続のタブは閉じる（一覧が届いてから。タブが変わっても見直さない）
  const closeGoneTabs = useEffectEvent(() => {
    const gone = takeGoneConnections(surfaceKey, state.tabs, (id) => byId.has(id));
    if (gone.length > 0) update((s) => gone.reduce(closeConnectionTabs, s));
  });
  useEffect(() => {
    if (connections.data) closeGoneTabs();
  }, [connections.data]);

  /** テーブルのタブを開く（接続は ID だけ見る。⌘K の頼みは接続の一覧が届く前にも来る） */
  const openTableOf = (connectionId: number, path: DbObjectPath, name: string, object: DbObjectKind, filter?: DbRowFilter, preview?: boolean) => {
    const tab = { key: tableTabKey(connectionId, path, name, object), kind: "table" as const, connection_id: connectionId, path, name, object, ...(filter ? { filter } : {}) };
    // 仮のタブは、保存していない変更があれば置き換えずに残す
    update((s) => (preview ? openPreviewTab(s, tab, (key) => unsavedTables.has(unsavedKey(surfaceKey, key))) : openTableTab(s, tab)));
    setOverlay(false);
  };

  /** 新しい SQL のタブを開く（sql があれば書きかけに書いてからタブを足す。接続の一覧が届く前にも呼べる） */
  const openSqlOf = (connectionId: number, sql?: string) => {
    update((s) => {
      const next = openNewSqlTab(s, connectionId); // SQL のタブは開いたときに書きかけを読むので、タブを足す前に書いておく
      if (sql && next.active) writeSetting(storage.settings.sqlDraft(`${surfaceKey}:${next.active}`), sql);
      return next;
    });
    setOverlay(false);
  };

  const actions: DbClientActions = {
    projectId,
    surfaceKey,
    unsavedSurface,
    narrow: compact,
    worktreeOf: (id) => (mainOnly.has(id) ? null : worktree),
    openMain: (id) => setMainOnly((s) => new Set([...s, id])),
    openTable: (c, path, name, object, filter, preview) => openTableOf(c.id, path, name, object, filter, preview),
    openSql: (c, sql) => openSqlOf(c.id, sql),
    switchSqlConnection: async (tabKey, c) => {
      const tab = state.tabs.find((t) => t.key === tabKey);
      const old = tab && byId.get(tab.connection_id);
      if (old && !(await finishSession(projectId, old, tabKey))) return;
      // 聞いている間にタブが変わっていてもよいよう、いまの値から替える
      update((s) => setSqlConnection(s, tabKey, c.id));
    },
    openEr: (c, path, focus) => {
      update((s) => openErTab(s, c.id, path, focus));
      setOverlay(false);
    },
    editConnection: (connection) => openConnectionDialog({ projectId, connection, worktree }),
    openNote: (c) => void openConnectionNote(c),
    showFailure: (failure) => setDialog({ kind: "failure", failure }),
    showPrep: (target) => setDialog({ kind: "prep", target }),
  };

  // Docker の画面の「DB で開く」・⌘K の「DB の接続」から: 接続を選ぶ。Docker からは案を選んで取り込みの画面を開く。
  // 全 DB の左の行の右クリックから: 接続を選んだあとに SQL・ER 図・手順ノートのタブを開く。⌘K の「DB のテーブル」から: テーブルのタブを開く
  useDbClientRequests(surfaceKey, (r) => {
    switch (r.kind) {
      case "import":
        // 取り込んだ接続を木で開くのは、ここから来たときだけ（一覧の見出しから取り込んだときは、木を開いてつながない）
        return openImportConnectionDialog({ projectId, preselect: r.candidate, onImported: (c) => focusConnection(c.id) });
      case "focus":
        return focusConnection(r.connectionId);
      case "sql":
        return actions.openSql(r.connection);
      case "er":
        return actions.openEr(r.connection, r.path, r.focus);
      case "note":
        return actions.openNote(r.connection);
      case "table":
        return openTableOf(r.connectionId, r.path, r.name, r.object);
      case "sqlDraft":
        return openSqlOf(r.connectionId, r.sql);
    }
  });

  /** 接続の手順ノートをタブで開く（なければ作ってから。作るのをやめたら何もしない） */
  const openConnectionNote = async (c: DbConnection) => {
    const path = c.note_path ?? (await createConnectionNote(projectId, c));
    if (!path) return;
    // 作るダイアログの間にタブが変わっていてもよいよう、いまの値から開く
    update((s) => openNoteTab(s, c.id, path));
    setOverlay(false);
  };

  /** タブを閉じる（閉じる前の確かめは種類ごと。やめたら閉じない） */
  const closeDbTab = async (tab: DbClientTab) => {
    if (await canCloseDbTab({ projectId, surfaceKey, connection: byId.get(tab.connection_id) }, tab)) update((s) => closeTab(s, tab.key));
  };

  const active = state.tabs.find((t) => t.key === state.active) ?? null;
  // 見せている間は、表のタブのテーブルとその接続を ⌘K の「いま見ているもの」にする（最近開いたものから除く）
  const shownTable = shown && active?.kind === "table" ? active : null;
  useShownHere(shownTable && dbTableRecentRef(projectId, { connectionId: shownTable.connection_id, path: shownTable.path, name: shownTable.name, object: shownTable.object }, actions.worktreeOf(shownTable.connection_id)));
  useShownHere(shown && active ? dbConnectionRecentRef(projectId, active.connection_id, actions.worktreeOf(active.connection_id)) : null);
  const listShown = overlayList ? overlay : !hidden;

  return (
    <DbClientContext.Provider value={actions}>
      <div
        ref={root}
        className={cx("db-client tool-frame", compact && "narrow")}
        // テーブル・列を探すキー（databaseKeys.find。既定 ⌘⇧O）: ピントがこの DB クライアントの中にあるとき
        onKeyDown={(e) => {
          if (findIn.length > 0 && matchKeyOf(e, databaseKeys.find)) {
            e.preventDefault();
            setDialog({ kind: "find" });
          }
        }}
      >
        {listShown && inside !== undefined && (
          <DbInsideList
            connection={insideConnection}
            loaded={Boolean(connections.data)}
            error={connections.error}
            narrow={overlayList}
            width={width}
            onFind={() => setDialog({ kind: "find" })}
            onHide={() => (overlayList ? setOverlay(false) : setHidden(true))}
          />
        )}
        {listShown && inside === undefined && (
          <DbList
            projectId={projectId}
            connections={list}
            loaded={Boolean(connections.data)}
            error={connections.error}
            narrow={overlayList}
            width={width}
            onAdd={() => actions.editConnection(null)}
            onImport={() => openImportConnectionDialog({ projectId })}
            onCopy={() => openCopyConnectionDialog({ projectId })}
            onFind={() => setDialog({ kind: "find" })}
            onHide={() => (overlayList ? setOverlay(false) : setHidden(true))}
            onConnectionMenu={(e, c) => menu.open(e, c)}
          />
        )}
        <section className="db-main">
          <DbTabStrip
            tabs={tabs}
            state={state}
            connectionOf={(id) => byId.get(id)}
            surfaceKey={surfaceKey}
            start={!listShown && <IconButton icon={PanelLeftOpen} label={inside === undefined ? "接続の一覧を表示" : "テーブルの一覧を表示"} onClick={() => (overlayList ? setOverlay(true) : setHidden(false))} />}
            onPin={(key) => update((s) => keepTab(s, key))}
            onClose={(t) => void closeDbTab(t)}
          />
          {active && <DbBreadcrumb tab={active} connection={byId.get(active.connection_id)} narrow={overlayList} onOverlay={() => setOverlay(true)} />}
          <div className="db-tab-body">
            <DbTabPages tabs={tabs} state={state} connectionOf={(id) => byId.get(id)} update={update} note={(path, onRenamed) => <SideNote projectId={projectId} area="notes" path={path} chatId={null} sidebarButton onRenamed={onRenamed} />} />
            {!active && connections.data && inside !== undefined && (
              <EmptyState icon={Table2} title="テーブルを選んでください">
                <p>左の木からテーブル・ビューを選ぶと、ここにタブで開きます。SQL・ER 図・手順ノートは、全 DB の左の接続の行の右クリックから開けます。</p>
              </EmptyState>
            )}
            {!active && connections.data && inside === undefined && (
              <DbHome
                projectId={projectId}
                connections={list}
                onOpen={(c) => focusConnection(c.id)}
                onMenu={(e, c) => menu.open(e, c)}
                onAdd={() => actions.editConnection(null)}
              />
            )}
          </div>
        </section>
        {menu.menu && <ConnectionMenu at={menu.menu.at} connection={menu.menu.value} actions={{ ...actions, focus: (c) => focusConnection(c.id) }} onClose={menu.close} />}
        <DbClientDialogs dialog={dialog} onChange={setDialog} projectId={projectId} connections={list} findIn={findIn} activeTab={active} onNote={(c) => void openConnectionNote(c)} />
      </div>
    </DbClientContext.Provider>
  );
}
