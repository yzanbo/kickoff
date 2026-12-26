// Electron の IPC の取り決め: 画面に出すネイティブ機能（window.kickoff）の表の部品と、土台のまとまりの表 FOUNDATION_IPC。
// 機能のまとまりは src/shared/<機能>/ipc.ts の表（IpcTableMap に declare module で型を足す）、全部を並べた NATIVE_API は src/app/shared/ipc.ts。
// preload はその表から window.kickoff を作り（foundation/desktop/preload/nativeApi.ts）、メインは表の型どおりに登録する（foundation/desktop/ipc/register.ts）。
// 名前や形が食い違えば typecheck で分かる。値は種類だけ（zod・Electron・Node に依存しない。サンドボックスの preload にも束ねるため）
import type { TapModifier } from "@shared/foundation/doubleTap";
import type { AppMenuItemSpec, AppMenuPassKey, AppMenuSequenceKey } from "./appMenu";
import type { CoreStatus } from "./core";
import type { ExternalBrowserId, ExternalBrowserSetting, ExternalTerminalId } from "./externalApps";
import type { LeaveFinish, LeaveReply, LeaveRequest, LeaveScope } from "./leave";
import type { LoginItemState } from "./loginItem";
import type { NotifyRequest, NotifyResult, StateBadges } from "./notifications";
import type { ThemeChoice } from "@shared/foundation/theme/backgrounds";

/** 呼び方の種類: invoke = 画面から呼んで返事を待つ / send = 画面から送るだけ（返事なし） / event = メインから画面への知らせ */
export type IpcKind = "invoke" | "send" | "event";

/** 型だけを運ぶ印（実体はない） */
declare const types: unique symbol;

/** 画面から呼んで、返事（戻り値）を待つもの（ipcRenderer.invoke ↔ ipcMain.handle） */
export interface InvokeSpec<A extends unknown[] = unknown[], R = unknown> {
  readonly kind: "invoke";
  readonly [types]?: { args: A; result: R };
}

/** 画面から送るだけのもの（ipcRenderer.send ↔ ipcMain.on）。細かく何度も届くもの（ターミナルの入力など） */
export interface SendSpec<A extends unknown[] = unknown[]> {
  readonly kind: "send";
  readonly [types]?: { args: A };
}

/** メインから画面への知らせ（webContents.send ↔ ipcRenderer.on）。画面の名前は on… */
export interface EventSpec<A extends unknown[] = unknown[]> {
  readonly kind: "event";
  readonly [types]?: { args: A };
}

type Spec = InvokeSpec | SendSpec | EventSpec;
/** まとまり → 名前 → 種類の表（土台と機能の ipc.ts が satisfies で書く） */
export type IpcTable = Record<string, Record<string, Spec>>;

// 型の引数は必ず書く（省くと、表の型（satisfies）から unknown[] と推論されてしまう）
export const invoke = <A extends unknown[], R = void>(): InvokeSpec<A, R> => ({ kind: "invoke" });
export const send = <A extends unknown[]>(): SendSpec<A> => ({ kind: "send" });
export const event = <A extends unknown[]>(): EventSpec<A> => ({ kind: "event" });

/** フォルダを選ぶダイアログの文（message: ダイアログの上に出す説明。省けば title / buttonLabel: 決めるボタンの名前 / defaultPath: 初めに開くフォルダ） */
export interface PickFolderOptions {
  message?: string;
  buttonLabel?: string;
  defaultPath?: string;
}

