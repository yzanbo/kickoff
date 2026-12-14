// 0.1 秒ごとの処理: 届いた音を区切りのファイルと話し声の見分けに渡し、切れ目が来たら区切りをコアへ知らせ、見張り・生存の知らせ・ディスクの空きを見る
import AVFoundation
import Foundation

/// アプリの音が鳴っていると見なす大きさ（0.1 秒の RMS。およそ -50dBFS）
private let appSoundLevel: Float = 0.003

extension Recorder {
  func tick() {
    guard state.state == "recording" else { return }
    drain()
    cutSegments()
    let now = elapsedSeconds
    let uptime = ProcessInfo.processInfo.systemUptime
    // プロセスの一覧は Mac の時計で 1 秒ごとに見る（音が届かない間も、アプリの起動を見逃さないため）
    if uptime - lastPoll >= 1 {
      lastPoll = uptime
      pollProcesses()
    }
    for action in watchers.update(watchInput(now)) { perform(action) }
    guard state.state == "recording" else { return }
    // 装置が消えた（出力の装置を抜いたなど）と見えたら作り直す。作り直しても音が来なければ、保存して止める。
    // 初めの音は少し長く待つ（短く見切って作り直すと待ちが始めからになり、いつまでも録れない）。数え直すのは本当に音が書けたときだけ
    let silentFor = capture.stats.silentSeconds
    if capture.stats.deliversAudio && silentFor < 0.5 { deviceLostRebuilds = 0 }
    if capture.wantsTap && capture.stats.deliversAudio { tapDelivered = true }
    if silentFor > (capture.stats.deliversAudio ? 2 : options.timings.firstAudio) {
      // タップを入れてから 1 度も音が来ないときは、タップ入りのまとめの装置が動いていない（自動で始めないので、ふつうは無音でも 0 が届く）。
      // マイクごと止まっているので、マイクだけに切り替えて録り続け、許可を確かめる知らせを出す
      if capture.wantsTap && !tapDelivered {
        log("Mac の音が届かないので、マイクだけで録り直す: \(capture.stats.summary)")
        dropTap()
        return
      }
      deviceLostRebuilds += 1
      log("音が届かない: \(capture.stats.summary)")
      guard deviceLostRebuilds <= 3 else {
        state.error = "no_audio"
        stop("error")
        return
      }
      rebuild(cause: "device_lost")
    }
    server.expire(silence: options.timings.clientSilence)
    if let since = disconnectedSince, uptime - since >= options.timings.disconnect {
      // Kickoff が戻らない（落ちたまま開かれない）ときに録り続けないため
      stop("disconnected")
      return
    }
    if uptime - lastHeartbeat >= options.timings.heartbeat {
      lastHeartbeat = uptime
      server.broadcast(["type": "alive", "elapsed_ms": Int(now * 1000), "app_running": state.appRunning as Any? ?? NSNull(), "segments": state.segments.count])
      save()
    }
    if uptime - lastDiskCheck >= 10 {
      lastDiskCheck = uptime
      checkDisk()
    }
    updateStatus(force: false)
  }

  /// 輪にたまった音を取り出し、録音の速さに直して処理する
  func drain() {
    let (left, right) = capture.ring.drain()
    for gap in capture.takeGaps() {
      let lengthMs = Int(Double(gap.frames) / capture.deviceRate * 1000)
      state.gaps.append(["at_ms": Int(elapsedSeconds * 1000), "length_ms": lengthMs, "cause": gap.cause])
      log("途切れを 0 で埋めた: \(lengthMs)ms（\(gap.cause)）")
    }
    guard !left.isEmpty else { return }
    let (l, r) = resampler.convert(left, right, from: capture.deviceRate)
    process(l, r)
  }

