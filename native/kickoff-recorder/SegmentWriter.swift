// 区切りのファイルを書く。いまの区切りは届くたびに CAF に書き足す（落ちても、そこまで読める）。
// 切れ目は少し前の時刻に決まるので、いまの区切りの音は手元にも持ち、切るときに切れ目までを別の名前に書いてから置き換え、残りで次の区切りを始める
import AVFoundation
import Foundation

/// 録音の音の速さ（区切り・まとめた .m4a とも。装置の速さが違えば、受け取ったときに直す）
let recordingRate = 48_000.0

struct WrittenSegment {
  let index: Int
  let file: String
  let startFrame: Int
  let endFrame: Int
}

final class SegmentWriter {
  let folder: URL
  /// 2 = 左マイク・右アプリの音、1 = マイクだけ（アプリを「なし」で始めたとき）
  let channels: Int
  private let format: AVAudioFormat
  private(set) var index: Int
  /// いまの区切りの頭（録音の頭からのフレーム）
  private(set) var startFrame: Int
  private var left: [Float] = []
  private var right: [Float] = []
  private var file: AVAudioFile?

  init(folder: URL, channels: Int, nextIndex: Int, startFrame: Int) {
    self.folder = folder
    self.channels = channels
    format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: recordingRate, channels: AVAudioChannelCount(channels), interleaved: false)!
    index = nextIndex
    self.startFrame = startFrame
  }

  /// 録音の頭からの通しのフレームの数（書いた所まで）
  var totalFrames: Int { startFrame + left.count }

  static func fileName(_ index: Int) -> String { String(format: "seg-%04d.caf", index) }

  /// 16bit の PCM（2 時間で左右 1.4GB。停止で .m4a にまとめたあと、区切りを消すのはコア）
  private var settings: [String: Any] {
    [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: recordingRate, AVNumberOfChannelsKey: channels,
      AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false,
    ]
  }

  private func openFile(_ name: String) throws -> AVAudioFile {
    try AVAudioFile(forWriting: folder.appendingPathComponent(name), settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
  }

  private func buffer(_ l: ArraySlice<Float>, _ r: ArraySlice<Float>) -> AVAudioPCMBuffer? {
    guard !l.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(l.count)) else { return nil }
    buffer.frameLength = AVAudioFrameCount(l.count)
    l.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: l.count) }
    if channels == 2 { r.withUnsafeBufferPointer { buffer.floatChannelData![1].update(from: $0.baseAddress!, count: r.count) } }
    return buffer
  }

  /// 音を書き足す（left と right は同じ長さ）
  func append(left l: [Float], right r: [Float]) throws {
    guard !l.isEmpty else { return }
    if file == nil { file = try openFile(Self.fileName(index)) }
    if let buffer = buffer(l[...], r[...]) { try file?.write(from: buffer) }
    left.append(contentsOf: l)
    if channels == 2 { right.append(contentsOf: r) }
  }

  /// at（録音の頭からのフレーム）で切る。切れ目までを区切りのファイルとして書き直し、残りで次の区切りを始める
  func cut(at frame: Int) throws -> WrittenSegment? {
    let length = min(max(frame - startFrame, 0), left.count)
    guard length > 0 else { return nil }
    let name = Self.fileName(index)
    // 書きかけのファイルを閉じてから、切れ目までを別の名前に書いて置き換える（途中で落ちても、どちらかの形で読める）
    file = nil
    let temporary = "tmp-" + name
    do {
      let out = try openFile(temporary)
      if let buffer = buffer(left[..<length], channels == 2 ? right[..<length] : []) { try out.write(from: buffer) }
    }
    try replaceFile(folder.appendingPathComponent(temporary), folder.appendingPathComponent(name))
    let segment = WrittenSegment(index: index, file: name, startFrame: startFrame, endFrame: startFrame + length)
    let restLeft = Array(left[length...])
    let restRight = channels == 2 ? Array(right[length...]) : []
    index += 1
    startFrame += length
    left = []
    right = []
    try append(left: restLeft, right: restRight)
    return segment
  }

  /// 残りを最後の区切りにする（止めるとき）
  func finish() throws -> WrittenSegment? {
    defer { file = nil }
    guard !left.isEmpty else { return nil }
    file = nil
    let segment = WrittenSegment(index: index, file: Self.fileName(index), startFrame: startFrame, endFrame: startFrame + left.count)
    index += 1
    startFrame += left.count
    left = []
    right = []
    return segment
  }
}

/// 区切りのファイルを順に読み、1 つの AAC（.m4a）にまとめる。別の名前に書いてから置き換える。まとめた長さ（フレーム）を返す
func mergeSegments(_ files: [URL], to output: URL, channels: Int) throws -> Int {
  let settings: [String: Any] = [
    AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: recordingRate, AVNumberOfChannelsKey: channels,
    // 1 チャンネル 64kbps（左右で 1 時間およそ 58MB）
    AVEncoderBitRateKey: 64_000 * channels,
  ]
  let temporary = output.deletingLastPathComponent().appendingPathComponent("partial-" + output.lastPathComponent)
  try? FileManager.default.removeItem(at: temporary)
  var total = 0
  do {
    let out = try AVAudioFile(forWriting: temporary, settings: settings, commonFormat: .pcmFormatFloat32, interleaved: false)
    for url in files {
      // 読めない区切り（書き始めた直後に落ちたなど）は飛ばす。時刻がずれないよう、読めた長さだけを数える
      guard let input = try? AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false) else {
        log("区切りを読めないので飛ばした: \(url.lastPathComponent)")
        continue
      }
      guard input.processingFormat.sampleRate == recordingRate, input.processingFormat.channelCount == AVAudioChannelCount(channels) else {
        log("形の違う区切りを飛ばした: \(url.lastPathComponent) \(input.processingFormat)")
        continue
      }
      let chunk = AVAudioFrameCount(recordingRate * 10)
      while input.framePosition < input.length {
        guard let buffer = AVAudioPCMBuffer(pcmFormat: input.processingFormat, frameCapacity: chunk) else { break }
        try input.read(into: buffer, frameCount: chunk)
        if buffer.frameLength == 0 { break }
        try out.write(from: buffer)
        total += Int(buffer.frameLength)
      }
    }
  }
  try replaceFile(temporary, output)
  return total
}
