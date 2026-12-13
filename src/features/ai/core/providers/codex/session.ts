import { StdioRpc, type StdioSpawn, type ServerRequestHandler } from "@/features/ai/core/providers/stdioRpc";
import { withTimeout } from "@shared/foundation/time";
import { CLIENT_INFO } from "@/features/ai/core/providers/shared/process";
import type { CodexModel, ModelListResponse } from "./protocol";

/** モデルの一覧を読むページの上限（1 ページに全部来るが、続きの印が止まらないときに回り続けないため） */
const MAX_MODEL_PAGES = 5;

/** 開いた app-server にモデルの一覧を聞く（includeHidden: 隠すモデルも。続けた会話が隠すモデルのことがあるため、実行の深さを合わせるときに使う） */
export async function listCodexModels(rpc: Pick<StdioRpc, "request">, includeHidden: boolean): Promise<CodexModel[]> {
  const all: CodexModel[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_MODEL_PAGES; page++) {
    const res: ModelListResponse = await rpc.request<ModelListResponse>("model/list", { cursor, includeHidden });
    all.push(...res.data);
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  return all;
}

export interface SessionOpts {
  spawn: StdioSpawn;
  args: string[];
  env: Record<string, string | undefined>;
  cwd: string;
  onProcessSpawned?: (pid: number) => void;
  onNotification?: (method: string, params: unknown) => void;
  onServerRequest?: ServerRequestHandler;
  onClosed?: (reason: string) => void;
}

/** 頼みを持たない用事（モデルの一覧・使用枠など）のサーバーからの頼みは、すべて断る */
const refuseAll: ServerRequestHandler = async (method) => {
  throw new Error(`Kickoff は ${method} に答えません`);
};

function startSession(opts: SessionOpts): StdioRpc {
  const proc = opts.spawn(opts.args, { env: opts.env, cwd: opts.cwd });
  if (proc.pid !== undefined) opts.onProcessSpawned?.(proc.pid);
  return new StdioRpc(proc, opts.onNotification ?? (() => {}), opts.onServerRequest ?? refuseAll, opts.onClosed, { label: "Codex の app-server", provider: "codex" });
}

async function initialize(rpc: StdioRpc): Promise<void> {
  // experimentalApi は AI からの質問（item/tool/requestUserInput）などを受けるため
  await rpc.request("initialize", { clientInfo: CLIENT_INFO, capabilities: { experimentalApi: true, requestAttestation: false } });
  rpc.notify("initialized");
}

/** app-server を起動して話し始める（initialize → initialized） */
export async function openSession(opts: SessionOpts): Promise<StdioRpc> {
  const rpc = startSession(opts);
  try {
    await initialize(rpc);
    return rpc;
  } catch (e) {
    rpc.close();
    throw e;
  }
}

/** 用事を 1 つ済ませるだけの短い会話（終わったら止める） */
export async function withSession<T>(opts: SessionOpts & { timeoutMs?: number }, fn: (rpc: StdioRpc) => Promise<T>): Promise<T> {
  const rpc = startSession(opts);
  try {
    const use = async () => {
      await initialize(rpc);
      return fn(rpc);
    };
    return await (opts.timeoutMs === undefined ? use() : withTimeout(use(), opts.timeoutMs, "Codex の app-server が時間内に応答しませんでした"));
  } finally {
    rpc.close();
  }
}
