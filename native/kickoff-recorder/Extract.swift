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
  let settings: [String: Any] = [
    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate, AVNumberOfChannelsKey: channels,
    AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
  ]
  // 書きかけを読ませないよう、別の名前に書いてから置き換える
  let temporary = output.deletingLastPathComponent().appendingPathComponent("partial-" + output.lastPathComponent)
  try? FileManager.default.removeItem(at: temporary)
  var total = 0
  do {
    let out = try AVAudioFile(forWriting: temporary, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    if start < end {
      file.framePosition = start
      let chunk = AVAudioFrameCount(rate * 10)
      while file.framePosition < end {
        let want = AVAudioFrameCount(min(AVAudioFramePosition(chunk), end - file.framePosition))
        guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: want) else { break }
        try file.read(into: buffer, frameCount: want)
        if buffer.frameLength == 0 { break }
        try out.write(from: buffer)
        total += Int(buffer.frameLength)
      }
    }
  }
  try replaceFile(temporary, output)
  return total
}
