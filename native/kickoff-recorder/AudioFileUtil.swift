// 音声のファイルの読み書きの補助（区切りの形・書きかけを読ませない書き方・少しずつ写す）
import AVFoundation
import Foundation

/// 区切りの形: 16bit の PCM の CAF（左右を交互に並べる。2 時間で左右 1.4GB。停止で .m4a にまとめたあと、区切りを消すのはコア）
func pcm16Settings(sampleRate: Double, channels: Int) -> [String: Any] {
  [
    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: sampleRate, AVNumberOfChannelsKey: channels,
    AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
  ]
}

/// write に渡した別の名前（partial-<名前>）に書かせてから output に置き換える（書きかけを読ませないため）
func writeReplacing<Result>(_ output: URL, _ write: (URL) throws -> Result) throws -> Result {
  let temporary = output.deletingLastPathComponent().appendingPathComponent("partial-" + output.lastPathComponent)
  try? FileManager.default.removeItem(at: temporary)
  let result = try write(temporary)
  try replaceFile(temporary, output)
  return result
}

/// input の今の位置から end（フレーム）までを 10 秒ずつ読んで out に書き、書いたフレームの数を返す（長い音声を一度に持たないため）
func copyFrames(from input: AVAudioFile, to out: AVAudioFile, end: AVAudioFramePosition) throws -> Int {
  let chunk = AVAudioFramePosition(input.processingFormat.sampleRate * 10)
  var total = 0
  while input.framePosition < end {
    let want = AVAudioFrameCount(min(chunk, end - input.framePosition))
    guard let buffer = AVAudioPCMBuffer(pcmFormat: input.processingFormat, frameCapacity: want) else { break }
    try input.read(into: buffer, frameCount: want)
    if buffer.frameLength == 0 { break }
    try out.write(from: buffer)
    total += Int(buffer.frameLength)
  }
  return total
}
