import AVFoundation
import CallKit
import ExpoModulesCore
import Foundation

private let onAnswerEvent = "onAnswer"
private let onDeclineEvent = "onDecline"

private final class CallKitBridge: NSObject, CXProviderDelegate {
  private let provider: CXProvider
  private let callController = CXCallController()
  private var activeCallUUID: UUID?
  private var locallyAnsweredUUIDs = Set<UUID>()
  private var locallyEndedUUIDs = Set<UUID>()

  var onAnswer: ((String) -> Void)?
  var onDecline: ((String) -> Void)?

  override init() {
    let config = CXProviderConfiguration()
    config.supportsVideo = true
    config.maximumCallsPerCallGroup = 1
    config.maximumCallGroups = 1
    config.supportedHandleTypes = [.generic]
    config.includesCallsInRecents = false
    // nil uses the user's exact iPhone system default ringtone and respects Silent/Focus/Volume.
    config.ringtoneSound = nil

    self.provider = CXProvider(configuration: config)
    super.init()
    self.provider.setDelegate(self, queue: DispatchQueue.main)
  }

  func reportIncomingCall(
    uuidString: String,
    callerName: String,
    isVideo: Bool,
    completion: @escaping (Bool) -> Void
  ) {
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        completion(false)
        return
      }
      let uuid = UUID(uuidString: uuidString) ?? UUID()
      let displayName = callerName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        ? "Eventis"
        : callerName.trimmingCharacters(in: .whitespacesAndNewlines)

      let update = CXCallUpdate()
      update.remoteHandle = CXHandle(type: .generic, value: displayName)
      update.localizedCallerName = displayName
      update.hasVideo = isVideo
      update.supportsHolding = false
      update.supportsGrouping = false
      update.supportsUngrouping = false
      update.supportsDTMF = false

      self.activeCallUUID = uuid
      self.provider.reportNewIncomingCall(with: uuid, update: update) { error in
        if let nsError = error as NSError? {
          // If Do Not Disturb / Focus filtered the call, respect iOS silence (do not fall back to loud audio).
          let isFilteredBySystem =
            nsError.domain == CXErrorDomainIncomingCall &&
            (nsError.code == CXErrorCodeIncomingCallError.filteredByDoNotDisturb.rawValue ||
              nsError.code == CXErrorCodeIncomingCallError.filteredByBlockList.rawValue)
          if !isFilteredBySystem {
            self.activeCallUUID = nil
          }
          completion(isFilteredBySystem)
          return
        }
        completion(true)
      }
    }
  }

  func reportCallConnected(uuidString: String?) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard let uuid = uuidString.flatMap(UUID.init) ?? self.activeCallUUID else { return }
      self.locallyAnsweredUUIDs.insert(uuid)
      let answerAction = CXAnswerCallAction(call: uuid)
      self.callController.request(CXTransaction(action: answerAction)) { [weak self] error in
        if error != nil {
          DispatchQueue.main.async {
            self?.locallyAnsweredUUIDs.remove(uuid)
          }
        }
      }
    }
  }

  func endCall(uuidString: String?) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      guard let uuid = uuidString.flatMap(UUID.init) ?? self.activeCallUUID else { return }
      self.locallyEndedUUIDs.insert(uuid)
      if self.activeCallUUID == uuid {
        self.activeCallUUID = nil
      }
      let endAction = CXEndCallAction(call: uuid)
      self.callController.request(CXTransaction(action: endAction)) { [weak self] error in
        DispatchQueue.main.async {
          if error != nil {
            self?.locallyEndedUUIDs.remove(uuid)
            self?.provider.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
          }
        }
      }
    }
  }

  func invalidate() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      if let uuid = self.activeCallUUID {
        self.activeCallUUID = nil
        self.provider.reportCall(with: uuid, endedAt: Date(), reason: .remoteEnded)
      }
      self.provider.invalidate()
    }
  }

  // MARK: - CXProviderDelegate

  func providerDidReset(_ provider: CXProvider) {
    let previous = activeCallUUID
    activeCallUUID = nil
    locallyAnsweredUUIDs.removeAll()
    locallyEndedUUIDs.removeAll()
    if let previous {
      onDecline?(previous.uuidString)
    }
  }

  func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
    let uuid = action.callUUID
    let isLocal = locallyAnsweredUUIDs.remove(uuid) != nil
    action.fulfill()
    if !isLocal {
      onAnswer?(uuid.uuidString)
    }
  }

  func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
    let uuid = action.callUUID
    let isLocal = locallyEndedUUIDs.remove(uuid) != nil
    if activeCallUUID == uuid {
      activeCallUUID = nil
    }
    action.fulfill()
    if !isLocal {
      onDecline?(uuid.uuidString)
    }
  }

  func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
    action.fulfill()
  }

  func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
    // WebRTC / LiveKit manages audio session routing once activated.
  }

  func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
    // No-op.
  }
}

public class NativeCallRingModule: Module {
  private var bridge: CallKitBridge?

  private func ensureBridge() -> CallKitBridge {
    if let existing = bridge {
      return existing
    }
    let created = CallKitBridge()
    created.onAnswer = { [weak self] uuid in
      self?.sendEvent(onAnswerEvent, ["uuid": uuid])
    }
    created.onDecline = { [weak self] uuid in
      self?.sendEvent(onDeclineEvent, ["uuid": uuid])
    }
    bridge = created
    return created
  }

  public func definition() -> ModuleDefinition {
    Name("NativeCallRing")

    Events(onAnswerEvent, onDeclineEvent)

    AsyncFunction("reportIncomingCall") { (uuidString: String, callerName: String, isVideo: Bool, promise: Promise) in
      #if targetEnvironment(simulator)
      // CallKit cannot ring on iOS Simulator; let JS fallback run there.
      promise.resolve(false)
      #else
      let activeBridge = self.ensureBridge()
      activeBridge.reportIncomingCall(uuidString: uuidString, callerName: callerName, isVideo: isVideo) { handled in
        promise.resolve(handled)
      }
      #endif
    }

    AsyncFunction("reportCallConnected") { (uuidString: String?) in
      self.bridge?.reportCallConnected(uuidString: uuidString)
    }

    AsyncFunction("endCall") { (uuidString: String?) in
      self.bridge?.endCall(uuidString: uuidString)
    }

    // Android-only methods exposed as safe no-ops on iOS.
    AsyncFunction("startSystemRingtone") { () -> Bool in
      return false
    }

    AsyncFunction("stopSystemRingtone") { () in
      // No-op on iOS (CallKit manages ringtone).
    }

    OnDestroy {
      self.bridge?.invalidate()
      self.bridge = nil
    }
  }
}
