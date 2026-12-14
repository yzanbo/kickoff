// 装置の速さの音を録音の速さに直す（Recorder.drain が輪から取り出すたびに通す）
import AVFoundation
import Foundation

/// 装置の速さの音を録音の速さ（48kHz）に直す（左右とも同じ変換）
final class Resampler {
  private var converter: AVAudioConverter?
  private var inputRate = 0.0

  func convert(_ left: [Float], _ right: [Float], from rate: Double) -> ([Float], [Float]) {
    guard rate != recordingRate, rate > 0 else { return (left, right) }
    if rate != inputRate || converter == nil {
      let input = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 2, interleaved: false)!
      let output = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: recordingRate, channels: 2, interleaved: false)!
      converter = AVAudioConverter(from: input, to: output)
      inputRate = rate
    }
    guard let converter, let source = AVAudioPCMBuffer(pcmFormat: converter.inputFormat, frameCapacity: AVAudioFrameCount(left.count)) else { return (left, right) }
    source.frameLength = AVAudioFrameCount(left.count)
    left.withUnsafeBufferPointer { source.floatChannelData![0].update(from: $0.baseAddress!, count: left.count) }
    right.withUnsafeBufferPointer { source.floatChannelData![1].update(from: $0.baseAddress!, count: right.count) }
    let capacity = AVAudioFrameCount(Double(left.count) * recordingRate / rate) + 64
    guard let out = AVAudioPCMBuffer(pcmFormat: converter.outputFormat, frameCapacity: capacity) else { return (left, right) }
    var fed = false
    var error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if fed {
        status.pointee = .noDataNow
        return nil
      }
      fed = true
      status.pointee = .haveData
      return source
    }
    let n = Int(out.frameLength)
    return (Array(UnsafeBufferPointer(start: out.floatChannelData![0], count: n)), Array(UnsafeBufferPointer(start: out.floatChannelData![1], count: n)))
  }
}