  private func process(_ left: [Float], _ right: [Float]) {
    let startSeconds = elapsedSeconds
    do {
      try writer.append(left: left, right: right)
    } catch {
      log("区切りを書けない: \(error)")
      state.error = "write_failed"
      stop("error")
      return
    }
    micTrack.feed(left)
    appTrack?.feed(right)
    // 許可がない見込みは、タップから一度も音が来ていないときだけ見る（会議のアプリは、誰も話さない間に全くの 0 を出し続けることがあるため）
    if appTrack != nil, !tapHeardSound {
      if right.contains(where: { $0 != 0 }) {
        tapHeardSound = true
        tapZeroSince = nil
      } else if tapZeroSince == nil {
        tapZeroSince = startSeconds
      }
    }
    let blockFrames = Int(recordingRate * energyBlockSeconds)
    for i in 0..<left.count {
      energyLeft += left[i] * left[i]
      energyRight += right[i] * right[i]
      energyCount += 1
      if energyCount == blockFrames {
        let l = (energyLeft / Float(blockFrames)).squareRoot()
        let r = (energyRight / Float(blockFrames)).squareRoot()
        energy.append(max(l, r))
        if r >= appSoundLevel { lastAppSound = Double(energy.count) * energyBlockSeconds }
        energyLeft = 0
        energyRight = 0
        energyCount = 0
      }
    }
  }

  private func cutSegments() {
    let rules = SegmentRules(minSeconds: options.timings.segmentMin, maxSeconds: options.timings.segmentMax, quietSearchSeconds: options.timings.quietSearch)
    while true {
      let start = Double(writer.startFrame) / recordingRate
      let analyzed = min(micTrack.analyzedSeconds, appTrack?.analyzedSeconds ?? .infinity)
      let cut = chooseCut(
        start: start, analyzed: analyzed, buffered: elapsedSeconds, rules: rules,
        isSpeech: { [micTrack, appTrack] in micTrack.isSpeech(block: $0) || appTrack?.isSpeech(block: $0) == true },
        energy: { [energy] in $0 >= 0 && $0 < energy.count ? energy[$0] : .greatestFiniteMagnitude })
      guard let cut else { return }
      do {
        guard let segment = try writer.cut(at: Int(cut * recordingRate)) else { return }
        addSegment(segment)
      } catch {
        log("区切りを切れない: \(error)")
        return
      }
    }
  }

  /// 区切りを状態に足し、相手に知らせる（コアはこれを文字にする。区切りの頭と尾の話し声のない所を切ってから whisper に渡せるよう、話し声の範囲を付ける）
  func addSegment(_ segment: WrittenSegment) {
    let start = Double(segment.startFrame) / recordingRate
    let end = Double(segment.endFrame) / recordingRate
    let record = SegmentRecord(
      index: segment.index, file: segment.file, startMs: Int((start * 1000).rounded()), endMs: Int((end * 1000).rounded()),
      micSpeech: micTrack.ranges(from: start, to: end), appSpeech: appTrack?.ranges(from: start, to: end))
    state.segments.append(record)
    save()
    server.broadcast(["type": "segment", "segment": record.json])
  }

  /// 選んだアプリのプロセスの増減を追い、タップの対象を差し替える
  private func pollProcesses() {
    let all = audioProcesses()
    let me = getpid()
    switch options.source {
    case .app(let id):
      appProcesses = all.filter { belongsToApp($0.bundleID, id) }
      let ids = appProcesses.map(\.id).sorted()
      if ids != capture.tapProcesses {
        let began = Date()
        let before = capture.tapProcesses.count
        do {
          let inPlace = try capture.retarget(ids) { drain() }
          log("タップの対象を差し替えた: \(before) → \(ids.count) プロセス \(inPlace ? "装置はそのまま" : "装置を作り直した") \(Int(Date().timeIntervalSince(began) * 1000))ms")
        } catch {
          log("タップの対象を差し替えられない: \(error)")
        }
      }
      let running = !appProcesses.isEmpty
      if state.appRunning != running {
        state.appRunning = running
        server.broadcast(["type": "app", "running": running])
        save()
      }
    case .all:
      appProcesses = all.filter { $0.pid != me }
    case .none:
      appProcesses = []
    }
  }

