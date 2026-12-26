import { expect, test, vi } from "vitest";
import type { VoiceStatus } from "@shared/voice/types";
import { mount, run } from "@/foundation/ui/testing/render";
import { voiceStatusStore } from "@/features/voice/ui/store";
import { useVoiceMode, type VoiceMode } from "./useVoiceMode";

// 準備の確かめを止めておける形で描く（マイクは、開こうとしたかだけを見る）
async function setup() {
  // 確かめを頼まれた順の答え方
  const answers: ((s: VoiceStatus) => void)[] = [];
  vi.spyOn(voiceStatusStore, "reload").mockImplementation(() => new Promise((r) => void answers.push(r)));
  const openMic = vi.fn(async () => Promise.reject(new Error("テストではマイクを開かない")));
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: openMic } }));
  let voice!: VoiceMode;
  function Part({ tell }: { tell: (v: VoiceMode) => void }) {
    tell(useVoiceMode({ replies: [], busy: false, send: async () => {}, fill: () => {} }));
    return null;
  }
  let shown = true;
  const m = await mount(() => (shown ? <Part tell={(v) => (voice = v)} /> : null));
  return { openMic, voice: () => voice, ready: (nth = 0) => run(() => answers[nth]({ ready: true } as VoiceStatus)), close: () => ((shown = false), m.draw()) };
}

test("準備ができたら、マイクを開く", async () => {
  const t = await setup();
  await run(() => t.voice().start());
  await t.ready();
  expect(t.openMic).toHaveBeenCalledTimes(1);
});

test("準備を確かめている間に画面を閉じたら、始めない", async () => {
  const t = await setup();
  await run(() => t.voice().start());
  await t.close();
  await t.ready();
  expect(t.openMic).not.toHaveBeenCalled();
});

test("準備を確かめている間に止めたら、始めない", async () => {
  const t = await setup();
  await run(() => t.voice().start());
  await run(() => t.voice().stop());
  await t.ready();
  expect(t.openMic).not.toHaveBeenCalled();
});

test("準備を確かめている間に押し直したら、あとのほうだけが始める", async () => {
  const t = await setup();
  await run(() => t.voice().start());
  await run(() => t.voice().stop());
  await run(() => t.voice().start());
  await t.ready(0);
  expect(t.openMic).not.toHaveBeenCalled();
  await t.ready(1);
  expect(t.openMic).toHaveBeenCalledTimes(1);
});
