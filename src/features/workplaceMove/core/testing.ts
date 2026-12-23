// 作業場所を移すテストの補助: 本体で話したチャット・作業中にして作業場所のツールを渡す・移したあとの続き。テストからだけ使う
import type { createTestCore } from "@/app/core/testing/testCore";
import { watchTools } from "@/app/core/testing/testServer";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { until } from "@/foundation/core/testing/until";
import { eventsOf, isBusy, sendAndWait } from "@/features/chat/core/testing";

type Ctx = ReturnType<typeof createTestCore>;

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
