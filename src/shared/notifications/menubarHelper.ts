// メニューバーの補助コマンド（native/kickoff-menubar/main.swift）と話す形。メインが 1 行 1 JSON で送り・受ける。
// Swift の側の Command・MenuEntry・Dot・TitlePart と同じ形にする（変えるときは両方を同じコミットで直す）。
// 何を描くか・メニューに何を並べるかはここ（TS）で決め、補助コマンドは描くだけ（外観に合わせた色選びだけは描くときに補助コマンドがする）

/** 明るさごとの色（#rrggbb。補助コマンドが描くときのメニューバー・メニューの外観で選ぶ） */
export interface MenubarColorPair {
  dark: string;
  light: string;
}

/** アイコンの隅の色の点（右下は更新の印のために空ける） */
export interface MenubarHelperDot {
  corner: "topLeft" | "topRight" | "bottomLeft";
  color: MenubarColorPair;
}

/** アイコンの右の文字の一切れ（切れ目には空白が入る） */
export interface MenubarHelperTitlePart {
  text: string;
  /** null はメニューバーのふつうの文字の色 */
  color: MenubarColorPair | null;
}

/** メニューの 1 行 */
export type MenubarHelperMenuItem =
  | { kind: "separator" }
  | { kind: "header"; title: string }
  | {
      kind: "item";
      /** 選んだときに返す ID（null = 選べない行） */
      id: string | null;
      title: string;
      /** 右に小さく出す文（プロジェクトの名前。なければ null） */
      detail: string | null;
      /** 行の頭の色の点 */
      dot: MenubarColorPair | null;
      /** 行の頭の SF Symbols の名前 */
      symbol: string | null;
      /** ⌘ と合わせて出すキー（"," "q"。押すと選んだのと同じ） */
      shortcut: string | null;
      /**
       * 入れ子のメニュー（null = なし。あれば行は選べず、開くと並ぶ）。前の補助コマンドは知らない欄を読み飛ばし、
       * 新しい補助コマンドは欄がなくても null と読む（どちらの組み合わせでも読める）
       */
      submenu: MenubarHelperMenuItem[] | null;
    };

/** メイン → 補助コマンドの指示（いまの見た目とメニューの全部。届くたびに入れ替える） */
export interface MenubarHelperCommand {
  type: "state";
  dots: MenubarHelperDot[];
  /** 右下に更新の印を描くか */
  update: boolean;
  title: MenubarHelperTitlePart[];
  tooltip: string;
  menu: MenubarHelperMenuItem[];
}

/**
 * メイン → 補助コマンドの、その場かぎりの指示: メニューを開く（キーから会議の録音を始められず、置き場所を選んでもらうとき）。
 * 前の補助コマンドは state でない指示を読み飛ばすので、新しい指示を足しても互いに読める
 */
export interface MenubarHelperOpenMenu {
  type: "openMenu";
}

/** 補助コマンド → メインの出来事（メニューの行を選んだ） */
export interface MenubarHelperEvent {
  type: "select";
  id: string;
}
