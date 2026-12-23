// 録音 1 回の流れ（始める・相手の指示・止める）。音の処理と見張りは RecorderTick.swift。
// 録音の作業はすべて 1 つの列（queue）で順に動かす（ソケット・0.1 秒ごとの処理・止める処理が重ならないため）。AppKit の描画だけはメインスレッド
import AppKit
import CoreAudio
import Foundation
import IOKit.pwr_mgt

final class Recorder {
  let options: Options
  let queue = DispatchQueue(label: "kickoff-recorder")
  let server: SocketServer
  let capture: Capture
  let writer: SegmentWriter
  let micTrack: SpeechTrack
  let appTrack: SpeechTrack?
  var state: RecordingState
  var watchers: Watchers
  let resampler = Resampler()

  // 音の処理と見張りの途中の値（RecorderTick.swift）
  var energy = EnergyMeter()
  /// タップの音が全くの 0 のまま続いている所の頭（録音の頭からの秒。Mac の音の許可がない見込みを見る）
  var tapZeroSince: Double?
  /// タップから 0 でない音が一度でも来たか（来ていれば Mac の音の許可はある）
  var tapHeardSound = false
  /// タップを入れたまとめの装置から、音が一度でも届いたか（届いていれば、あとで止まっても許可ではなく装置の都合と見る）
  var tapDelivered = false
  /// 音が来ないので続けて作り直した回数
  var deviceLostRebuilds = 0
  var appProcesses: [AudioProcess] = []
  var lastPoll = 0.0
  var lastHeartbeat = 0.0
  var lastDiskCheck = -100.0
  var warnedDisk = false
  /// Kickoff のメインとつながっていなくなった時刻（systemUptime。つながっていれば nil）。コアだけでは録り続けない
  var disconnectedSince: TimeInterval? = ProcessInfo.processInfo.systemUptime
  var noticeCounter = 0
  private var timer: DispatchSourceTimer?
  private var unobserve: [() -> Void] = []
  private var powerAssertion = IOPMAssertionID(0)

  init(options: Options, secret: String) throws {
    self.options = options
    let wantsTap: Bool
    if case .none = options.source { wantsTap = false } else { wantsTap = true }
    var global = false
    if case .all = options.source { global = true }
    server = SocketServer(path: options.socketPath, secret: secret, queue: queue)
    capture = Capture(wantsTap: wantsTap, global: global)
    let channels = wantsTap ? 2 : 1
    writer = SegmentWriter(folder: options.folder, channels: channels)
    micTrack = try SpeechTrack(sampleRate: recordingRate, label: "mic")
    appTrack = wantsTap ? try SpeechTrack(sampleRate: recordingRate, label: "app") : nil
    state = RecordingState(id: options.id, folder: options.folder, source: options.source, channels: channels)
    watchers = Watchers(timings: options.timings)
  }

  var elapsedSeconds: Double { Double(writer.totalFrames) / recordingRate }

  /// 録り始める（作業の列で呼ぶ）
  func start() throws {
    if case .app(let id) = options.source {
      appProcesses = appAudioProcesses(id, from: audioProcesses())
      state.appRunning = !appProcesses.isEmpty
    }
    try capture.start(processes: appProcesses.map(\.id).sorted())
    state.micName = capture.micDevice.map(deviceName)
    log("録り始めた: 音の装置 \(capture.deviceRate)Hz マイク \(state.micName ?? "なし") 録る音 \(options.source.json) / \(capture.summary)")
    server.onAuthenticated = { [unowned self] client, hello in
      log("つながった: \(client.role) バージョン \(hello["version"] ?? "?")")
      server.send(client, ["type": "welcome", "version": protocolVersion, "state": stateJson()])
    }
    server.onMessage = { [unowned self] client, message in handle(client, message) }
    server.onClientsChanged = { [unowned self] in clientsChanged() }
    try server.start()
    // 既定のマイクが替わったら付いていく
    unobserve.append(observeProperty(systemObject, kAudioHardwarePropertyDefaultInputDevice, queue: queue) { [unowned self] in micChanged() })
    // 録音中は Mac を眠らせない。ふたを閉じたときの眠りは防げないので、眠る前に保存して止める
    IOPMAssertionCreateWithName(kIOPMAssertionTypePreventUserIdleSystemSleep as CFString, IOPMAssertionLevel(kIOPMAssertionLevelOn), "Kickoff の会議の録音" as CFString, &powerAssertion)
    let timer = DispatchSource.makeTimerSource(queue: queue)
    timer.schedule(deadline: .now() + 0.1, repeating: 0.1)
    timer.setEventHandler { [unowned self] in tick() }
    timer.resume()
    self.timer = timer
    state.save(clients: server.roles)
  }

  func stateJson() -> [String: Any] {
    state.elapsedMs = Int(elapsedSeconds * 1000)
    return state.json(clients: server.roles)
  }

  func save() {
    state.elapsedMs = Int(elapsedSeconds * 1000)
    state.save(clients: server.roles)
  }

  // MARK: - 相手の指示

  private func handle(_ client: SocketClient, _ message: [String: Any]) {
    switch message["type"] as? String {
    case "ping": break
    case "status": server.send(client, ["type": "state", "state": stateJson()])
    case "stop": stop("user")
    case "continue": answer()
    default: server.send(client, ["type": "error", "code": "unknown_type"])
    }
  }

