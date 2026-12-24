// 作業場所を移すテストの補助: 本体で話したチャット・作業中にして作業場所のツールを渡す・移したあとの続き。テストからだけ使う
import type { ProjectMoveBody } from "@shared/workplaceMove/types";
import { setup, watchTools } from "@/app/core/testing/testServer";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { eventsOf, isBusy, sendAndWait } from "@/features/chat/core/testing";

type Ctx = ReturnType<typeof setup>;

/** 予約した移動の途中に割り込む（checking = いまも行ってよいかを見る直前・committing = 戻せないことをする直前・committed = その直後） */
export function duringMove({ runner }: Ctx, steps: { checking?(chatId: number): void; committing?(chatId: number): void; committed?(chatId: number): void }) {
  const reserve = runner.reserveAtTurnEnd.bind(runner);
  runner.reserveAtTurnEnd = (id, task) =>
    reserve(id, {
      ...task,
      run: (c) =>
        task.run({
          ...c,
          current: () => {
            steps.checking?.(id);
            return c.current();
          },
          commit: () => {
            steps.committing?.(id);
            const ok = c.commit();
            steps.committed?.(id);
            return ok;
          },
        }),
    });
}

/** 本体に Git の最初のコミット（files）を作り、本体で 1 回話したチャットを返す */
export function mainChat(ctx: Ctx, files: Record<string, string> = { "a.txt": "a\n" }) {
  gitRepo({ dir: ctx.project.repo_path, files });
  return sendAndWait(ctx, { projectId: ctx.project.id, text: "こんにちは" });
}

/** 作業中にして、その作業に渡した作業場所のツールを返す（release で作業を終える。持っていく承認は askCarry の答え） */
export async function busyTurn(ctx: Ctx, chatId: number, text = "移って作って") {
  const watch = watchTools(ctx, ctx.mcpTools);
  const before = watch.lastTools();
  const release = ctx.provider.hold();
  await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text } });
  await until(async () => watch.lastTools() !== before && watch.lastTools().length > 0 && (await isBusy(ctx, chatId)));
  const servers = watch.lastTools();
  const tools = {
    move(args: Record<string, unknown>, askCarry: (request: { files: string[]; submodules: string[] }) => Promise<boolean>) {
      watch.answer(async (input) => ((await askCarry(input as { files: string[]; submodules: string[] })) ? { action: "allow" } : { action: "deny" }));
      return watch.call("move_workplace", args, servers);
    },
    cancel: () => watch.call("cancel_workplace_move", {}, servers),
  };
  return { tools, release };
}

/** 移したあとに送った続きの指示（自分の発言のうち workplace_continuation の印のあるもの） */
export async function continuations(ctx: Ctx, chatId: number) {
  return (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "user" && e.data.workplace_continuation ? [e.data.text] : []));
}

/** 持っていく変更の承認にいつも許す */
export const allowCarry = async () => true;

/** アーカイブしたプロジェクト（チャットを移せない先） */
export function closedProject({ store }: Ctx, name: string) {
  const closed = store.projects.create({ name, repo_path: tempDir(), provider: "claude" });
  store.projects.update(closed.id, { archived_at: new Date().toISOString() });
  return closed;
}

/** 移す先のプロジェクトと、会話のある親子のチャットと、画面からの移動 */
export async function setupMove() {
  const ctx = setup({ features: ["workplaceMove", "childChats"] });
  const { api, store, project } = ctx;
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "親" });
  const childId = await sendAndWait(ctx, { projectId: project.id, parentChatId: chatId, text: "子" });
  const move = (body: ProjectMoveBody, id = chatId) => api("POST /api/chats/:chatId/move", { params: { chatId: id }, body });
  return { ...ctx, other, chatId, childId, move };
}

/** 会話を写し始めたところで 1 回だけ割り込む */
export function whileCopying({ provider }: Pick<Ctx, "provider">, interrupt: () => unknown) {
  provider.onCopy = () => {
    provider.onCopy = null;
    return interrupt();
  };
}

/** 子孫ごと移し始めたところで 1 回だけ、チャット ids へ「いま」を送る */
export function sendMidway(ctx: Ctx, ids: readonly number[]) {
  whileCopying(ctx, async () => {
    for (const chatId of ids) await ctx.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "途中で送った", when: "now" } });
  });
}

/** 会話の中の、移した区切りと自分の発言を順に */
export const movesAndSends = async (ctx: Ctx, chatId: number) => (await eventsOf(ctx, chatId)).flatMap((e) => (e.type === "workplace_moved" ? ["（移した）"] : e.type === "user" ? [e.data.text] : []));
