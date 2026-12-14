// 区切り 1 つを文字にする: 側ごとに、話し声の範囲だけを WAV に書き出して起こし、録音の頭からの時刻にそろえ、マイクの側からアプリの側の写りを落として、
// ノートに足す行にする。起こせなかった区切りは「起こせませんでした」の行にする（音声は残るので、あとで起こし直せる）
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { RecorderSegment } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingNoteOp } from "@shared/meetingRecording/noteOps";
import type { TimedOptions, VoiceApi } from "@/features/voice/core/index";
import { cafChannelToWav, cafFrameLevels } from "./caf";
import { dropEchoes, LEVEL_FRAME_MS } from "./echoModel";
import type { AppendMeta } from "./store";
import { noteLinesOf, orderUtterances, SIDE_CHANNEL, speechWindow, untranscribedLineOf, utterancesOf, type LinePlace, type RecordingSide, type Utterance } from "./transcriptModel";

export interface TranscribedSegment {
  op: Extract<MeetingNoteOp, { kind: "append" }>;
  meta: AppendMeta;
  /** アプリの側の発言（次の区切りの二重の見分けに使う: 区切りの切れ目の前後 3 秒を見るため） */
  app: Utterance[];
  /** 起こせなかった理由（起こせたなら null） */
  error: string | null;
}

/** 側の発言を起こす（話し声がなければ空） */
async function transcribeSide(voice: VoiceApi, caf: Buffer, segment: RecorderSegment, side: RecordingSide, opts: TimedOptions): Promise<Utterance[]> {
  const speech = side === "mic" ? segment.speech.mic : segment.speech.app;
  const window = speech ? speechWindow(speech, segment.end_ms - segment.start_ms) : null;
  if (!window) return [];
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kickoff-meeting-"));
  try {
    const wav = path.join(dir, `${side}.wav`);
    await fs.writeFile(wav, cafChannelToWav(caf, SIDE_CHANNEL[side], window[0], window[1]));
    return utterancesOf(side, await voice.transcribeTimed(wav, opts), segment.start_ms + window[0]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** 区切りを起こして、後に足す操作にする（previousApp は前の区切りのアプリの側の発言） */
export async function transcribeSegment(
  d: { voice: VoiceApi },
  input: { folder: string; segment: RecorderSegment; opts: TimedOptions; place: LinePlace; previousApp: readonly Utterance[] },
): Promise<TranscribedSegment> {
  const { segment, place } = input;
  try {
    const caf = await fs.readFile(path.join(input.folder, segment.file));
    const mic = await transcribeSide(d.voice, caf, segment, "mic", input.opts);
    const app = segment.speech.app ? await transcribeSide(d.voice, caf, segment, "app", input.opts) : [];
    const echo = dropEchoes(mic, [...input.previousApp, ...app], app.length > 0 ? { ...cafFrameLevels(caf, LEVEL_FRAME_MS), originMs: segment.start_ms } : null);
    const utterances = orderUtterances([...echo.kept, ...app]);
    return {
      op: { kind: "append", segment: segment.index, lines: noteLinesOf(utterances, place) },
      meta: { audio: place.audio, utterances, dropped: echo.dropped.map((u) => [u.startMs, u.endMs]), segment: segment.index, failed: null },
      app,
      error: null,
    };
  } catch (e) {
    const line = untranscribedLineOf(segment, place);
    return {
      op: { kind: "append", segment: segment.index, lines: [line] },
      meta: { audio: place.audio, utterances: [], dropped: [], segment: segment.index, failed: { start_ms: segment.start_ms, end_ms: segment.end_ms, speech: segment.speech, line } },
      app: [],
      error: errorMessage(e),
    };
  }
}
