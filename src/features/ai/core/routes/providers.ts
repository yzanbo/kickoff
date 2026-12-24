import type { Hono } from "hono";
import { z } from "zod";
import type { Bus } from "@/foundation/core/bus";
import type { Kernel } from "@/foundation/core/kernel";
import type { ProjectStore } from "@/features/projects/core/index";
import type { AgentProvider, CommandsScope } from "@/features/ai/core/providers/types";
import type { ProviderKeyVault } from "@/features/ai/core/providers/keys";
import type { SlashCommandOption, ProviderLoginStart, UltracodeAvailability } from "@shared/ai/types";
import type { Project } from "@shared/projects/types";
import { PROVIDER_IDS, type ProviderId } from "@shared/settings/types";
import { ttlCache } from "@/foundation/core/system/ttlCache";
import { lookups } from "@/foundation/core/http/lookups";
import { capabilitiesOf } from "@/features/ai/core/capability";
import { jsonBody } from "@/foundation/core/http/input";
import { createLoginSessions } from "@/features/ai/core/loginSessions";

/** 外部 CLI（Claude などのプロバイダー・gh）の状態・ログイン・API キー、/ のコマンド・既定の推論の深さ・ultracode を使えるか（モデルの一覧と 1 回だけ聞く頼みは routes/ask.ts） */
export function providerRoutes(
  app: Hono,
  {
    store,
    providers,
    providerKeys,
    bus,
    loggedIn,
    commandsScope,
  }: {
    store: Pick<Kernel, "settings"> & { projects: ProjectStore };
    providers: Record<ProviderId, AgentProvider>;
    providerKeys: ProviderKeyVault;
    bus: Bus;
    loggedIn?: (id: ProviderId) => void;
    /** / のコマンドと ultracode を使えるかを聞くときの作業場所の扱い（プロジェクトの信頼が決める。AiApi.provideCommandsScope） */
    commandsScope: (project: Project, workdir: string, provider: ProviderId) => CommandsScope;
  },
) {
  const { withWorkdir } = lookups(store);

  // AI のブラウザでのログイン（loginSessions.ts。始め直したら前のものはやめる。終わったら使用枠を読み直す）
  const logins = createLoginSessions(providers, bus, loggedIn);
  app.post("/api/providers/:id/login", async (c) => {
    const id = z.enum(PROVIDER_IDS).parse(c.req.param("id"));
    return c.json({ auth_url: await logins.start(id) } satisfies ProviderLoginStart);
  });
  // やめる（始めていなければ何もしない）
  app.delete("/api/providers/:id/login", (c) => {
    logins.cancel(z.enum(PROVIDER_IDS).parse(c.req.param("id")));
    return c.body(null, 204);
  });

  // 状態に、その AI でできること（capabilities）を添える（画面がないものを押せない形にする）
  // ログインの仕方と、API キーを置いたか（キーそのものは出さない）も添える
  app.get("/api/providers", async (c) => {
    const auth = store.settings.get().provider_auth;
    return c.json(
      await Promise.all(
        PROVIDER_IDS.map(async (id) => ({ ...(await providers[id].status()), capabilities: capabilitiesOf(providers[id]), auth_mode: auth[id] ?? "subscription", has_api_key: providerKeys.has(id) })),
      ),
    );
  });

  // AI の API キーを置く・消す（キーチェーンの鍵で暗号化して secrets に。応答は 204。キーは返さない）
  app.put("/api/providers/:id/api-key", async (c) => {
    const id = z.enum(PROVIDER_IDS).parse(c.req.param("id"));
    const { key } = z.object({ key: z.string().max(4000).nullable() }).parse(await jsonBody(c));
    await providerKeys.set(id, key);
    return c.body(null, 204);
  });

  // 推論の深さを指定しないとき（既定）に Claude Code が使う深さ（設定から求める。?model= はモデルの ID、?worktree= は作業場所。画面は Claude のチャットでだけ聞く）
  app.get("/api/projects/:id/effort-default", withWorkdir, async (c) => c.json((await providers.claude.effortDefault?.(c.req.query("model") || null, c.var.workdir)) ?? { effort: null, source: null }));

  // チャット欄の / で出すコマンド（AI と作業場所ごと。プロジェクトのコマンド・スキルも含むので、作業場所のフォルダで調べる。数分はとっておく）。
  // ?provider= はチャットの AI（省けばプロジェクトの既定の AI。チャットの AI はプロジェクトの既定と違うことがある）。
  // 信頼していない・まだ聞いていないプロジェクトでは作業場所の設定を読まずに調べる（CommandsScope）。扱いが変われば別の一覧として取り直す
  const commandCache = ttlCache<string, SlashCommandOption[]>({ ms: 5 * 60_000 });
  app.get("/api/projects/:id/commands", withWorkdir, async (c) => {
    const { project, workdir: cwd } = c.var;
    const provider = z.enum(PROVIDER_IDS).optional().parse(c.req.query("provider") || undefined) ?? project.provider;
    const scope = commandsScope(project, cwd, provider);
    const key = `${provider}:${cwd}:${scopeKey(scope)}`;
    const cached = commandCache.get(key);
    if (cached) return c.json(cached);
    const commands = (await providers[provider].commands?.(cwd, scope)) ?? [];
    if (commands.length > 0) commandCache.set(key, commands);
    return c.json(commands);
  });

  // その作業場所とモデルで ultracode を使えるか（?model= は選んでいるモデルの ID。分からなければ null）。Claude Code を一瞬起こすので、使えるときの答えだけ数分とっておき
  // （使えない答えをとっておくと、設定を直してもすぐオンにできない）、画面は ultracode の欄を開いたときだけ聞く。聞けなくても選ぶのは止めない（効かなかったことは作業の中で知らせる）
  const ultracodeCache = ttlCache<string, true>({ ms: 5 * 60_000 });
  app.get("/api/projects/:id/ultracode", withWorkdir, async (c) => {
    const { project, workdir: cwd } = c.var;
    const model = c.req.query("model") || null;
    const scope = commandsScope(project, cwd, "claude");
    const key = `${model ?? ""}:${cwd}:${scopeKey(scope)}`;
    const available = ultracodeCache.get(key) ?? (await providers.claude.ultracodeAvailable?.(cwd, scope, model).catch(() => null)) ?? null;
    if (available) ultracodeCache.set(key, available);
    return c.json({ available } satisfies UltracodeAvailability);
  });
}

/** 作業場所の扱いの見分け（読まない・読んで止める MCP の組。並びによらない） */
const scopeKey = (scope: CommandsScope): string => (scope.workplace ? scope.stoppedMcps.map((m) => `${m.file}\t${m.name}`).sort().join("\n") : "outside");
