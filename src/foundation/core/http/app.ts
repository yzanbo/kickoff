// Kickoff の HTTP API の土台。デスクトップの画面とスマホのアプリが共通で使う。認証はトークン（Cookie または Authorization: Bearer）。
// 登録の順: 詰まりの見張りの名前付け → 版の確かめ → 認証の外のルート → /login → /mcp → 認証 → 失敗の応答 → 機能と土台のルート（状態・SSE） → API の 404 → 画面の配信
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { DRAWIO_FRAME_PATH } from "@shared/foundation/drawioFrame";
import { MERMAID_FRAME_PATH } from "@shared/foundation/mermaidFrame";
import { API_MISMATCH_LABELS, API_VERSION, API_VERSION_HEADER, MIN_CLIENT_API_VERSION, type ApiMismatch } from "@shared/foundation/api/version";
import { MCP_PATH } from "@/foundation/core/aiTools/host";
import { systemClock } from "@/foundation/core/clock";
import type { AssembledCore } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { noteSyncSince, syncStart } from "@/foundation/core/system/stallWatch";
import { authMiddleware, loginRoute, type BrowserLogin } from "./auth";
import { errorResponse } from "./errorResponse";
import { drawioFramePage, mermaidFramePage } from "./framePage";
import { mountDrawioEditor } from "./drawioEditorPage";
import { deviceAccess } from "./deviceAccess";
import { provideProjectScopes } from "./lookups";
import { mount, type Mountable } from "./mount";
import { serverRoutes } from "./serverRoutes";
import { serveRenderer } from "./static";

const STARTED_AT = systemClock.iso();

/** 本文の大きさの上限（添付の上限 30MB を何枚かまとめて送る・「AI に渡す」の長い文が入る大きさ。超えたら読まずに 413。メモリにためきらないように） */
export const MAX_BODY_BYTES = 256 * 1024 * 1024;

/** 読むだけの頼み（別のページから送られても、応答は CORS で読めず、何も変わらない） */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * 別のページからの頼みか: 書き換える頼みと WebSocket は、ブラウザが付ける Origin が本体の出どころと違えば断る。
 * 単体のコアを開いたブラウザの Cookie は、別のポートのページ（同じサイト）からの頼みにも付くため。Origin のない頼み（スマホ・道具）は見ない
 */
function crossOrigin(method: string, headers: Headers, url: string): boolean {
  if (SAFE_METHODS.has(method) && headers.get("upgrade")?.toLowerCase() !== "websocket") return false;
  const origin = headers.get("origin");
  if (origin === null) return false;
  try {
    return new URL(origin).host !== new URL(url).host;
  } catch {
    // "null"（中を切り取った枠・ファイル）など、出どころが読めないものも別のページとみなす
    return true;
  }
}
const VERSION = "0.1.0";

export interface HttpAppOptions {
  /** 本体のトークン */
  token: string;
  browserLogin: BrowserLogin;
  /** 待ち受けているアドレスとポート（接続の詳細の表示用。省けば頼みの URL のポート） */
  listen?: { host: string; port: number };
}

/** 組み立てたアプリと、登録したルート（機能と土台のルート。端末に開いたルートの一覧の元） */
export interface HttpApp {
  app: Hono;
  routes: readonly Mountable[];
}

