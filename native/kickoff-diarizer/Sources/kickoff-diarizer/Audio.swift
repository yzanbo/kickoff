// 録音の .m4a から片側（左 = マイク・右 = アプリの音）だけを 16kHz の 1 チャンネルにして読む。
// 2 時間を 48kHz のまま読むと片側だけで 1.4GB になるので、少しずつ読んで変換し、16kHz の分（460MB）だけを持つ
import AVFoundation
import Foundation

/// 話者分離のモデルの音の速さ（Sortformer・pyannote とも 16kHz）
let modelRate = 16_000.0

enum AudioError: Error, CustomStringConvertible {
  case noChannel(Int, Int)
  case converter

  var description: String {
    switch self {
    case let .noChannel(channel, count): return "チャンネル \(channel) がありません（\(count) チャンネル）"
    case .converter: return "音の変換を作れません"
    }
  }
}

func readChannel(_ url: URL, channel: Int) throws -> [Float] {
  let file = try AVAudioFile(forReading: url)
  let source = file.processingFormat
  guard channel < Int(source.channelCount) else { throw AudioError.noChannel(channel, Int(source.channelCount)) }
  guard
    let mono = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: source.sampleRate, channels: 1, interleaved: false),
    let target = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: modelRate, channels: 1, interleaved: false),
    let converter = AVAudioConverter(from: mono, to: target)
  else { throw AudioError.converter }
  let chunk: AVAudioFrameCount = 1 << 16
  guard
    let readBuffer = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: chunk),
    let monoBuffer = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: chunk),
    let outBuffer = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: AVAudioFrameCount(Double(chunk) * modelRate / source.sampleRate) + 1024)
  else { throw AudioError.converter }
  var result: [Float] = []
  result.reserveCapacity(Int(Double(file.length) * modelRate / source.sampleRate) + 1024)
  var ended = false
  // 変換の状態を区切りの間で持ち越す（区切りごとに作り直すと、つなぎ目に音の段差が出る）
  while true {
    outBuffer.frameLength = 0
    var failure: NSError?
    let status = converter.convert(to: outBuffer, error: &failure) { _, inputStatus in
      if ended || file.framePosition >= file.length {
        ended = true
        inputStatus.pointee = .endOfStream
        return nil
      }
      do {
        try file.read(into: readBuffer, frameCount: chunk)
      } catch {
        ended = true
        inputStatus.pointee = .endOfStream
        return nil
      }
      let frames = Int(readBuffer.frameLength)
      memcpy(monoBuffer.floatChannelData![0], readBuffer.floatChannelData![channel], frames * MemoryLayout<Float>.size)
      monoBuffer.frameLength = readBuffer.frameLength
      inputStatus.pointee = frames > 0 ? .haveData : .endOfStream
      if frames == 0 { ended = true }
      return frames > 0 ? monoBuffer : nil
    }
    if let failure { throw failure }
    if outBuffer.frameLength > 0 {
      result.append(contentsOf: UnsafeBufferPointer(start: outBuffer.floatChannelData![0], count: Int(outBuffer.frameLength)))
    }
    if status == .endOfStream || status == .error { break }
  }
  return result
}

/// 外す時間（ms。もう片側の音が漏れて入った所など）を無音にする
func mute(_ samples: inout [Float], _ ranges: [(Int, Int)]) {
  for (start, end) in ranges {
    let from = max(0, Int(Double(start) * modelRate / 1000))
    let to = min(samples.count, Int(Double(end) * modelRate / 1000))
    if from < to { for i in from..<to { samples[i] = 0 } }
  }
}
