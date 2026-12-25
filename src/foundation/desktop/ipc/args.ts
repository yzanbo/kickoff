import path from "node:path";
import { z } from "zod";
import type { Same } from "@shared/foundation/contract";
import { HOME_FOLDER } from "@shared/foundation/path";
import { webLinkOf } from "@shared/foundation/linkTarget";
import { APP_MENU_PLACES, EXTERNAL_BROWSER_SETTINGS, EXTERNAL_TERMINALS, FOUNDATION_IPC, LEAVE_FINISHES, WINDOW_TITLE_MAX } from "@shared/foundation/ipc";
import { LEAVE_STEPS } from "@shared/foundation/leave";
import { TAP_MODIFIERS } from "@shared/foundation/doubleTap";
import { THEME_CHOICES } from "@shared/foundation/theme/backgrounds";
import type { ArgSchemasFor, ArgsOfTable, ZodArgsOf } from "./register";

// 画面から届く IPC の引数の形（zod）のうち、土台のまとまりの分（機能の分は機能の desktop/ipcArgs.ts）。取り決め（FOUNDATION_IPC）の引数と同じ形にし、違えば typecheck で分かる。
// 形だけを確かめる（ファイルがあるか・範囲に丸めるなどは、それぞれの処理で行う）。Electron に依らないので、テストできる

/** 引数なし（機能の ipcArgs.ts も使う） */
export const none = z.tuple([]);
/** 絶対パス */
export const absolutePath = z.string().refine((p) => path.isAbsolute(p), { message: "絶対パスではありません" });
/** 絶対パスか、ホームフォルダの印（HOME_FOLDER。共通のターミナルの開く場所。受けた側が展開する） */
const absoluteOrHome = z.string().refine((p) => p === HOME_FOLDER || path.isAbsolute(p), { message: "絶対パスではありません" });
export const positiveInt = z.number().int().positive();
/** 別ウィンドウの行き先・同じウィンドウかの見分け（どちらも "/popout/…" で始まる URL のハッシュ） */
const popoutPath = z.string().startsWith("/popout/").max(4000);
const terminalId = z.enum(EXTERNAL_TERMINALS.map((t) => t.id));
/** 外部のブラウザ（EXTERNAL_BROWSERS の id か、既定のブラウザ default） */
const browserId = z.enum(EXTERNAL_BROWSER_SETTINGS);
const badgeCount = z.number().int().nonnegative();
const badgeColor = z.string().nullable();
/** Electron のメニューのキーの書き方（"Shift+Command+R"。修飾キーとキーの名前・記号を + でつなぐ） */
const acceleratorText = z.string().min(1).max(60).regex(/^[\x21-\x7e]+$/, { message: "メニューのキーの書き方ではありません" });
/** 外で開く URL の長さの上限（ブラウザが扱える長さより十分大きく、桁違いに長いものだけを断る） */
const MAX_URL_LENGTH = 32_000;

const leaveItem = z.object({
  window: z.number().int().nonnegative(),
  key: z.string().max(5000),
  step: z.enum(LEAVE_STEPS),
  title: z.string().max(2000),
  stamp: z.string().max(200),
  exit: z.enum(["ask", "keep"]),
  kept: z.boolean(),
});
const leaveResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("items"), items: z.array(leaveItem) }),
  z.object({ kind: z.literal("answer"), answer: z.discriminatedUnion("kind", [z.object({ kind: z.literal("save"), pick: leaveItem }), z.object({ kind: z.literal("discard") })]).nullable() }),
  z.object({ kind: z.literal("saved"), ok: z.boolean(), hash: z.string().max(200).nullable() }),
  z.object({ kind: z.literal("file"), path: z.string().max(4000).nullable() }),
  z.object({ kind: z.literal("ok") }),
  z.object({ kind: z.literal("failed") }),
]);

