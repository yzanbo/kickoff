// 0.1 秒ごとの処理: 届いた音を区切りのファイルと話し声の見分けに渡し、切れ目が来たら区切りをコアへ知らせ、見張り・生存の知らせ・ディスクの空きを見る
import Foundation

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
    if capture.tapDeliversAudio { tapDelivered = true }
    if silentFor > (capture.stats.deliversAudio ? 2 : options.timings.firstAudio) {
      // タップを入れてから 1 度も音が来ないときは、タップ入りのまとめの装置が動いていない（自動で始めないので、ふつうは無音でも 0 が届く）。
      // マイクごと止まっているので、マイクだけに切り替えて録り続け、許可を確かめる知らせを出す
      if capture.wantsTap && !tapDelivered {
        log("Mac の音が届かないので、マイクだけで録り直す: \(capture.summary)")
        dropTap()
        return
      }
      deviceLostRebuilds += 1
      log("音が届かない: \(capture.summary)")
      guard deviceLostRebuilds <= 3 else { return abort("no_audio") }
      rebuild(cause: "device_lost")
    }
    // メインは黙っても切らない（⌘Q などの確かめのダイアログを前のウィンドウなしで出すと、閉じるまでメインのタイマーが止まる。
    // メインがいなくなったら録音を止めるので、切ると「やめる」を選んでも止まってしまう）。メインが終われば、ソケットが閉じて分かる
    server.expire(silence: options.timings.clientSilence, keep: "main")
    if let since = disconnectedSince, uptime - since >= options.timings.disconnect {
      // Kickoff が閉じた・落ちた・固まった（30 秒黙ってメインが切られた）ら、そこまでを保存して止める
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
      return abort("write_failed")
    }
    micTrack.feed(left)
    appTrack?.feed(right)
    // 許可がない見込みは、タップから一度も音が来ていないときだけ見る（会議のアプリは、誰も話さない間に全くの 0 を出し続けることがあるため）
    if capture.wantsTap, appTrack != nil, !tapHeardSound {
      if right.contains(where: { $0 != 0 }) {
        tapHeardSound = true
        tapZeroSince = nil
        withdrawSilentTapNotice()
      } else if tapZeroSince == nil {
        tapZeroSince = startSeconds
      }
    }
    energy.add(left, right)
  }

  private func cutSegments() {
    let rules = SegmentRules(minSeconds: options.timings.segmentMin, maxSeconds: options.timings.segmentMax, quietSearchSeconds: options.timings.quietSearch)
    while true {
      let start = Double(writer.startFrame) / recordingRate
      let analyzed = min(micTrack.analyzedSeconds, appTrack?.analyzedSeconds ?? .infinity)
      let cut = chooseCut(
        start: start, analyzed: analyzed, buffered: elapsedSeconds, rules: rules,
        isSpeech: { [micTrack, appTrack] in micTrack.isSpeech(block: $0) || appTrack?.isSpeech(block: $0) == true },
        energy: { [energy] in energy.level($0) })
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
    switch options.source {
    case .app(let id):
      appProcesses = appAudioProcesses(id, from: all)
      let ids = appProcesses.map(\.id).sorted()
      if capture.wantsTap, ids != capture.tapProcesses {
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
      let me = getpid()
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
      lastAppSound: energy.lastAppSound, appUsingMic: appUsingMic, appOutputting: appProcesses.contains(where: \.usingOutput), tapZeroSince: tapZeroSince)
  }

  private func perform(_ action: WatchAction) {
    switch action {
    case .ask(let question):
      state.question = question
      log("聞く: \(question.kind)")
      server.broadcast(["type": "question", "question": questionJson(question)])
      save()
    case .clear(let question):
      clearQuestion(question, answer: nil)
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
}
