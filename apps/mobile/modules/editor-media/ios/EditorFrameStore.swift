import Foundation

/// Finished pictures on their way to the video file. They stay in memory: a three-minute export at 1080p
/// would otherwise write and read more than forty gigabytes.
final class EditorFrameStore {
  static let shared = EditorFrameStore()
  /// Two full batches. The oldest picture goes first, so pictures that nobody collected never block an export.
  static let limit = 2 * EditorMediaPaths.batchLimit

  private struct Entry { let name: String, account: String, project: String, data: Data }
  private let lock = NSLock()
  private var entries: [Entry] = []

  func put(_ data: Data, name: String, identity: EditorMediaIdentity) {
    lock.lock(); defer { lock.unlock() }
    entries.append(Entry(name: name, account: identity.account, project: identity.project, data: data))
    var used = entries.reduce(0) { $0 + $1.data.count }
    while used > Self.limit, entries.count > 1 { used -= entries.removeFirst().data.count }
  }

  func data(_ uri: String, identity: EditorMediaIdentity) -> Data? {
    lock.lock(); defer { lock.unlock() }
    return entries.first { matches($0, uri, identity) }?.data
  }

  func remove(_ uri: String, identity: EditorMediaIdentity) {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll { matches($0, uri, identity) }
  }

  func removeProject(account: String, project: String) {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll { $0.account == account && $0.project == project }
  }

  func removeForeignAccounts(_ active: String?) {
    lock.lock(); defer { lock.unlock() }
    entries.removeAll { active == nil || $0.account != active }
  }

  private func matches(_ entry: Entry, _ uri: String, _ identity: EditorMediaIdentity) -> Bool {
    entry.name == URL(string: uri)?.lastPathComponent
      && entry.account == identity.account && entry.project == identity.project
  }
}
