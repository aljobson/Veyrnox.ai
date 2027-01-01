import Foundation

/// What one video export on the phone may be. The app reads these values from `capabilities`, so an app
/// update never asks an older build for more than that build can do.
enum EditorExportLimits {
  static let seconds = 600
  static let framesPerSecond = 60
  static let frames = seconds * framesPerSecond
  static let microseconds = Int64(seconds) * 1_000_000
  /// The longest side and the most pixels of one picture.
  static let (side, pixels) = largestPicture(memory: ProcessInfo.processInfo.physicalMemory)
  static let soundBytes = seconds * 48_000 * 2 * MemoryLayout<Float>.size
  static let fileBytes = 1024 * 1024 * 1024
  /// A request that does not say how long it is comes from the time when thirty seconds was the most.
  static let secondsWhenUnsaid = 30

  /// An export holds several pictures at once, and one in 4K takes 33 MB. A phone with 3 GB or less stays at 1080p.
  static func largestPicture(memory: UInt64) -> (side: Int, pixels: Int) {
    memory > 3 * 1024 * 1024 * 1024 ? (3840, 3840 * 2160) : (1920, 1920 * 1080)
  }

  static func allows(width: Int, height: Int) -> Bool {
    (1...side).contains(width) && (1...side).contains(height) && width * height <= pixels
  }
}
