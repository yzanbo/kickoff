import { expect, onTestFinished, test, vi } from "vitest";
import type { AppSettings } from "@shared/foundation/contract/settings";
import type { ChatOptions, ProviderId } from "@shared/settings/types";
import { settingsStore } from "@/foundation/ui/settings/appSettings";
import { mount, run } from "@/foundation/ui/testing/render";
import { useChatOptions, type ChatOptionsInput, type ChatOptionsState } from "./useChatOptions";

const rest = { effort: null, permission_mode: "default", fast_mode: false, ultracode: false, workflow_size: null, auto_compact_tokens: null } as const;
// 設定で決めた Codex の既定は mini。モデルの一覧の既定は big
const settings = { provider_chat_defaults: { claude: { model: "opus", ...rest }, codex: { model: "mini", ...rest } } } as unknown as AppSettings;
const answers: Record<string, unknown> = {
  "/api/settings": settings,
  "/api/projects": [],
  "/api/providers/codex/models": [
    { value: "big", label: "big", efforts: ["low"], is_default: true },
    { value: "mini", label: "mini", efforts: ["low"] },
  ],
};

// 設定を読んだ状態にして、チャット欄の選択だけを描く
async function setup() {
  vi.stubGlobal("fetch", async (input: string) => Response.json(answers[String(input).split("?")[0]] ?? [], { status: 200 }));
  const before = settingsStore.get().data;
  // 読み込みを待たずに入れる（ほかのファイルが残した読み込みを待たない）
  settingsStore.set(settings);
  // 前の値がなければ、次に使うときに読み直させる
  onTestFinished(() => (before ? settingsStore.set(before) : settingsStore.invalidate()));
  return async (initial?: ChatOptions, restored?: ChatOptionsInput["restored"]) => {
    let provider: ProviderId = "codex";
    let now!: ChatOptionsState;
    function Part({ ai, tell }: { ai: ProviderId; tell: (o: ChatOptionsState) => void }) {
      tell(useChatOptions({ provider: ai, initial, restored }));
      return null;
    }
    const m = await mount(() => <Part ai={provider} tell={(o) => (now = o)} />);
    await vi.waitFor(() => expect(now.models.length).toBe(2));
    return { now: () => now, switchTo: (next: ProviderId) => ((provider = next), m.draw()) };
  };
}

test("新しいチャット: モデルの一覧が先に届いていても、設定した既定のモデルから始まる", async () => {
  const open = await setup();
  // 1 つ目で一覧が届き、2 つ目は初めから一覧がある
  const models = [(await open()).now().model, (await open()).now().model];
  expect(models).toEqual(["mini", "mini"]);
});

test("新しいチャット: 既定を当てたあとは選んだモデルのままで、AI を替えたらその AI の既定に当て直す", async () => {
  const chat = await (await setup())();
  await run(() => chat.now().setModel("big"));
  expect(chat.now().model).toBe("big");
  await chat.switchTo("claude");
  expect(chat.now().model).toBe("opus");
  await chat.switchTo("codex");
  expect(chat.now().model).toBe("mini");
});

test("既存のチャット: 既定は当てず、一覧にないモデルはその AI の既定のモデルに合わせる", async () => {
  const open = await setup();
  expect((await open({ ...rest, model: "mini" })).now().model).toBe("mini");
  expect((await open({ ...rest, model: "消えたモデル" })).now().options.model).toBe("big");
});

test("取りやめて戻した新しいチャット: 前の選択のまま始め、既定は当てない。AI を替えたら、その AI の既定に当て直す", async () => {
  const chat = await (await setup())(undefined, { provider: "codex", options: { ...rest, model: "big", effort: "low" } });
  expect([chat.now().model, chat.now().effort]).toEqual(["big", "low"]);
  await chat.switchTo("claude");
  expect(chat.now().model).toBe("opus");
  await chat.switchTo("codex");
  expect([chat.now().model, chat.now().effort]).toEqual(["mini", null]);
});
