// sidebar の画面の保存（キーは kickoff:sidebar:<名前の kebab>。chatList から移したものは storedAs で前のキー kickoff:chatList:<…> のまま。ほかの機能が読むものは ui/index.ts から出す）
import { choice, defineSettings, flag, namedViews, number, record, single, text } from "@/foundation/ui/storage";
import { PANE_BUTTON_ACTIONS } from "@shared/foundation/paneButton";
import { DEFAULT_SIDEBAR_VIEWS } from "./initialViews";

export const storage = defineSettings("sidebar", {
  /** サイドバーを開いているか（"1" / "0"。起動直後の骨組み public/boot.js も同じキーと値を直接読む） */
  open: flag(true),
  /** プロジェクトの見出しのカードに、名前の前のアイコン（印）を出すか（見出しの右クリックの「アイコンを表示」。全プロジェクトで共通。出さなければ名前に幅を回す） */
  headIcon: flag(true),
  width: number(294),
  /** 開閉のボタン（見出しの右端・閉じているときの左上）のアイコンを押したときの動き（toggle = 開閉する / window = 別ウィンドウで開く。▾・右クリックのメニューの「既定の動き」） */
  buttonAction: choice(PANE_BUTTON_ACTIONS, "toggle"),
  /** サイドバーの別ウィンドウを、ほかのアプリのウィンドウより前に固定するか（別ウィンドウの見出しのピン。閉じて開き直しても続ける） */
  windowOnTop: flag(),
  /** プロジェクトの並べ方（stack = 縦並び / slide = 横スライド / rail = 縦スライド。初めは縦スライド） */
  layout: choice(["slide", "stack", "rail"], "rail"),
  /** しまった（アーカイブした）プロジェクトもサイドバーの下に出すか */
  showArchivedProjects: flag(),
  // ここから 4 つは、サイドバーしか読まないので sidebar が持つ（設定の持ち主の決まりは chatList の AGENTS.md）。
  // chatList から移したので、キーは前のまま（storedAs。利用者が選んだ値を引き継ぐ。キーが変わると起動したときに消える）
  /** プロジェクトのカードを 1 行で出すか（名前だけにして、チャット数の行を隠す） */
  projectCompact: single(flag(), { storedAs: "chatList:project-compact" }),
  /** チャットの行を 1 行で出すか（2 行目のブランチを隠す） */
  chatCompact: single(flag(true), { storedAs: "chatList:compact" }),
  /** アーカイブ済みのチャットを出すか（パネルのタブは chatPanel:show-archived で別。ボードのアーカイブの絞り込み（board の見え方）とは連動しない。初めは隠す） */
  showArchivedChats: single(flag(false), { storedAs: "chatList:show-archived" }),
  /** グループ別・作業場所別のまとまりの見出しに色を付けるか（タスクの状態別は付けない）（パネルのタブのまとまりと同じ色。初めは付ける。chatList の bucketHues.ts） */
  bucketColors: single(flag(true), { storedAs: "chatList:bucket-colors" }),
  /** 上の「新しいチャット」の行を出すか（隠しても ⌘N・見出しの＋・右クリックで始められる） */
  newChatShown: flag(true),
  /** 上の「検索」の行を出すか（隠しても ⌘K で開ける） */
  searchShown: flag(true),
  /** 上の「全」の行（projects の表 allViews の id）ごとに出すか（既定と違うものだけ。ないものは表の defaultShown。allViewRowsModel.ts） */
  allViewsShown: record((v): v is boolean => typeof v === "boolean"),
  /** プロジェクトごとに最後に見ていた画面（URL のハッシュ。横スライドで戻ってきたときに開く。アプリを閉じるまで） */
  lastHashByProject: single(record((v): v is string => typeof v === "string"), { ids: true, session: true }),
  /** 要対応（回答待ち・未読・失敗）のチャットに目を向けるか（初めはオン = 一覧の上に × プロジェクト別） */
  waitingOnly: flag(true),
  /** 要対応がオンのときの出し方（only = 要対応だけ / top = 一覧の上に / project = プロジェクト内の上に。初めは一覧の上に） */
  waitingScope: choice(["only", "top", "project"], "top"),
  /** 要対応がオンのときの並べ方（project = プロジェクト別 / status = 状態順。プロジェクト内の上には project だけ） */
  waitingOrder: choice(["project", "status"], "project"),
  savedViews: namedViews(DEFAULT_SIDEBAR_VIEWS),
  /**
   * 最後に選んだサイドバーのビュー（ID。⚙ のポップオーバーの「上書き」の先。まだ一度も選んでいなければ ""。そのときは最初のビュー（初めは標準）を当てる）
   */
  viewSelected: text(),
});
