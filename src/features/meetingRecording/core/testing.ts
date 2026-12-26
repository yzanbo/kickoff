// 会議の録音のテストの補助（区切りのファイルを作る・録音のコマンドの偽物）。テストからだけ使う
import { tempDir } from "@/foundation/core/testing/tempDir";
import { writeFile } from "node:fs/promises";
import type { RecorderEvent, RecorderRequest, RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingRecordingApp, MeetingRecordingMenuPlace, MeetingRecordingPlace, MeetingRecordingSpawnRequest, MeetingRecordingSpawnResult } from "@shared/meetingRecording/types";
import type { DiarizeRequest } from "./helpers";
import type { MeetingRecordingEnv } from "./index";
import type { RecorderHandlers } from "./recorderClient";
import type { DiarTurn } from "./speakerModel";

/**
 * メインと録音のコマンドと補助コマンドの偽物。spawn で「動いている」になり、テストが emit で知らせを送り、end で切る。
 * 話者分離は channel ごとの turns を返す（diarizeError があれば失敗）。merge は呼ばれたフォルダを覚える
 */
export function fakeMeetingRecording() {
  let handlers: RecorderHandlers | null = null;
  const fake = {
    /** false ならコアだけの起動（メインがない） */
    available: true,
    spawned: [] as MeetingRecordingSpawnRequest[],
    spawnResult: { ok: true, pid: 4242 } as MeetingRecordingSpawnResult,
    running: false,
    /** 録音のコマンドが話せない古い形を名乗る（つながらない） */
    incompatible: false,
    sent: [] as RecorderRequest[],
    busy: [] as boolean[],
    notices: [] as { title: string; body: string; openMenu: boolean }[],
    /** 開くよう頼んだシステム設定の許可の項目 */
    privacy: [] as string[],
    pressKey: () => {},
    /** メニューバーで置き場所を選ぶ */
    startAt: (_place: MeetingRecordingPlace) => {},
    /** メニューバーに送った置き場所の並び（送るたびに足す） */
    places: [] as MeetingRecordingMenuPlace[][],
    diarized: [] as DiarizeRequest[],
    turns: { 0: [], 1: [] } as Record<number, DiarTurn[]>,
    diarizeError: null as string | null,
    /** 話者分離をここまで待たせる（分析の間の様子を確かめる。null なら待たせない） */
    diarizeUntil: null as Promise<void> | null,
    merged: [] as string[],
    /** 区切りをまとめるのをここまで待たせる（音声を置く前の様子を確かめる。null なら待たせない） */
    mergeUntil: null as Promise<void> | null,
    /** 区切りから書き出した音声（起こし直す。録音のコマンドの extract の偽物）: [音声, 頭の ms, 終わりの ms] */
    extracted: [] as [string, number, number][],
    /** 区切りの書き出しをここまで待たせる（起こし直しの間の様子を確かめる。null なら待たせない） */
    extractUntil: null as Promise<void> | null,
    /** 録る音に選べるアプリ（録音のコマンドの apps の偽物） */
    apps: [] as MeetingRecordingApp[],
    /** Darwin のリリース（既定は macOS 15。人数を入れて分け直せる） */
    darwinRelease: "24.0.0" as string | null,
    /** 録音のコマンドから知らせを送る（つないでいなければ何もしない） */
    emit: (event: RecorderEvent) => handlers?.onEvent(event),
    /** 録音のコマンドが終わった（ソケットが閉じた） */
    end() {
      fake.running = false;
      const h = handlers;
      handlers = null;
      h?.onClose();
    },
    env(): MeetingRecordingEnv {
      return {
        diarizerCache: tempDir(),
        host: !fake.available
          ? null
          : {
              spawn: async (request) => {
                fake.spawned.push(request);
                if (fake.spawnResult.ok) fake.running = true;
                return fake.spawnResult;
              },
              onKeyPressed: (fn) => void (fake.pressKey = fn),
              onStartAt: (fn) => void (fake.startAt = fn),
              setPlaces: (places) => void fake.places.push(places),
              setBusy: (busy) => void fake.busy.push(busy),
              notify: (title, body) => void fake.notices.push({ title, body, openMenu: false }),
              askPlace: (title, body) => void fake.notices.push({ title, body, openMenu: true }),
              openPrivacy: (pane) => void fake.privacy.push(pane),
            },
        connect: async (h) => {
          if (!fake.running) return null;
          if (fake.incompatible) {
            h.onIncompatible(0);
            return null;
          }
          handlers = h;
          return { send: (request) => (fake.sent.push(request), true), close: () => {} };
        },
        diarize: async (request) => {
          fake.diarized.push(request);
          await fake.diarizeUntil;
          if (fake.diarizeError) throw new Error(fake.diarizeError);
          return fake.turns[request.channel] ?? [];
        },
        listApps: async () => fake.apps,
        darwinRelease: fake.darwinRelease,
        merge: async (folder) => {
          fake.merged.push(folder);
          await fake.mergeUntil;
          return { audio: "audio.m4a", duration_ms: 0 };
        },
        extract: async (request) => {
          fake.extracted.push([request.audio, request.fromMs, request.toMs]);
          await fake.extractUntil;
          const frames = Math.max(0, request.toMs - request.fromMs);
          await writeFile(request.out, testCaf({ sampleRate: 1000, frames, channels: 2, sample: () => 0 }));
        },
      };
    },
  };
  return fake;
}

/** 録音のコマンドの状態（足りない所はふつうの録り始めの値） */
export function testRecorderState(state: Partial<RecorderState> & Pick<RecorderState, "id" | "dir">): RecorderState {
  return {
    format: 1,
    protocol: 1,
    pid: 4242,
    state: "recording",
    started_at: "2026-12-13T01:00:00Z",
    source: { kind: "all" },
    channels: 2,
    sample_rate: 48_000,
    elapsed_ms: 0,
    segments: [],
    gaps: [],
    notices: [],
    question: null,
    app_running: null,
    mic: "MacBook Pro のマイク",
    stop_reason: null,
    audio: null,
    error: null,
    clients: ["main", "core"],
    ...state,
  };
}

/** 録音のコマンドと同じ形の CAF（16bit の整数・リトルエンディアン・左右を交互に並べる） */
export function testCaf(opts: { sampleRate: number; frames: number; channels: number; sample: (frame: number, channel: number) => number }): Buffer {
  const bytesPerFrame = 2 * opts.channels;
  const desc = Buffer.alloc(32);
  desc.writeDoubleBE(opts.sampleRate, 0);
  desc.write("lpcm", 8, "latin1");
  desc.writeUInt32BE(2, 12);
  desc.writeUInt32BE(bytesPerFrame, 16);
  desc.writeUInt32BE(1, 20);
  desc.writeUInt32BE(opts.channels, 24);
  desc.writeUInt32BE(16, 28);
  const data = Buffer.alloc(4 + opts.frames * bytesPerFrame);
  for (let i = 0; i < opts.frames; i++) for (let ch = 0; ch < opts.channels; ch++) data.writeInt16LE(opts.sample(i, ch), 4 + i * bytesPerFrame + ch * 2);
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(12);
    head.write(type, 0, "latin1");
    head.writeBigInt64BE(BigInt(body.length), 4);
    return Buffer.concat([head, body]);
  };
  const file = Buffer.alloc(8);
  file.write("caff", 0, "latin1");
  file.writeUInt16BE(1, 4);
  return Buffer.concat([file, chunk("desc", desc), chunk("data", data)]);
}