/** 土台が処理を持つネイティブ機能の一覧（まとまり → 名前）。デスクトップアプリでだけある（スマホのブラウザでは window.kickoff がない） */
export const FOUNDATION_IPC = {
  /** ネイティブのダイアログ */
  dialog: {
    /** フォルダを 1 つ選ぶ（やめたら null）。macOS のダイアログは title を出さないので、何のために選ぶかは options.message（ダイアログの上の文）と buttonLabel で伝える */
    pickFolder: invoke<[title?: string, options?: PickFolderOptions], string | null>(),
    /** 参照資料にするフォルダ・ファイルを選ぶ（複数可。やめたら空） */
    pickReferences: invoke<[], string[]>(),
  },
  /** Kickoff の画面の一部（チャットの画面の右の欄の変更・ファイル・サブエージェント、サイドバー、チャット欄とそのタブ）を、別のウィンドウで開く */
  windows: {
    /**
     * 画面の route（"/popout/…" で始まる URL のハッシュ）を、別のウィンドウで開く。同じもの（key = 画面の popoutKey が同じもの）がもう開いていれば、それを前に出す。
     * at: 新しく開くときの、ウィンドウの最初のタブの左上の画面の位置（タブをウィンドウの外へドラッグして離した所から、つかんだ位置のずれを引いたもの。
     * 新しいウィンドウのタブが、離したときのタブとぴったり重なるように置く。null ならいつもの置き方）。
     * 返り値は、もう開いていたか（true なら、route はそのウィンドウの URL にはならない）
     */
    openPopout: invoke<[route: string, key: string, title: string, at: { x: number; y: number } | null], boolean>(),
    /** メインのウィンドウを前に出す（別ウィンドウから、メインの会話のその場所へ移る・チャット欄に入れるとき） */
    focusMain: invoke<[]>(),
    /** メインのウィンドウが閉じていれば開く（開いていれば何もしない。どのウィンドウに見せて前に出すかを、メインのウィンドウの画面が決める頼みのとき） */
    openMain: invoke<[]>(),
    /** 呼んだ別ウィンドウを、閉じ方を聞かずに閉じる（子チャットのウィンドウの最小化・閉じ方を選んだあと・右の欄に戻すとき） */
    closeSelf: invoke<[]>(),
    /** 呼んだ別ウィンドウを、✕ を押したのと同じに閉じる（タブのない別ウィンドウの ⌘W。閉じ方を聞く種類は onCloseRequested で聞く。メインのウィンドウは閉じない） */
    requestClose: invoke<[]>(),
    /** 呼んだ別ウィンドウを、ほかのアプリのウィンドウより前に固定する・外す（メインのウィンドウから呼んでも何もしない） */
    setAlwaysOnTop: invoke<[on: boolean]>(),
    /** 呼んだ別ウィンドウの名前を変える（中身の名前が変わったとき。メインのウィンドウから呼んでも何もしない） */
    setTitle: invoke<[title: string]>(),
    // 呼んだ別ウィンドウが、いま見せているものの見分け（意味は使う側が決める。null なら何も見せていない）
    setShowing: invoke<[key: string | null]>(),
    // key のものを見せている別ウィンドウを前に出し、その route を返す（なければ null）
    focusShowing: invoke<[key: string], string | null>(),
    /** ✕・⌘W で閉じようとした（子チャット・チャット欄のウィンドウ。メインプロセスが閉じるのを止めて知らせ、画面が閉じ方を聞く・状態を戻す） */
    onCloseRequested: event<[]>(),
    /**
     * 呼んだ画面のその範囲（CSS の px）を撮って、縮めた画像の data URL を返す（タブをドラッグするときに付いて動く小さなサムネイル。撮れなければ null）
     */
    captureRegion: invoke<[rect: { x: number; y: number; width: number; height: number }], string | null>(),
    /** 別ウィンドウが閉じた（メインのウィンドウへ。route は開いたときの行き先。落ちた・スクリプトで閉じたなど、画面が知らせられずに閉じたときも届く） */
    onPopoutClosed: event<[route: string]>(),
    /** 開いている別ウィンドウの route の一覧（どのウィンドウからも。流れの中のカードの「別ウィンドウで表示中」） */
    listPopouts: invoke<[], string[]>(),
    /** 開いている別ウィンドウが変わった（開いた・閉じた。メインのウィンドウと全部の別ウィンドウへ、いまの一覧を丸ごと） */
    onPopoutsChanged: event<[routes: string[]]>(),
  },
  /** ウィンドウをまたぐ書きかけの確かめ（アプリを終える・本体を閉じる・更新の前。メインが頼み、画面が答える） */
  leave: {
    /** メインからの頼み（window = このウィンドウの番号・id = 頼みの番号。返事が来るまで同じ番号で送り直すので、画面は 1 回だけ行う） */
    onRequest: event<[window: number, id: number, request: LeaveRequest]>(),
    /** 頼みへの返事 */
    reply: send<[id: number, reply: LeaveReply]>(),
    /** 呼んだウィンドウのほかで開いている、作業場所（root）の paths の中の書きかけのあるファイル（なければ null。返事のないウィンドウを待つのをやめたら失敗） */
    dirtyFile: invoke<[root: string, paths: string[]], string | null>(),
    /** 画面の仕事（タスクを消すなど）の前に、全部のウィンドウの範囲の中の書きかけを確かめる。進んでよければ入力を止めたまま番号を返す（やめたら null）。番号は finish で必ず終える */
    prepare: invoke<[scope: LeaveScope, action: string], number | null>(),
    /** prepare の番号の仕事を終える */
    finish: invoke<[id: number, how: LeaveFinish]>(),
  },
  /** アプリの外で開く（Finder・VS Code・外部のターミナル・ブラウザ） */
  externalApps: {
    /** ファイル・フォルダを既定のアプリで開く（フォルダは Finder） */
    openPath: invoke<[path: string]>(),
    /** ファイル・フォルダを Finder で表示する（入っているフォルダを開いて選ぶ） */
    revealPath: invoke<[path: string]>(),
    /** ファイルをクリップボードに入れる（Finder・ほかのアプリ・入力欄に、ファイルとして貼れる形。ないパス・フォルダは断る） */
    copyFile: invoke<[path: string]>(),
    /** ファイルをクイックルック（Finder のスペースキーと同じパネル）で見る。呼んだウィンドウの上に出す（macOS だけ。ほかの OS・ないパスは断る） */
    quickLook: invoke<[path: string]>(),
    /** ファイル・フォルダを macOS のゴミ箱へ入れる（Finder の「ゴミ箱に入れる」と同じで、Finder から戻せる。ないパス・入れられない場所は断る） */
    trashPath: invoke<[path: string]>(),
    /** VS Code でファイル・フォルダを開く（line があればその行へ） */
    openInVSCode: invoke<[path: string, line?: number]>(),
    /** この Mac に入っている外部のターミナル */
    terminals: invoke<[], ExternalTerminalId[]>(),
    /** 外部のターミナル（省くと Terminal.app）で、そのフォルダを開く */
    openTerminal: invoke<[dir: string, terminal?: ExternalTerminalId]>(),
    /** この Mac に入っている外部のブラウザ */
    browsers: invoke<[], ExternalBrowserId[]>(),
    /**
     * 外部のブラウザ（省くと Chrome。default は macOS の既定のブラウザ）でページを開く（url がない・http(s) でなければ空の新しいタブ）。
     * 選んだブラウザで開けなければ既定のブラウザで開く
     */
    openBrowser: invoke<[url?: string, browser?: ExternalBrowserSetting]>(),
    /** macOS の既定のブラウザの名前（「Safari」など。設定・確認の画面・右クリックの「既定のブラウザ（Safari）」に添える。分からなければ null） */
    defaultBrowserName: invoke<[], string | null>(),
    /**
     * 既定のブラウザで http(s) のページを開く（メインは URL を読み直し、http(s) でなければ断る。新しいウィンドウの要求では開かない）。
     * 画面のリンクはリンクを開く関数（linkOpen.ts の openLink）から openBrowser で開くので、これを呼ぶのは決まった URL だけ（更新のページ）
     */
    openWebUrl: invoke<[url: string]>(),
  },
  /**
   * 内蔵ターミナル（パネルのタブ）。シェルはコアで動き、画面はコアの API（POST /api/terminals・WebSocket）で直接つなぐ。
   * メインプロセスは画面の生き死にだけを見る（このまとまりがあることが、Mac のアプリでターミナルを使える印）
   */
  terminal: {
    /** この画面の持ち主の印（wc:<WebContents の ID>）。呼んだ画面が消えた・読み込み直したら、メインがその持ち主のシェルを止める */
    owner: invoke<[], string>(),
  },
  /** Mac の通知 */
  notifications: {
    /** 通知を出す（chat を渡すと、押したときにそのチャットを開く）。届かなかったら理由を返す */
    notify: invoke<[request: NotifyRequest], NotifyResult>(),
    /** Mac の「システム設定 → 通知」を開く（Kickoff の通知を許可する・出し方を変える） */
    openSettings: invoke<[]>(),
    /** Dock の元のアイコン（Kickoff の .app のアイコンの PNG の data URL。取れなければ null）。状態の数を描き込む下地 */
    dockIconBase: invoke<[], string | null>(),
    /** Dock のアイコンを差し替える（PNG の data URL）。null で元のアイコンに戻す */
    setDockIcon: send<[dataUrl: string | null]>(),
    /** メインのウィンドウで数えた状態。Dock の絵とは独立して渡す */
    setStateBadges: send<[badges: StateBadges]>(),
    /** 通知が押されて、そのチャットを開くとき（Kickoff を起動し直したあとに、前の通知が押されたときも） */
    onOpenChat: event<[projectId: number, chatId: number]>(),
    /** CI の失敗の通知が押されて、その実行を CI の画面で開くとき */
    onOpenCi: event<[projectId: number, runId: number]>(),
    /** スマホで頼んだ片付けの通知が押されて、そのプロジェクトのチャットの一覧を開くとき */
    onOpenProject: event<[projectId: number]>(),
  },
  /** ログイン時に起動するか（macOS・Windows とも app.setLoginItemSettings。値は OS の設定をそのまま読む） */
  loginItem: {
    get: invoke<[], LoginItemState>(),
    /** 切り替えて、切り替えたあとの様子を返す（切り替えられない版では変えない） */
    set: invoke<[openAtLogin: boolean], LoginItemState>(),
  },
  /** アプリのメニュー（Mac のメニューバー）の、画面の操作を呼ぶ項目（タブを閉じるなど。名前といまのキーは画面のキーの登録の一覧から） */
  appMenu: {
    /**
     * 画面の操作の項目と、入れ子の文書が使わなかったときに画面へ戻すキーを置き直す（画面を読み込んだとき・キーを変えたとき。
     * どのウィンドウも同じものを送る。同じ中身なら作り直さない）
     */
    /** taps は、修飾キー 2 回のキーがある修飾キー（入れ子の文書の中で押したのをメインが数えて onDoubleTap で返す） */
    setItems: send<[items: AppMenuItemSpec[], passKeys: AppMenuPassKey[], taps: TapModifier[]]>(),
    /** 2 つ続けるキーの 2 つ目を待ち始めた・やめた（待っている間は、このウィンドウの入れ子の文書の中で押したキーをメインが文書より先に受けて onSequenceKey で返す） */
    setKeyWait: send<[waiting: boolean]>(),
    /** 項目が選ばれた・ページの中で押したキーがメニューに届いた（ピントのあるウィンドウへ。id は項目の id） */
    onRun: event<[id: string]>(),
    /** 入れ子の文書が使わなかったキーが、隠した項目に届いた（ピントのあるウィンドウへ。キーの書き方） */
    onPassedKey: event<[combo: string]>(),
    /** 2 つ続けるキーの 2 つ目を待っている間に、入れ子の文書の中で押したキー（その文書のあるウィンドウへ。1 つ目は戻すキーで届く） */
    onSequenceKey: event<[key: AppMenuSequenceKey]>(),
    /** 入れ子の文書の中で、修飾キー 2 回のキーがある修飾キーを 2 回押した（その文書のあるウィンドウへ） */
    onDoubleTap: event<[mod: TapModifier]>(),
  },
  /** 見た目（ウィンドウの地の色） */
  appearance: {
    /** 選んでいるテーマ（起動したとき・選び直したとき）。メインが覚えて、次の起動のウィンドウの地の色と、開いているウィンドウの地の色に使う */
    setTheme: send<[theme: ThemeChoice]>(),
  },
  /** Kickoff のコア（別のプロセス）の様子と、落ちた・応答しないときの操作（コアの状態の知らせ） */
  core: {
    /** いまの様子（画面を読み込んだとき） */
    state: invoke<[], CoreStatus>(),
    /** 起動し直す（止まった・応答しないとき。応答しないコアは止めて、終わったのを確かめてから作り直す） */
    restart: invoke<[]>(),
    /** 応答しないまま待つ（知らせを閉じ、また 30 秒応答しなければ聞く） */
    wait: invoke<[]>(),
    /** DB をいちばん新しい控えに戻して、コアを起動し直す（メインが確かめのダイアログを出す。戻せたら画面を読み込み直す。やめたら null、戻せなければそのわけ） */
    restoreBackup: invoke<[], string | null>(),
    /** 動いているコアを止めて起動し直す（起動のときにだけ行う処理をもう一度流す。確かめ・返り値は restoreBackup と同じ） */
    rerun: invoke<[], string | null>(),
    /** 様子が変わった */
    onState: event<[status: CoreStatus]>(),
  },
} satisfies IpcTable;

