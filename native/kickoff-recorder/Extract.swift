// まとめた音声（.m4a）の一部を、区切りと同じ形の CAF（16bit の PCM・左右はそのまま）に書き出す。
// 起こせなかった区切りを、区切りを消したあとに起こし直すため（コアが区切りと同じ読み方で側ごとに WAV にする）
import AVFoundation
import Foundation

/// from〜to（音声の頭からの ms）を書き出し、書いたフレームの数を返す
func extractRange(_ input: URL, fromMs: Int, toMs: Int, to output: URL) throws -> Int {
  let file = try AVAudioFile(forReading: input, commonFormat: .pcmFormatFloat32, interleaved: false)
  let rate = file.processingFormat.sampleRate
  let channels = Int(file.processingFormat.channelCount)
  let start = AVAudioFramePosition(Double(max(0, fromMs)) / 1000 * rate)
  let end = min(file.length, AVAudioFramePosition(Double(max(fromMs, toMs)) / 1000 * rate))
  return try writeReplacing(output) { temporary in
    let out = try AVAudioFile(forWriting: temporary, settings: pcm16Settings(sampleRate: rate, channels: channels), commonFormat: .pcmFormatFloat32, interleaved: false)
    guard start < end else { return 0 }
    file.framePosition = start
    return try copyFrames(from: file, to: out, end: end)
  }
}
