import Foundation

/// Match the web editor's schema-v3 output stage: preserve channel balance by normalizing one
/// shared peak only when the mixed signal exceeds full scale.
enum EditorAudioOutputContract {
  static func peak(_ samples: [Float], atLeast floor: Float) -> Float {
    samples.reduce(floor) { max($0, abs($1)) }
  }

  /// Turns the whole file down by the same amount, a piece at a time.
  static func normalize(_ url: URL, peak: Float, pieceBytes: Int, check: () throws -> Void) throws {
    guard peak > 1 else { return }
    let file = try FileHandle(forUpdating: url)
    defer { try? file.close() }
    var offset: UInt64 = 0
    // Each piece is let go before the next one: together they are the whole mix.
    while try autoreleasepool(invoking: { () throws -> Bool in
      guard let data = try file.read(upToCount: pieceBytes), !data.isEmpty else { return false }
      try check()
      let samples = data.withUnsafeBytes { $0.bindMemory(to: Float.self).map { $0 / peak } }
      try file.seek(toOffset: offset)
      try samples.withUnsafeBytes { try file.write(contentsOf: Data($0)) }
      offset += UInt64(data.count)
      return true
    }) {}
  }
}