type FoundationIpc = typeof FOUNDATION_IPC;
/** 画面に出すネイティブ機能の型の表（土台のまとまりに、機能の ipc.ts が declare module で足す） */
export interface IpcTableMap extends FoundationIpc {}

type Api = IpcTableMap;

/** まとまり（window.kickoff の直下） */
export type IpcGroup = keyof Api;
/** まとまりの中の名前 */
export type IpcMethod<G extends IpcGroup> = keyof Api[G] & string;
/** まとまりの中の、その種類の名前 */
export type IpcMethodOf<G extends IpcGroup, K extends IpcKind> = { [M in IpcMethod<G>]: Api[G][M] extends { kind: K } ? M : never }[IpcMethod<G>];
/** 表の 1 項目の型 */
export type IpcSpec<G extends IpcGroup, M extends IpcMethod<G>> = Api[G][M];
/** 引数の型（invoke・send は画面が渡すもの、知らせはメインが渡すもの） */
export type IpcArgs<S> = S extends { readonly [types]?: { args: infer A extends unknown[] } } ? A : never;

/** 画面の側の関数: invoke は Promise を返す・send は何も返さない・知らせは受け取る関数を渡し、受け取りをやめる関数を返す */
type ClientOf<S> =
  S extends InvokeSpec<infer A, infer R>
    ? (...args: A) => Promise<R>
    : S extends SendSpec<infer A>
      ? (...args: A) => void
      : S extends EventSpec<infer A>
        ? (listener: (...args: A) => void) => () => void
        : never;

/** 画面に出すネイティブ機能（window.kickoff）の型 */
export type NativeApi = { [G in keyof Api]: { [M in keyof Api[G]]: ClientOf<Api[G][M]> } };

/** 表の 1 項目（まとまり・名前・種類と、そのチャンネル名） */
export interface IpcEntry {
  group: string;
  method: string;
  kind: IpcKind;
  channel: string;
}

/** チャンネル名の作り方: 「種類:まとまり.名前」（invoke:terminal.owner・send:notifications.setDockIcon・event:notifications.onOpenChat） */
const channelName = (kind: IpcKind, group: string, method: string) => `${kind}:${group}.${method}`;

/** 知らせ（event）のチャンネル名（ほかで手書きしない） */
export function eventChannelOf<G extends IpcGroup>(group: G, method: IpcMethodOf<G, "event">): string {
  return channelName("event", group, method);
}

/** 表のすべての項目（preload が window.kickoff を作る・メインが登録する・テストで突き合わせる） */
export function ipcEntries(table: IpcTable): IpcEntry[] {
  return Object.entries(table).flatMap(([group, methods]) =>
    Object.entries(methods).map(([method, { kind }]) => ({ group, method, kind, channel: channelName(kind, group, method) })),
  );
}
