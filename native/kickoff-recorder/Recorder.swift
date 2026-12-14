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
  let statusItem = RecorderStatusItem()
  var state: RecordingState
  var watchers: Watchers
  let resampler = Resampler()

  // 音の処理の途中の値（RecorderTick.swift）
  var energy: [Float] = []
  var energyLeft: Float = 0
  var energyRight: Float = 0
  var energyCount = 0
  var lastAppSound: Double?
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
  var lastStatus = 0.0
  /// 自分のメニューバーの項目を出しているか（出し入れをログに残すため）
  var statusShown = false
  /// Kickoff とつながっていなくなった時刻（systemUptime。つながっていれば nil）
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
    writer = SegmentWriter(folder: options.folder, channels: channels, nextIndex: 1, startFrame: 0)
    micTrack = try SpeechTrack(sampleRate: recordingRate, label: "mic")
    appTrack = wantsTap ? try SpeechTrack(sampleRate: recordingRate, label: "app") : nil
    state = RecordingState(id: options.id, folder: options.folder, source: options.source, channels: channels)
    watchers = Watchers(timings: options.timings)
  }

  var elapsedSeconds: Double { Double(writer.totalFrames) / recordingRate }

  /// 録り始める（作業の列で呼ぶ）
  func start() throws {
    if case .app(let id) = options.source {
      appProcesses = audioProcesses().filter { belongsToApp($0.bundleID, id) }
      state.appRunning = !appProcesses.isEmpty
    }
    try capture.start(processes: appProcesses.map(\.id).sorted())
    state.micName = capture.micDevice.map(deviceName)
    log("録り始めた: 音の装置 \(capture.deviceRate)Hz マイク \(state.micName ?? "なし") 録る音 \(options.source.json) / \(capture.stats.summary)")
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
    statusItem.onSelect = { [unowned self] id in queue.async { self.selected(id) } }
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

  /// 自分のメニューバーの項目で選んだ行
  private func selected(_ id: String) {
    if id == "stop" { stop("user") }
    if id == "continue" { answer() }
  }

  /// 「続ける」（止め忘れ・会議の終わりの問いに答えた）
  private func answer() {
    guard let question = watchers.answer(at: elapsedSeconds) else { return }
    state.question = nil
    server.broadcast(["type": "question_cleared", "id": question.id, "answer": "continue"])
    save()
    updateStatus(force: true)
  }

  private func clientsChanged() {
    let connected = server.authenticatedCount > 0
    if connected { disconnectedSince = nil } else if disconnectedSince == nil { disconnectedSince = ProcessInfo.processInfo.systemUptime }
    log("つながっている相手: \(server.roles)")
    save()
    updateStatus(force: true)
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
      log("まとめの装置を作り直した（\(cause)）: \(Int(Date().timeIntervalSince(began) * 1000))ms \(capture.deviceRate)Hz / \(capture.stats.summary)")
    } catch {
      log("まとめの装置を作り直せない: \(error)")
      state.error = "\(error)"
      stop("error")
    }
  }

  /// Mac の音をあきらめてマイクだけで録る（作り直せなければ保存して止める）
  func dropTap() {
    do {
      try capture.dropTap { drain() }
      log("マイクだけで録り直した: \(capture.deviceRate)Hz / \(capture.stats.summary)")
      notice("no_system_audio", "no_callbacks")
    } catch {
      log("マイクだけで録り直せない: \(error)")
      state.error = "\(error)"
      stop("error")
    }
  }

  func notice(_ kind: String, _ detail: String?) {
    noticeCounter += 1
    let record = NoticeRecord(id: "n\(noticeCounter)", kind: kind, atMs: Int(elapsedSeconds * 1000), detail: detail)
    state.notices.append(record)
    log("知らせ: \(kind) \(detail ?? "")")
    server.broadcast(["type": "notice", "notice": record.json])
    save()
    updateStatus(force: true)
  }

  // MARK: - 止める

  /// 保存して止める。merge が false なら .m4a にまとめない（Mac の終了・眠り。時間がないので、次に Kickoff を開いたときに merge でまとめる）
  func stop(_ reason: String, merge: Bool = true) {
    guard state.state == "recording" else { return }
    log("止める: \(reason) / \(capture.stats.summary)")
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
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      do {
        let frames = try mergeSegments(files, to: options.folder.appendingPathComponent("audio.m4a"), channels: state.channels)
        log("まとめた: \(Double(frames) / recordingRate) 秒")
        queue.async { self.state.audio = "audio.m4a"; self.finished() }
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