/** 組み立てた機能のルートを、土台のルートと決まった順に並べた Hono のアプリを作る */
export function createHttpApp(k: Pick<Kernel, "bus" | "clock" | "paths" | "workplace">, { features, hooks }: AssembledCore, opts: HttpAppOptions): HttpApp {
  const app = new Hono();
  const routes = [...features.flatMap((f) => f.routes ?? []), serverRoutes(k, hooks, { version: VERSION, startedAt: STARTED_AT, listen: opts.listen })];

  // 詰まりの見張り（system/stallWatch.ts）: 頼みの最初の await までの同期の分に「http:<メソッド> <パス>」の名前を付ける（数字の段は :id。中の SQL は別に名前が付く）
  app.use("*", async (c, next) => {
    const start = syncStart();
    const done = next();
    noteSyncSince(start, () => `http:${c.req.method} ${c.req.path.replace(/\/\d+(?=\/|$)/g, "/:id")}`);
    await done;
  });

  // 版の互換: アプリが見出しで伝えた API の版が、本体の受ける下限より古ければ、決まった印で断る（認証より前。ペアリングのルートも同じ）
  const checkClientVersion = createMiddleware(async (c, next) => {
    const given = c.req.header(API_VERSION_HEADER);
    if (given !== undefined && !(Number(given) >= MIN_CLIENT_API_VERSION)) {
      return c.json({ error: API_MISMATCH_LABELS.client_too_old, code: "client_too_old" satisfies ApiMismatch, api_version: API_VERSION, min_client_api_version: MIN_CLIENT_API_VERSION }, 426);
    }
    await next();
  });
  app.use("/api/*", checkClientVersion);
  app.use("/pairing/*", checkClientVersion);

  // 別のページからの頼みと、大きすぎる本文は、認証より前に断る
  const guardRequest = createMiddleware(async (c, next) => {
    if (crossOrigin(c.req.method, c.req.raw.headers, c.req.url)) return c.json({ error: "別のページからの頼みは受けません" }, 403);
    await next();
  });
  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: `本文が大きすぎます（上限 ${MAX_BODY_BYTES / 1024 / 1024} MB）` }, 413) });
  for (const path of ["/api/*", "/pairing/*"]) {
    app.use(path, guardRequest);
    app.use(path, limitBody);
  }

  // 認証の外のルート（まだトークンを持たない端末のペアリング）とページ（図の枠など。中身を画面が postMessage で渡すので秘密を持たない）
  mount(app, routes, "public");
  for (const f of features) for (const [path, page] of Object.entries(f.pages ?? {})) app.get(path, page);
  // 土台のページ: Markdown の Mermaid の図を描く閉じた枠（画面の文書の外で描く。@shared/foundation/mermaidFrame.ts）
  app.get(MERMAID_FRAME_PATH, mermaidFramePage);
  // 土台のページ: draw.io の図を描く閉じた枠（ノートとファイルのタブ。@shared/foundation/drawioFrame.ts）
  app.get(DRAWIO_FRAME_PATH, drawioFramePage);
  // 土台のページ: draw.io の編集画面の閉じた枠と、同梱したその部品（ノートとファイルのタブ。@shared/foundation/drawioEditor.ts）
  mountDrawioEditor(app, k.paths.drawioEditorDir);

  // ブラウザからこの Mac の画面として入る（npm run daemon が出す一度だけの番号。本体のトークンの Cookie を置いて画面へ）
  loginRoute(app, opts.token, opts.browserLogin);

  // AI の操作ツールの MCP のルート（aiTools/host.ts）。本体・端末のトークンではなく、1 回の実行ごとの鍵で受ける（その実行に決めたツールだけ）
  const mcp = hooks.mcp;
  if (mcp) app.all(`${MCP_PATH}/:server`, (c) => mcp.handle(c.req.param("server"), c.req.raw));

  app.use("/api/*", authMiddleware(opts.token, hooks.deviceAuth, deviceAccess(routes)));
  // まだ取り決めに乗せていないプロジェクトのルート（lookups.ts の withProject）が、登録された包み（GitHub のアカウント）を読む
  app.use("/api/*", provideProjectScopes(k.workplace.projectScopes));

  // 失敗はここでまとめて応答にする（種類は errors.ts。知らない失敗だけ記録する）
  app.onError((err, c) => {
    const { status, body } = errorResponse(err);
    if (status === 500) console.error("[api]", err);
    return c.json(body, status);
  });

  // ---- 機能と土台の API（まだ取り決めに乗せていないものを並べた機能の順に、取り決めの分（接続の状態・SSE を含む）をそのあとに。mount.ts） ----
  mount(app, routes, "auth");

  // 知らない API は JSON の 404 にする（本番の画面の配信の「未知のパスは index.html」に落とすと、200 の HTML が返っていた）
  app.all("/api/*", (c) => c.json({ error: "API が見つかりません" }, 404));

  if (k.paths.staticDir) serveRenderer(app, k.paths.staticDir);
  return { app, routes };
}
