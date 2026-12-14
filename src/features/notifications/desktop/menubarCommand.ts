// メニューバーの補助コマンドへの指示を作る（純粋。Electron に依らない）: コアの材料（MenubarSnapshot）から、隅の点・右の文字・ツールチップ・メニューの並びを決める。
// 補助コマンド（native/kickoff-menubar/main.swift）は描くだけなので、何を出すかの判断はすべてここに置く
import { EMPTY_CORNER_COUNTS, type CornerColumn } from "@shared/chat/stateCounts";
import { MENUBAR_COUNT_ORDER, type MenubarSnapshot } from "@shared/notifications/menubar";
import type { MenubarHelperCommand, MenubarHelperMenuItem } from "@shared/notifications/menubarHelper";
import { menubarModel, type MenubarModel } from "@shared/notifications/menubarModel";
import { STATE_BADGE_COLUMNS, STATE_BADGE_LAYOUT } from "@shared/notifications/stateBadges";
import { menubarActionId, type MenubarAction } from "./menubarActions";
import { MENUBAR_STATE_COLORS } from "./menubarColors";

/** 更新の印に使う SF Symbols（Pin シリーズの「新しいバージョン X があります…」と同じ絵） */
const UPDATE_SYMBOL = "arrow.down.circle.fill";

export interface MenubarCommandInput {
  /** コアの材料（届く前は null = 点も数もなく、一覧は空） */
  snapshot: MenubarSnapshot | null;
  /** 知らせる新しい版（なければ null） */
  update: { version: string } | null;
  /** 開発版か（製品版と並んだときに見分ける） */
  dev: boolean;
  /** ほかの機能が足した行（並び順に、メニューの先頭 = チャットの一覧の前に出す。空ならチャットの一覧からのメニューだけ） */
  contributed: readonly { source: string; items: readonly MenubarHelperMenuItem[] }[];
}

const SEPARATOR: MenubarHelperMenuItem = { kind: "separator" };

type HelperItem = Extract<MenubarHelperMenuItem, { kind: "item" }>;
type ItemExtra = Partial<Pick<HelperItem, "detail" | "dot" | "symbol" | "shortcut">>;

/** 選べる行（action を ID にして渡し、選ばれたら menubarActionOf で読み戻す） */
function actionItem(action: MenubarAction, title: string, extra: ItemExtra = {}): HelperItem {
  return { kind: "item", id: menubarActionId(action), title, detail: null, dot: null, symbol: null, shortcut: null, submenu: null, ...extra };
}

/** 選べない行 */
const disabledItem = (title: string): HelperItem => ({ kind: "item", id: null, title, detail: null, dot: null, symbol: null, shortcut: null, submenu: null });

/**
 * ほかの機能が足した行の ID を、足した機能の名前で包む（入れ子の中も）。選ばれたら menubarActionOf が読み戻し、その機能に元の ID を渡す
 * （機能どうしで ID が重なっても取り違えない。メニューを開いている間に指示が変わっても、開いていたときの行で動く）
 */
function contributedItems(source: string, items: readonly MenubarHelperMenuItem[]): MenubarHelperMenuItem[] {
  return items.map((item) => {
    if (item.kind !== "item") return item;
    return {
      ...item,
      id: item.id === null ? null : menubarActionId({ kind: "contributed", source, id: item.id }),
      submenu: item.submenu === null ? null : contributedItems(source, item.submenu),
    };
  });
}

/** チャットの一覧の部分（見出し・行・「ほか N 件…」。空なら選べない 1 行） */
function chatItems(model: MenubarModel | null, byStatus: boolean): MenubarHelperMenuItem[] {
  if (!model || model.sections.length === 0) return [disabledItem("待っているチャットはありません")];
  return model.sections.flatMap((section) => [
    { kind: "header", title: section.label } as const,
    ...section.rows.map((row) =>
      // 名前は一覧の決め方（menubarModel）が切ってタスクの番号と状態を添えたもの
      actionItem({ kind: "openChat", projectId: row.projectId, chatId: row.chatId }, row.title, {
        dot: MENUBAR_STATE_COLORS[row.column],
        // 状態ごとの見出しの下では、どのプロジェクトのチャットかを右に出す（プロジェクトごとなら見出しで分かる）
        detail: byStatus ? row.projectName : null,
      }),
    ),
    // 状態ごとなら全プロジェクトのボード、プロジェクトごとならそのプロジェクトのボード
    ...(section.more > 0 ? [actionItem({ kind: "board", projectId: section.projectId }, `ほか ${section.more} 件…`)] : []),
  ]);
}

/** メニューの並び（新しい版・ほかの機能が足した行・チャットの一覧・開く・設定・終了） */
function menubarMenu(input: MenubarCommandInput, model: MenubarModel | null): MenubarHelperMenuItem[] {
  const common = input.snapshot?.projects.find((p) => p.common) ?? null;
  // 足した機能ごとに区切り線で分ける（行のない機能は出さない）
  const contributed = input.contributed.filter((c) => c.items.length > 0).flatMap((c) => [...contributedItems(c.source, c.items), SEPARATOR]);
  return [
    ...(input.update ? [actionItem({ kind: "checkUpdates" }, `新しいバージョン ${input.update.version} があります…`, { symbol: UPDATE_SYMBOL }), SEPARATOR] : []),
    ...contributed,
    ...chatItems(model, (input.snapshot?.prefs.order ?? "status") === "status"),
    SEPARATOR,
    actionItem({ kind: "open" }, "Kickoff を開く"),
    // 共通のプロジェクトがまだ分からない（コアの材料が届く前）ときは選べない
    common ? actionItem({ kind: "newChat", projectId: common.id }, "新しいチャット（共通）") : disabledItem("新しいチャット（共通）"),
    SEPARATOR,
    actionItem({ kind: "settings" }, "設定…", { shortcut: "," }),
    actionItem({ kind: "checkUpdates" }, "アップデートを確認…"),
    SEPARATOR,
    actionItem({ kind: "quit" }, "Kickoff を終了", { shortcut: "q" }),
  ];
}

/** 補助コマンドへの指示（届いた材料・更新の様子が変わるたびに作り直して送る） */
export function menubarCommand(input: MenubarCommandInput): MenubarHelperCommand {
  const model = input.snapshot ? menubarModel(input.snapshot) : null;
  const counts = model?.counts ?? EMPTY_CORNER_COUNTS;
  const shown: readonly CornerColumn[] = input.snapshot?.prefs.counts ?? [];
  // 点は数を出す設定に関係なく出す（アイコンだけでも、作業中・回答待ち・未読があると分かるように）
  const dots = STATE_BADGE_COLUMNS.filter((column) => counts[column] > 0).map((column) => ({ corner: STATE_BADGE_LAYOUT[column].corner, color: MENUBAR_STATE_COLORS[column] }));
  const numbers = MENUBAR_COUNT_ORDER.filter((column) => shown.includes(column) && counts[column] > 0).map((column) => ({ text: String(counts[column]), color: MENUBAR_STATE_COLORS[column] }));
  return {
    type: "state",
    dots,
    update: input.update !== null,
    title: input.dev ? [...numbers, { text: "DEV", color: null }] : numbers,
    tooltip: input.dev ? "Kickoff Dev" : input.update ? `Kickoff（新しいバージョン ${input.update.version} があります）` : "Kickoff",
    menu: menubarMenu(input, model),
  };
}
