// 録音のコマンドが書く区切りのファイル（CAF・16bit の PCM・左マイク右アプリの音）から、片側の一部を WAV（1 チャンネル）に書き出す。
// 文字起こしは側ごとに別々に起こし（二重の起こしを文で見分けるため）、区切りの頭と尾の話し声のない所は渡さない（whisper が無音で決まり文句を作るため）。
// ffmpeg を使わずに読む（macOS の音声認識の方法では ffmpeg を求めないため）

export interface CafAudio {
  sampleRate: number;
  channels: number;
  /** 1 フレームのバイト数（16bit なら 2 × チャンネルの数） */
  bytesPerFrame: number;
  /** 音のバイトの始まり（ファイルの頭から）と長さ */
  dataOffset: number;
  dataBytes: number;
}

/** CAF の頭を読む（16bit の整数の PCM だけを受ける。書きかけで data の長さが -1 のときはファイルの終わりまで） */
export function readCafHeader(buf: Buffer): CafAudio {
  if (buf.length < 8 || buf.toString("latin1", 0, 4) !== "caff") throw new Error("CAF のファイルではありません");
  let pos = 8;
  let desc: { sampleRate: number; channels: number; bytesPerFrame: number; flags: number; format: string; bits: number } | null = null;
  while (pos + 12 <= buf.length) {
    const type = buf.toString("latin1", pos, pos + 4);
    const size = Number(buf.readBigInt64BE(pos + 4));
    const body = pos + 12;
    if (type === "desc") {
      desc = {
        sampleRate: buf.readDoubleBE(body),
        format: buf.toString("latin1", body + 8, body + 12),
        flags: buf.readUInt32BE(body + 12),
        bytesPerFrame: buf.readUInt32BE(body + 16),
        channels: buf.readUInt32BE(body + 24),
        bits: buf.readUInt32BE(body + 28),
      };
    } else if (type === "data") {
      if (!desc) throw new Error("CAF の形が data より後ろにあります");
      // 頭の 4 バイトは編集の回数
      const dataOffset = body + 4;
      const dataBytes = size < 0 ? buf.length - dataOffset : Math.min(size - 4, buf.length - dataOffset);
      // kCAFLinearPCMFormatFlagIsFloat = 1・IsLittleEndian = 2
      if (desc.format !== "lpcm" || desc.bits !== 16 || (desc.flags & 1) !== 0 || (desc.flags & 2) === 0) throw new Error("16bit の整数の PCM（リトルエンディアン）の CAF だけを読めます");
      return { sampleRate: desc.sampleRate, channels: desc.channels, bytesPerFrame: desc.bytesPerFrame, dataOffset, dataBytes };
    }
    if (size < 0) break;
    pos = body + size;
  }
  throw new Error("CAF に音がありません");
}

/** 1 チャンネル 16bit の WAV の頭 */
function wavHeader(sampleRate: number, dataBytes: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write("WAVE", 8, "latin1");
  h.write("fmt ", 12, "latin1");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "latin1");
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

/** CAF の channel（0 = 左）の [fromMs, toMs)（ファイルの頭から）を、1 チャンネルの WAV にする（範囲はファイルの長さに収める） */
export function cafChannelToWav(buf: Buffer, channel: number, fromMs: number, toMs: number): Buffer {
  const caf = readCafHeader(buf);
  if (channel < 0 || channel >= caf.channels) throw new Error(`CAF にチャンネル ${channel} がありません`);
  const frames = Math.floor(caf.dataBytes / caf.bytesPerFrame);
  const from = Math.max(0, Math.min(frames, Math.floor((fromMs * caf.sampleRate) / 1000)));
  const to = Math.max(from, Math.min(frames, Math.ceil((toMs * caf.sampleRate) / 1000)));
  const out = Buffer.alloc((to - from) * 2);
  for (let i = from; i < to; i++) out.writeInt16LE(buf.readInt16LE(caf.dataOffset + i * caf.bytesPerFrame + channel * 2), (i - from) * 2);
  return Buffer.concat([wavHeader(Math.round(caf.sampleRate), out.length), out]);
}

/** 左右の音の大きさ（dB）を frameMs ごとに出す（二重を音でも見分けるため。1 チャンネルなら app は空） */
export function cafFrameLevels(buf: Buffer, frameMs: number): { mic: number[]; app: number[] } {
  const caf = readCafHeader(buf);
  const frames = Math.floor(caf.dataBytes / caf.bytesPerFrame);
  const per = Math.max(1, Math.round((caf.sampleRate * frameMs) / 1000));
  const out = { mic: [] as number[], app: [] as number[] };
  const level = (sum: number) => 10 * Math.log10(sum / per / (32768 * 32768) + 1e-10);
  for (let start = 0; start + per <= frames; start += per) {
    let left = 0;
    let right = 0;
    for (let i = start; i < start + per; i++) {
      const at = caf.dataOffset + i * caf.bytesPerFrame;
      const l = buf.readInt16LE(at);
      left += l * l;
      if (caf.channels > 1) {
        const r = buf.readInt16LE(at + 2);
        right += r * r;
      }
    }
    out.mic.push(level(left));
    if (caf.channels > 1) out.app.push(level(right));
  }
  return out;
}
