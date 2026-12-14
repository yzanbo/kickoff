// まとめの装置から音が届いているかを見分ける値と、届かないときにどこで止まっているかのログ
import CoreAudio
import Foundation
import os

final class CaptureStats {
  /// まとめの装置を動かした時刻と、最後に音を輪に書けた時刻（mach_absolute_time）
  var builtHostTime: UInt64 = 0
  var lastAudioHostTime: UInt64 = 0
  // 音の装置のスレッドだけが書く数（読み手はログに出すだけなので、読むときのずれは気にしない）
  private(set) var callbacks = 0
  private(set) var written = 0
  /// 動かしてから初めて音を書けた時刻（0 = まだ）
  private var firstAudioHostTime: UInt64 = 0
  var unmatched = 0
  /// 初めに届いた束ごとのチャンネルの数（配列は音の装置のスレッドと読み手の両方が触るので錠で守る）
  private var layout: [Int] = []
  private var composition = ""
  private let lock = OSAllocatedUnfairLock()

  /// まとめの装置を動かす前に数え直す
  func reset(composition: String) {
    callbacks = 0
    written = 0
    firstAudioHostTime = 0
    unmatched = 0
    lock.withLock {
      layout = []
      self.composition = composition
    }
  }

  /// 音の装置のスレッドから呼ぶ。初めの 1 回だけ束の並びを残す
  func called(_ buffers: UnsafeMutableAudioBufferListPointer) {
    callbacks += 1
    guard callbacks == 1 else { return }
    let channels = buffers.map { Int($0.mNumberChannels) }
    lock.withLock { layout = channels }
  }

  /// 音の装置のスレッドから、輪に書けたときに呼ぶ
  func wrote() {
    let now = mach_absolute_time()
    if written == 0 { firstAudioHostTime = now }
    written += 1
    lastAudioHostTime = now
  }

  /// 動かしてから一度でも音を書けたか（作り直しても届かないのを、作り直したことで見逃さないため）
  var deliversAudio: Bool { lastAudioHostTime > builtHostTime }

  /// 音を書けていない秒数（動かしてからまだ書けていなければ、動かしてからの秒数）
  var silentSeconds: Double { Double(mach_absolute_time() - max(lastAudioHostTime, builtHostTime)) / hostTicksPerSecond }

  /// ログの文。droppedFrames は輪が落とした音（録り始めからの通し。輪はまとめの装置を作り直しても替わらない）
  func summary(droppedFrames: Int) -> String {
    let (layout, composition) = lock.withLock { (self.layout, self.composition) }
    let first = firstAudioHostTime == 0 ? "まだ" : String(format: "%.2f 秒", Double(firstAudioHostTime - builtHostTime) / hostTicksPerSecond)
    return "初めの音まで \(first)・呼ばれた \(callbacks) 回・書けた \(written) 回・束が合わない \(unmatched) 回・届いた束 \(layout)・落とした音 \(droppedFrames) フレーム / \(composition)"
  }
}
