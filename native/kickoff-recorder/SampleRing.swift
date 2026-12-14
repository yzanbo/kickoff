// 音の受け渡しの輪（音の装置のスレッドが書き、録音の作業の列が 0.1 秒ごとに読む）。左 = マイク・右 = アプリの音
import Foundation
import os

final class SampleRing {
  private let capacity: Int
  private let left: UnsafeMutablePointer<Float>
  private let right: UnsafeMutablePointer<Float>
  /// 書いた・読んだフレームの数（先頭からの通し。輪の中の位置は capacity で割った余り）
  private var written = 0
  private var read = 0
  /// 読み手が遅れて上書きしたフレームの数（落とした音。ログに出す）
  private var dropped = 0
  /// 音の装置のスレッドで待たないよう、短く持つ錠を使う
  private let lock = OSAllocatedUnfairLock()

  init(capacityFrames: Int) {
    capacity = capacityFrames
    left = .allocate(capacity: capacityFrames)
    right = .allocate(capacity: capacityFrames)
  }

  deinit {
    left.deallocate()
    right.deallocate()
  }

  /// frames だけ書く（mic・app が nil の側は 0。stride は束の中のチャンネルの数で、1 本目のチャンネルを取る）
  func write(mic: UnsafePointer<Float>?, micStride: Int, app: UnsafePointer<Float>?, appStride: Int, frames: Int) {
    lock.lock()
    defer { lock.unlock() }
    for i in 0..<frames {
      let at = (written + i) % capacity
      left[at] = mic.map { $0[i * micStride] } ?? 0
      right[at] = app.map { $0[i * appStride] } ?? 0
    }
    advance(frames)
  }

  /// 途切れた時間を 0 で埋める（録音の時刻を Mac の時計に合わせたままにするため）
  func writeSilence(frames: Int) {
    lock.lock()
    defer { lock.unlock() }
    for i in 0..<frames {
      let at = (written + i) % capacity
      left[at] = 0
      right[at] = 0
    }
    advance(frames)
  }

  private func advance(_ frames: Int) {
    written += frames
    if written - read > capacity {
      dropped += written - read - capacity
      read = written - capacity
    }
  }

  /// 録り始めから落としたフレームの数（音の装置のスレッドが書くので錠の中で読む）
  var droppedFrames: Int { lock.withLock { dropped } }

  /// たまった分をすべて取り出す
  func drain() -> (left: [Float], right: [Float]) {
    lock.lock()
    defer { lock.unlock() }
    let count = written - read
    var l = [Float](repeating: 0, count: count)
    var r = [Float](repeating: 0, count: count)
    for i in 0..<count {
      let at = (read + i) % capacity
      l[i] = left[at]
      r[i] = right[at]
    }
    read = written
    return (l, r)
  }
}
