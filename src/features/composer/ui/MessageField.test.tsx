import { useState } from "react";
import { expect, onTestFinished, test } from "vitest";
import { swapContributions } from "@/foundation/ui/points";
import { mount, run } from "@/foundation/ui/testing/render";
import { composerSlots, loadComposerSlots, type FieldBridge } from "./composerSlots";
import { composerKeys } from "./keys";
import { MessageField, useMessageField, type MessageFieldState } from "./MessageField";
import type { SubmitHow } from "./messageFieldModel";

// 録音中の欄を描く。文字起こしの答えは write で入れる（入れなければ、失敗した・取り消したのと同じ）
async function setup() {
  let recording = true;
  let bridge!: FieldBridge;
  const voice = composerSlots.item({
    kind: "voice",
    id: "fake",
    load: async () => ({
      useField: (b) => ((bridge = b), { recording, finishAndSend: () => void (recording = false), onKeyDown: () => false, toggleKey: null, button: null, error: null }),
      useMode: () => ({ active: false }) as never,
    }),
  });
  const restore = swapContributions([voice]);
  onTestFinished(async () => {
    // 読み終えた差し込みはモジュールに残るので、空の登録で読み直してから戻す
    swapContributions([]);
    await loadComposerSlots();
    restore();
  });
  await loadComposerSlots();
  const sent: { how: SubmitHow; text: string; picked: boolean }[] = [];
  let field!: MessageFieldState;
  function Part({ tell, onSend }: { tell: (f: MessageFieldState) => void; onSend: (how: SubmitHow, text: string, picked: boolean) => void }) {
    const [text, setText] = useState("書きかけ");
    const [picked, setPicked] = useState(false);
    const f = useMessageField({ value: text, onChange: setText, onVoiceInsert: () => setPicked(true), onSubmit: (how) => onSend(how, text, picked), keys: { submit: composerKeys.send } });
    tell(f);
    return <MessageField field={f} />;
  }
  const m = await mount(() => <Part tell={(f) => (field = f)} onSend={(how, text, picked) => sent.push({ how, text, picked })} />);
  return { m, sent, submit: (how: SubmitHow) => run(() => field.submit(how)), write: (text: string, sendNow: boolean) => run(() => bridge.write(text, text.length, sendNow)) };
}

test("録音中に送ったら、起こした文と「その他」の選びを入れてから、頼んだ送り方で 1 回だけ送る", async () => {
  const t = await setup();
  await t.submit("later");
  expect(t.sent).toEqual([]);
  await t.write("書きかけ 話した文", true);
  expect(t.sent).toEqual([{ how: "later", text: "書きかけ 話した文", picked: true }]);
  await t.m.toBack();
  await t.m.toFront();
  expect(t.sent.length).toBe(1);
});

test("録音を止めて入れただけなら送らない", async () => {
  const t = await setup();
  await t.write("書きかけ 話した文", false);
  expect({ sent: t.sent, text: t.m.host.querySelector("textarea")!.value }).toEqual({ sent: [], text: "書きかけ 話した文" });
});

test("文字起こしに失敗したら、そのあとタブを裏に回して戻しても、書きかけを勝手に送らない", async () => {
  const t = await setup();
  await t.submit("plain");
  await t.m.toBack();
  await t.m.toFront();
  expect(t.sent).toEqual([]);
});

test("文字起こしに失敗して起こし直したら、初めに頼んだ送り方で送る", async () => {
  const t = await setup();
  await t.submit("now");
  await t.m.draw();
  await t.write("書きかけ 話した文", true);
  expect(t.sent.map((s) => s.how)).toEqual(["now"]);
});
