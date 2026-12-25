import { expect, test, vi } from "vitest";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { mount, run } from "@/foundation/ui/testing/render";
import { VoiceSpeechSettings } from "./VoiceSpeechSettings";

test("この Mac の声: ないときは既定だけ。あとから届いたら足し、話す言語を変えたら絞り直す", async () => {
  let voices: { name: string; lang: string }[] = [];
  const speech = Object.assign(new EventTarget(), { getVoices: () => voices });
  vi.stubGlobal("speechSynthesis", speech);
  let language = "ja";
  const settings = () => ({ voice_language: language, voice_tts_voice: "", voice_tts_rate: 1, voice_tts_enabled: false }) as unknown as AppSettings;
  const m = await mount(() => <VoiceSpeechSettings settings={settings()} apply={() => {}} />);
  const names = () => [...m.host.querySelector("select")!.options].map((o) => o.value);
  expect(names()).toEqual([""]);
  voices = [{ name: "Kyoko", lang: "ja-JP" }, { name: "Samantha", lang: "en-US" }, { name: "Otoya", lang: "ja-JP" }];
  await run(() => speech.dispatchEvent(new Event("voiceschanged")));
  expect(names()).toEqual(["", "Kyoko", "Otoya"]);
  language = "en";
  await m.draw();
  expect(names()).toEqual(["", "Samantha"]);
});
