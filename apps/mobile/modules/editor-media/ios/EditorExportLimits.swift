import Foundation

/// What one video export on the phone may be. The app reads these values from `capabilities`, so an app
/// update never asks an older build for more than that build can do.
enum EditorExportLimits {
  static let seconds = 600
  static let framesPerSecond = 60
  static let frames = seconds * framesPerSecond
  static let microseconds = Int64(seconds) * 1_000_000
  static let side = 1920
  static let pixels = 1920 * 1080
  static let soundBytes = seconds * 48_000 * 2 * MemoryLayout<Float>.size
  static let fileBytes = 1024 * 1024 * 1024
  /// A request that does not say how long it is comes from the time when thirty seconds was the most.
  static let secondsWhenUnsaid = 30

  static func allows(width: Int, height: Int) -> Bool {
    (1...side).contains(width) && (1...side).contains(height) && width * height <= pixels
  }
}