  private func watchInput(_ now: Double) -> WatchInput {
    let micLast = micTrack.lastSpeechEnd
    let appLast = appTrack?.lastSpeechEnd
    var appUsingMic: Bool?
    if case .app = options.source { appUsingMic = appProcesses.contains(where: \.usingInput) }
    return WatchInput(
      now: now, lastSpeech: [micLast, appLast].compactMap { $0 }.max(), lastMicSpeech: micLast, firstAppSpeech: appTrack?.firstSpeechStart,
      lastAppSound: lastAppSound, appUsingMic: appUsingMic, appOutputting: appProcesses.contains(where: \.usingOutput), tapZeroSince: tapZeroSince)
  }

  private func perform(_ action: WatchAction) {
    switch action {
    case .ask(let question):
      state.question = question
      log("聞く: \(question.kind)")
      server.broadcast(["type": "question", "question": questionJson(question)])
      save()
      updateStatus(force: true)
    case .clear(let question):
      state.question = nil
      server.broadcast(["type": "question_cleared", "id": question.id, "answer": NSNull()])
      save()
      updateStatus(force: true)
    case .notice(let kind, let detail):
      notice(kind, detail)
    case .stop(let reason):
      stop(reason)
    }
  }

  /// ディスクの空き（区切りの置き場とノートの置き場の小さいほう）。残りが 30 分ぶんを切ったら知らせ、尽きる前に保存して止める
  private func checkDisk() {
    let keys: Set<URLResourceKey> = [.volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey]
    let free = ([options.folder.path] + options.watch).compactMap { path -> Int64? in
      guard let values = try? URL(fileURLWithPath: path).resourceValues(forKeys: keys) else { return nil }
      // 起動ディスクの外（外付け・ディスクイメージ）では「大事な用途の空き」が 0 で返るので、大きいほうを空きとする
      let important = values.volumeAvailableCapacityForImportantUsage
      let plain = values.volumeAvailableCapacity.map(Int64.init)
      if important == nil && plain == nil { return nil }
      return max(important ?? 0, plain ?? 0)
    }.min()
    guard let free else { return }
    let channels = Double(state.channels)
    // 区切りの 16bit の PCM と、まとめる .m4a（1 チャンネル 64kbps）の 1 秒あたり
    let perSecond = recordingRate * 2 * channels + 8_000 * channels
    let mergeBytes = elapsedSeconds * 8_000 * channels
    if Double(free) < perSecond * 120 + mergeBytes + 20_000_000 {
      stop("disk")
      return
    }
    let low = Double(free) < perSecond * 1_800
    if low && !warnedDisk { notice("disk_low", String(Int(Double(free) / perSecond / 60))) }
    warnedDisk = low
  }

  /// 自分のメニューバーの項目（Kickoff とつながっていない間だけ。force でなければ 1 秒ごと）
  func updateStatus(force: Bool) {
    let uptime = ProcessInfo.processInfo.systemUptime
    guard force || uptime - lastStatus >= 1 else { return }
    lastStatus = uptime
    let remaining = disconnectedSince.map { Int(options.timings.disconnect - (uptime - $0)) } ?? Int(options.timings.disconnect)
    // 切れてすぐは出さない（起動の直後や Kickoff の作り直しで、つなぎ直すまでの数秒ごとに出たり消えたりしないため）
    let shown = disconnectedSince.map { uptime - $0 >= 5 } ?? false
    let model = StatusModel(
      visible: shown && state.state == "recording", elapsedSeconds: Int(elapsedSeconds), remainingSeconds: remaining,
      question: state.question?.kind, notices: state.notices.reversed().map { noticeText($0.kind, $0.detail) }, dev: options.dev)
    if model.visible != statusShown {
      statusShown = model.visible
      log(model.visible ? "メニューバーに自分の項目を出した（Kickoff とつながっていない）" : "メニューバーの自分の項目を消した")
    }
    DispatchQueue.main.async { [statusItem] in statusItem.render(model) }
  }
}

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