  /// 「続ける」（止め忘れ・会議の終わりの問いに答えた）
  private func answer() {
    guard let question = watchers.answer(at: elapsedSeconds) else { return }
    clearQuestion(question, answer: "continue")
  }

  /// 問いを取り下げる（answer は continue = 答えた / nil = 話し声が戻ったなどで見張りが取り下げた）
  func clearQuestion(_ question: Question, answer: String?) {
    state.question = nil
    server.broadcast(["type": "question_cleared", "id": question.id, "answer": answer as Any? ?? NSNull()])
    save()
  }

  private func clientsChanged() {
    let connected = server.roles.contains("main")
    if connected { disconnectedSince = nil } else if disconnectedSince == nil { disconnectedSince = ProcessInfo.processInfo.systemUptime }
    log("つながっている相手: \(server.roles)")
    save()
  }

  private func micChanged() {
    guard state.state == "recording", let next = defaultDevice(kAudioHardwarePropertyDefaultInputDevice), next != capture.micDevice else { return }
    rebuild(cause: "mic_switched")
    state.micName = capture.micDevice.map(deviceName)
    notice("mic_switched", state.micName)
  }

  /// まとめの装置を作り直す（作り直せなければ保存して止める）
  func rebuild(cause: String) {
    let began = Date()
    do {
      try capture.rebuild(cause: cause) { drain() }
      log("まとめの装置を作り直した（\(cause)）: \(Int(Date().timeIntervalSince(began) * 1000))ms \(capture.deviceRate)Hz / \(capture.summary)")
    } catch {
      log("まとめの装置を作り直せない: \(error)")
      abort("\(error)")
    }
  }

  /// Mac の音をあきらめてマイクだけで録る（作り直せなければ保存して止める）
  func dropTap() {
    do {
      try capture.dropTap { drain() }
      // タップがなくなったので、許可がない見込み（右が 0 のまま）はもう見ない。知らせはここで 1 回だけ出す
      tapZeroSince = nil
      log("マイクだけで録り直した: \(capture.deviceRate)Hz / \(capture.summary)")
      notice("no_system_audio", "no_callbacks")
    } catch {
      log("マイクだけで録り直せない: \(error)")
      abort("\(error)")
    }
  }

  func notice(_ kind: String, _ detail: String?) {
    noticeCounter += 1
    let record = NoticeRecord(id: "n\(noticeCounter)", kind: kind, atMs: Int(elapsedSeconds * 1000), detail: detail)
    state.notices.append(record)
    log("知らせ: \(kind) \(detail ?? "")")
    server.broadcast(["type": "notice", "notice": record.json])
    save()
  }

  /// Mac の音が届いたので、許可がない見込みの知らせ（detail なし）を取り下げる。あきらめてマイクだけにした知らせ（no_callbacks）は、相手の声が
  /// 戻らないので残す。状態を丸ごと送り、メインとコアに知らせの一覧を入れ替えてもらう（取り下げの type を足すと、取り決めの番号を上げることになるため）
  func withdrawSilentTapNotice() {
    // 止め始めたあとは、すぐに終わりの状態を送るので何もしない
    guard state.state == "recording", state.notices.contains(where: { $0.kind == "no_system_audio" && $0.detail == nil }) else { return }
    state.notices.removeAll { $0.kind == "no_system_audio" && $0.detail == nil }
    log("Mac の音が届いたので、知らせを取り下げた")
    save()
    server.broadcast(["type": "state", "state": stateJson()])
  }

  // MARK: - 止める

  /// 録れなくなったので、理由を状態に残して保存して止める
  func abort(_ error: String) {
    state.error = error
    stop("error")
  }

  /// 保存して止める。merge が false なら .m4a にまとめない（Mac の終了・眠り。時間がないので、次に Kickoff を開いたときに merge でまとめる）
  func stop(_ reason: String, merge: Bool = true) {
    guard state.state == "recording" else { return }
    log("止める: \(reason) / \(capture.summary)")
    state.state = "finishing"
    state.stopReason = reason
    timer?.cancel()
    unobserve.forEach { $0() }
    capture.stop()
    drain()
    micTrack.finish()
    appTrack?.finish()
    do {
      if let segment = try writer.finish() { addSegment(segment) }
    } catch {
      log("最後の区切りを書けない: \(error)")
    }
    if powerAssertion != 0 { IOPMAssertionRelease(powerAssertion) }
    powerAssertion = 0
    save()
    server.broadcast(["type": "finishing", "reason": reason])
    let files = state.segments.map { options.folder.appendingPathComponent($0.file) }
    guard merge, !files.isEmpty else { return finished() }
    // 状態は作業の列だけが触る（まとめている間も、つながりの増減で書き換わる）ので、ほかの列へは値を写して渡す
    let channels = state.channels
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      do {
        let frames = try mergeSegments(files, to: options.folder.appendingPathComponent(audioFileName), channels: channels)
        log("まとめた: \(Double(frames) / recordingRate) 秒")
        queue.async { self.state.audio = audioFileName; self.finished() }
      } catch {
        log("まとめられない: \(error)")
        queue.async { self.state.error = "merge_failed"; self.finished() }
      }
    }
  }

  private func finished() {
    state.state = "stopped"
    save()
    server.broadcast(["type": "stopped", "state": stateJson()])
    server.close()
    log("終わった")
    DispatchQueue.main.async { exit(0) }
  }
}