export const foundationArgs = {
  dialog: {
    pickFolder: z.tuple([
      z.string().max(200).optional(),
      z.object({ message: z.string().max(1000).optional(), buttonLabel: z.string().max(60).optional(), defaultPath: z.string().max(4000).optional() }).optional(),
    ]),
    pickReferences: none,
  },
  windows: {
    openPopout: z.tuple([popoutPath, popoutPath, z.string().max(WINDOW_TITLE_MAX), z.object({ x: z.number().finite(), y: z.number().finite() }).nullable()]),
    captureRegion: z.tuple([
      z.object({ x: z.number().finite().min(0), y: z.number().finite().min(0), width: z.number().finite().positive().max(20_000), height: z.number().finite().positive().max(20_000) }),
    ]),
    focusMain: none,
    openMain: none,
    closeSelf: none,
    requestClose: none,
    setAlwaysOnTop: z.tuple([z.boolean()]),
    setTitle: z.tuple([z.string().max(WINDOW_TITLE_MAX)]),
    setShowing: z.tuple([z.string().min(1).max(40_000).nullable()]),
    focusShowing: z.tuple([z.string().min(1).max(40_000)]),
    listPopouts: none,
  },
  leave: {
    reply: z.tuple([positiveInt, z.discriminatedUnion("state", [z.object({ state: z.literal("working") }), z.object({ state: z.literal("waiting") }), z.object({ state: z.literal("done"), result: leaveResult })])]),
    dirtyFile: z.tuple([z.string().max(5000), z.array(z.string().max(4000)).max(20_000)]),
    prepare: z.tuple([z.object({ windows: z.array(popoutPath).max(20), under: z.array(z.string().min(1).max(5000)).max(20) }), z.string().max(300)]),
    finish: z.tuple([positiveInt, z.enum(LEAVE_FINISHES)]),
  },
  externalApps: {
    openPath: z.tuple([absolutePath]),
    revealPath: z.tuple([absolutePath]),
    copyFile: z.tuple([absolutePath]),
    quickLook: z.tuple([absolutePath]),
    trashPath: z.tuple([absolutePath]),
    openInVSCode: z.tuple([absolutePath, z.number().optional()]),
    terminals: none,
    openTerminal: z.tuple([absoluteOrHome, terminalId.optional()]),
    browsers: none,
    openBrowser: z.tuple([z.string().optional(), browserId.optional()]),
    defaultBrowserName: none,
    openWebUrl: z.tuple([z.string().max(MAX_URL_LENGTH).refine((url) => webLinkOf(url) !== null, { message: "http(s) の URL ではありません" })]),
  },
  terminal: {
    owner: none,
  },
  notifications: {
    notify: z.tuple([
      z.object({
        title: z.string().trim().min(1, { message: "通知のタイトルがありません" }),
        body: z.string(),
        chat: z.object({ projectId: positiveInt, chatId: positiveInt }).optional(),
        ci: z.object({ projectId: positiveInt, runId: positiveInt }).optional(),
      }),
    ]),
    openSettings: none,
    dockIconBase: none,
    // 512px のアイコンの PNG は 100KB ほど（base64 で 4/3 倍）。上限は桁違いに大きいものを断るため
    setDockIcon: z.tuple([z.string().startsWith("data:image/png;base64,").max(4_000_000).nullable()]),
    setStateBadges: z.tuple([
      z.object({
        counts: z.object({ running: badgeCount, needsInput: badgeCount, unread: badgeCount }),
        colors: z.object({ running: badgeColor, needsInput: badgeColor, unread: badgeColor }),
      }),
    ]),
  },
  loginItem: {
    get: none,
    set: z.tuple([z.boolean()]),
  },
  appMenu: {
    // 項目はキーの登録の一覧の操作の数ほど、キーは 1 つの操作に何個か、戻すキーは一覧のキーの数ほど。上限は桁違いに多いものを断るため
    setItems: z.tuple([
      z
        .array(
          z.object({
            id: z.string().min(1).max(100),
            place: z.enum(APP_MENU_PLACES),
            label: z.string().min(1).max(200),
            accelerators: z.array(acceleratorText).max(20),
            first: z.literal(true).optional(),
          }),
        )
        .max(200),
      z.array(z.object({ combo: z.string().min(1).max(100), accelerator: acceleratorText })).max(2000),
      z.array(z.enum(TAP_MODIFIERS)).max(TAP_MODIFIERS.length),
    ]),
    setKeyWait: z.tuple([z.boolean()]),
  },
  appearance: {
    setTheme: z.tuple([z.enum(THEME_CHOICES)]),
  },
  core: {
    state: none,
    restart: none,
    wait: none,
    restoreBackup: none,
    rerun: none,
  },
} satisfies ArgSchemasFor<typeof FOUNDATION_IPC>;
true satisfies Same<ArgsOfTable<typeof FOUNDATION_IPC>, ZodArgsOf<typeof foundationArgs>>;
