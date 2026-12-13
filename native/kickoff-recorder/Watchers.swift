// 止め忘れ・会議の終わり・Mac の音の許可・ディスクの空きの見張り（Kickoff が止まっている間も効くよう、録音のコマンドの中でする）。
// 時刻は録音の頭からの音の秒（眠っている間は録らないので、Mac の時計でなく音の長さで数える）
import Foundation

/// 見張りの材料（録音の作業の列が 0.1 秒ごとに集める）
struct WatchInput {
  /// 録音の頭からの音の秒
  let now: Double
  /// 最後に話し声があった所（左右どちらか。なければ nil）
  let lastSpeech: Double?
  /// 最後にマイクの話し声があった所
  let lastMicSpeech: Double?
  /// アプリの音で初めて話し声があった所
  let firstAppSpeech: Double?
  /// 最後にアプリの音が鳴っていた所（話し声でなくてもよい）
  let lastAppSound: Double?
  /// 選んだアプリのプロセスがマイクを使っているか（アプリを選んでいないときは nil）
  let appUsingMic: Bool?
  /// 録る対象のプロセスが音を出しているか（タップがないときは false）
  let appOutputting: Bool
  /// タップの音が全くの 0 のまま続いている所の頭（0 でない音が一度でも来たら、そのあとはずっと nil）
  let tapZeroSince: Double?
}

/// 答えを待つ問い（止め忘れ・会議の終わり）。答え（続ける）がなければ stopAt で止める
struct Question {
  let id: String
  /// idle = 話し声がない/ meeting_ended = 会議が終わったようだ
  let kind: String
  let askedAt: Double
  let stopAt: Double
}

enum WatchAction {
  case ask(Question)
  case clear(Question)
  case notice(kind: String, detail: String?)
  case stop(String)
}

struct Watchers {
  let timings: Timings
  private(set) var question: Question?
  private var counter = 0
  /// 「続ける」を押した所（止め忘れはここから数え直す）
  private var continuedAt = 0.0
  /// 選んだアプリが録音を始めたあとにマイクを使ったかと、放した所
  private var appUsedMic = false
  private var releasedAt: Double?
  private var askedForRelease = false
  /// マイクを使ったと見えないアプリのための、代わりの判定にしているか
  private(set) var fallback = false
  private var askedForFallback = false
  private var outputtingSince: Double?
  private var warnedSilentTap = false

  init(timings: Timings) {
    self.timings = timings
  }

  private mutating func ask(_ kind: String, at now: Double) -> WatchAction {
    counter += 1
    let asked = Question(id: "q\(counter)", kind: kind, askedAt: now, stopAt: now + timings.answerWait)
    question = asked
    return .ask(asked)
  }

  /// 「続ける」が届いた
  mutating func answer(at now: Double) -> Question? {
    continuedAt = now
    defer { question = nil }
    return question
  }

  mutating func update(_ input: WatchInput) -> [WatchAction] {
    var actions: [WatchAction] = []
    let now = input.now
    // 答えを待っている問いは、答えがなければ止める。話し声が戻った・アプリがマイクを使い直したら取り下げる（会議の途中で止めないため）
    if let asked = question {
      let speechResumed = asked.kind == "idle" && (input.lastSpeech ?? -1) > asked.askedAt
      let meetingResumed = asked.kind == "meeting_ended" && (input.appUsingMic == true || (fallback && max(input.lastAppSound ?? -1, input.lastMicSpeech ?? -1) > asked.askedAt))
      if speechResumed || meetingResumed {
        question = nil
        actions.append(.clear(asked))
      } else if now >= asked.stopAt {
        actions.append(.stop("unanswered"))
        return actions
      }
    }
    // 止め忘れ: 左右どちらにも話し声がないまま続いた
    let quietSince = max(input.lastSpeech ?? 0, continuedAt)
    if question == nil, now - quietSince >= timings.idleAsk { actions.append(ask("idle", at: now)) }
    if let using = input.appUsingMic { actions += watchMeeting(input, using: using) }
    actions += watchTap(input)
    return actions
  }

  /// 会議の終わり: 選んだアプリが録音のあとにマイクを使い、放したまま続いたら聞く
  private mutating func watchMeeting(_ input: WatchInput, using: Bool) -> [WatchAction] {
    let now = input.now
    if using {
      appUsedMic = true
      releasedAt = nil
      askedForRelease = false
      fallback = false
      return []
    }
    if appUsedMic {
      let since = releasedAt ?? now
      releasedAt = since
      if !askedForRelease, now - since >= timings.micRelease, question == nil {
        askedForRelease = true
        return [ask("meeting_ended", at: now)]
      }
      return []
    }
    // マイクを使ったと見えないまま、アプリの音に話し声が続いたら、代わりの判定に切り替える
    if !fallback, let first = input.firstAppSpeech, now - first >= timings.fallbackAfter {
      fallback = true
      log("会議のアプリがマイクを使ったと見えないので、音の途切れで会議の終わりを見る")
    }
    guard fallback else { return [] }
    // 代わりの判定: アプリの音とマイクの声の両方が途切れたら聞く
    let lastActivity = max(input.lastAppSound ?? 0, input.lastMicSpeech ?? 0)
    if now - lastActivity < timings.fallbackSilence {
      askedForFallback = false
      return []
    }
    if !askedForFallback, question == nil {
      askedForFallback = true
      return [ask("meeting_ended", at: now)]
    }
    return []
  }

  /// Mac の音の許可がない見込み: 録るプロセスが音を出しているのに、タップが全くの 0 のまま続いた
  private mutating func watchTap(_ input: WatchInput) -> [WatchAction] {
    let now = input.now
    outputtingSince = input.appOutputting ? (outputtingSince ?? now) : nil
    guard let zero = input.tapZeroSince else {
      warnedSilentTap = false
      return []
    }
    guard !warnedSilentTap, let outputting = outputtingSince else { return [] }
    if now - max(zero, outputting) >= timings.silentTap {
      warnedSilentTap = true
      return [.notice(kind: "no_system_audio", detail: nil)]
    }
    return []
  }
}
