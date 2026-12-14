// 音の大きさ（0.1 秒の区間ごとの RMS）。区切りの切れ目（いちばん小さい所）と、アプリの音が鳴っていた所の見張りに使う
import Foundation

/// アプリの音が鳴っていると見なす大きさ（0.1 秒の RMS。およそ -50dBFS）
private let appSoundLevel: Float = 0.003

struct EnergyMeter {
  /// 区間ごとの音の大きさ（左右の大きいほう。録音の頭からの通し番号）
  private(set) var blocks: [Float] = []
  /// 最後にアプリの音（右）が鳴っていた区間の終わり（録音の頭からの秒。話し声でなくてもよい。まだ鳴っていなければ nil）
  private(set) var lastAppSound: Double?
  private var sumLeft: Float = 0
  private var sumRight: Float = 0
  private var count = 0

  /// 録音の速さの音を足す（left と right は同じ長さ。区間の途中で終わった分は、次に足す音と合わせて測る）
  mutating func add(_ left: [Float], _ right: [Float]) {
    let blockFrames = Int(recordingRate * energyBlockSeconds)
    for i in 0..<left.count {
      sumLeft += left[i] * left[i]
      sumRight += right[i] * right[i]
      count += 1
      if count == blockFrames {
        let l = (sumLeft / Float(blockFrames)).squareRoot()
        let r = (sumRight / Float(blockFrames)).squareRoot()
        blocks.append(max(l, r))
        if r >= appSoundLevel { lastAppSound = Double(blocks.count) * energyBlockSeconds }
        sumLeft = 0
        sumRight = 0
        count = 0
      }
    }
  }

  /// 区間の音の大きさ（まだ測っていない区間は、切れ目に選ばれないよう最大にする）
  func level(_ block: Int) -> Float { block >= 0 && block < blocks.count ? blocks[block] : .greatestFiniteMagnitude }
}
