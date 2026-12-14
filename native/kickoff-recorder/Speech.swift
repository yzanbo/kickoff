// 話し声の見分け（SoundAnalysis の組み込みの分類）。音量でなく声かどうかで見る。
// 1 秒の見る範囲を 0.5 秒ずつずらして分類し、0.5 秒ごとの小さな区間（ブロック）に「話し声があった」を付ける
import AVFoundation
import Foundation
import SoundAnalysis

/// 話し声の区間の長さ（秒。区切りの切れ目はこの単位で探す）
let speechBlockSeconds = 0.5
/// 話し声と見なす確かさ（試しでは、話し声は 0.74〜0.96、ほかの音は 0.01 だった）
private let speechConfidence = 0.5

final class SpeechTrack: NSObject, SNResultsObserving {
  private let format: AVAudioFormat
  private let analyzer: SNAudioStreamAnalyzer
  /// 分類は重いので、録音の作業の列とは別の列で順に流す
  private let queue: DispatchQueue
  private let lock = NSLock()
  /// ブロックごとの「話し声があった」（録音の頭からの通し番号）
  private var blocks: [Bool] = []
  /// 分類を終えたブロックの数（これより前は確か）
  private var analyzed = 0
  private var position: AVAudioFramePosition = 0

  init(sampleRate: Double, label: String) throws {
    format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1)!
    analyzer = SNAudioStreamAnalyzer(format: format)
    queue = DispatchQueue(label: "kickoff-recorder.speech.\(label)")
    super.init()
    let request = try SNClassifySoundRequest(classifierIdentifier: .version1)
    request.windowDuration = CMTime(seconds: 1.0, preferredTimescale: 48_000)
    request.overlapFactor = 0.5
    try analyzer.add(request, withObserver: self)
  }

  /// 音を足す（録音の頭からの続き）
  func feed(_ samples: [Float]) {
    guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)) else { return }
    buffer.frameLength = AVAudioFrameCount(samples.count)
    samples.withUnsafeBufferPointer { buffer.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
    let at = position
    position += AVAudioFramePosition(samples.count)
    queue.async { [analyzer] in analyzer.analyze(buffer, atAudioFramePosition: at) }
  }

  /// 残りを分類し終えるまで待つ（止めるとき。最後の区切りの話し声の範囲を確かにするため）
  func finish() {
    queue.sync { analyzer.completeAnalysis() }
    lock.lock()
    analyzed = max(analyzed, Int((Double(position) / format.sampleRate / speechBlockSeconds).rounded(.up)))
    lock.unlock()
  }

  /// 分類を終えた所（録音の頭からの秒）
  var analyzedSeconds: Double {
    lock.lock()
    defer { lock.unlock() }
    return Double(analyzed) * speechBlockSeconds
  }

  func isSpeech(block: Int) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return block >= 0 && block < blocks.count && blocks[block]
  }

  /// 最後に話し声があったブロックの終わり（録音の頭からの秒。まだなければ nil）
  var lastSpeechEnd: Double? {
    lock.lock()
    defer { lock.unlock() }
    guard let last = blocks.lastIndex(of: true) else { return nil }
    return Double(last + 1) * speechBlockSeconds
  }

  /// 初めて話し声があったブロックの頭（まだなければ nil）
  var firstSpeechStart: Double? {
    lock.lock()
    defer { lock.unlock() }
    return blocks.firstIndex(of: true).map { Double($0) * speechBlockSeconds }
  }

  /// 範囲の中の話し声の範囲（ミリ秒。from を 0 とする）
  func ranges(from start: Double, to end: Double) -> [[Int]] {
    lock.lock()
    defer { lock.unlock() }
    var result: [[Int]] = []
    var block = Int((start / speechBlockSeconds).rounded(.down))
    while Double(block) * speechBlockSeconds < end {
      if block >= 0, block < blocks.count, blocks[block] {
        let from = max(start, Double(block) * speechBlockSeconds) - start
        let to = min(end, Double(block + 1) * speechBlockSeconds) - start
        let fromMs = Int((from * 1000).rounded())
        let toMs = Int((to * 1000).rounded())
        if let last = result.last, last[1] >= fromMs {
          result[result.count - 1][1] = toMs
        } else {
          result.append([fromMs, toMs])
        }
      }
      block += 1
    }
    return result
  }

  // MARK: - SNResultsObserving（分類の列から呼ばれる）

  func request(_ request: SNRequest, didProduce result: SNResult) {
    guard let result = result as? SNClassificationResult else { return }
    let confidence = result.classification(forIdentifier: "speech")?.confidence ?? 0
    let start = result.timeRange.start.seconds
    let end = start + result.timeRange.duration.seconds
    let first = Int((start / speechBlockSeconds).rounded(.down))
    let last = Int((end / speechBlockSeconds).rounded(.up))
    lock.lock()
    if blocks.count < last { blocks.append(contentsOf: [Bool](repeating: false, count: last - blocks.count)) }
    if confidence >= speechConfidence {
      for block in max(first, 0)..<last { blocks[block] = true }
    }
    analyzed = max(analyzed, Int((end / speechBlockSeconds).rounded(.down)))
    lock.unlock()
  }

  func request(_ request: SNRequest, didFailWithError error: Error) {
    log("話し声の見分けに失敗: \(error)")
  }
}
