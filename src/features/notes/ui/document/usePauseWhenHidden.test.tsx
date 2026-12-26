import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import { PageVisible } from "@/foundation/ui/hooks/pageVisible";
import { mount } from "@/foundation/ui/testing/render";
import { NoteAudioBar } from "./NoteAudioBar";
import NoteMediaView from "./viewers/NoteMediaView";

const parts: [string, ReactNode][] = [
  ["音声のファイル", <NoteMediaView key="v" url="/a.mp3" name="a.mp3" kind="audio" />],
  ["動画のファイル", <NoteMediaView key="v" url="/a.mp4" name="a.mp4" kind="video" />],
  ["ノートの上の再生のバー", <NoteAudioBar key="b" play={{ audio: "a.mp3", ms: 0, seq: 1 }} url="/a.mp3" onTime={() => {}} onEnded={() => {}} onClose={() => {}} />],
];

test.for(parts)("%s: 見えなくなった・外したら止める。見える所に戻しても、勝手に鳴らさない", async ([, part]) => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {});
  let visible = true;
  let there = true;
  const m = await mount(() => (there ? <PageVisible visible={visible}>{part}</PageVisible> : null));
  expect(pause).not.toHaveBeenCalled();
  visible = false;
  await m.draw();
  expect(pause).toHaveBeenCalledTimes(1);
  visible = true;
  await m.draw();
  expect([pause.mock.calls.length, play.mock.calls.length]).toEqual([1, 0]);
  there = false;
  await m.draw();
  expect(pause).toHaveBeenCalledTimes(2);
});
