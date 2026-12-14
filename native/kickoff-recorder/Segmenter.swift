// 区切りの切れ目を決める。言葉の途中で切ると whisper が続きを落とすので、話し声のない所で切る。
// 無音が来ないまま長さの上限に来たら、最後の数秒のうち、いちばん音の小さい所で切る
import Foundation

/// 音の大きさを測る区間の長さ（秒）
let energyBlockSeconds = 0.1
/// 切ってよい無音の長さ（話し声のないブロックがこれだけ続いた所の真ん中で切る）
private let silentBlocksToCut = 2

struct SegmentRules {
  /// 区切りの短い側（これより後の無音で切る）
  let minSeconds: Double
  /// 無音が来ないときに切る長さ
  let maxSeconds: Double
  /// 無音が来ないときに、いちばん小さい所を探す最後の秒数
  let quietSearchSeconds: Double
}

/// 区切りの切れ目（録音の頭からの秒）。まだ切らないなら nil。
/// - start: いまの区切りの頭（秒）
/// - analyzed: 話し声の見分けを終えた所（秒。左右のうち遅いほう）
/// - buffered: 手元にある音の終わり（秒。見分けが止まっても、上限より大きく遅れたら音の大きさだけで切る）
/// - isSpeech: 0.5 秒のブロックに、左右のどちらかで話し声があったか
/// - energy: 0.1 秒の区間の音の大きさ（左右の大きいほう）
func chooseCut(start: Double, analyzed: Double, buffered: Double, rules: SegmentRules, isSpeech: (Int) -> Bool, energy: (Int) -> Float) -> Double? {
  let firstBlock = Int(((start + rules.minSeconds) / speechBlockSeconds).rounded(.up))
  let endBlock = Int((analyzed / speechBlockSeconds).rounded(.down))
  var run = 0
  if firstBlock < endBlock {
    for block in firstBlock..<endBlock {
      run = isSpeech(block) ? 0 : run + 1
      if run == silentBlocksToCut {
        // 無音の 2 つのブロックの境目（前後に 0.5 秒ずつ無音が残る）
        return Double(block) * speechBlockSeconds
      }
    }
  }
  let overLimit = analyzed - start >= rules.maxSeconds
  // 見分けが大きく遅れた（止まった）ときも、区切りが伸び続けないよう上限で切る
  let stalled = buffered - start >= rules.maxSeconds + 15
  guard overLimit || stalled else { return nil }
  return quietestPoint(from: start + rules.maxSeconds - rules.quietSearchSeconds, to: start + rules.maxSeconds, energy: energy)
}

/// from〜to のうち、いちばん音の小さい 0.1 秒の区間の真ん中（秒）
func quietestPoint(from: Double, to: Double, energy: (Int) -> Float) -> Double {
  let first = Int((from / energyBlockSeconds).rounded(.up))
  let last = max(first, Int((to / energyBlockSeconds).rounded(.down)) - 1)
  var best = first
  var bestValue = Float.greatestFiniteMagnitude
  for block in first...last {
    let value = energy(block)
    if value < bestValue {
      best = block
      bestValue = value
    }
  }
  return (Double(best) + 0.5) * energyBlockSeconds
}
