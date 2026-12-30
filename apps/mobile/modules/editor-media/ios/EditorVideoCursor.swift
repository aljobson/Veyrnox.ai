import AVFoundation
import Foundation
import VideoToolbox

/// Reads one video from front to back. An export asks for the pictures in order, and opening the file again
/// for each of them is most of the work.
final class EditorVideoCursor {
  /// How far ahead a request may be before starting again at that place is cheaper than reading on.
  static let reach = 1.5
  private static let tolerance = 1.0 / 600

  let url: URL
  private let reader: AVAssetReader, output: AVAssetReaderTrackOutput, turn: Int
  private var current: (time: Double, buffer: CVPixelBuffer)?, next: (time: Double, buffer: CVPixelBuffer)?
  private var picture: CGImage?
  /// The last place that was asked for. A screen recording can hold one picture for many seconds.
  private var asked = -Double.infinity

  /// Nil when the plain reader would not give the same picture as the image generator: HDR colours,
  /// a skewed picture, or pixels that are not square.
  init?(url: URL, at seconds: Double) {
    let asset = AVURLAsset(url: url)
    guard let track = asset.tracks(withMediaType: .video).first,
          !track.hasMediaCharacteristic(.containsHDRVideo),
          let turn = Self.turn(track.preferredTransform), let reader = try? AVAssetReader(asset: asset) else { return nil }
    let output = AVAssetReaderTrackOutput(track: track,
      outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { return nil }
    reader.add(output)
    reader.timeRange = CMTimeRange(start: CMTime(seconds: max(0, seconds - 0.25), preferredTimescale: 600_000), end: .positiveInfinity)
    self.url = url; self.reader = reader; self.output = output; self.turn = turn
    guard reader.startReading() else { return nil }
    next = read()
    guard let first = next?.buffer, CVPixelBufferGetWidth(first) == Int(track.naturalSize.width.rounded()),
          CVPixelBufferGetHeight(first) == Int(track.naturalSize.height.rounded()) else { reader.cancelReading(); return nil }
  }

  deinit { if reader.status == .reading { reader.cancelReading() } }

  func canServe(_ seconds: Double) -> Bool {
    guard let from = current?.time ?? next?.time else { return false }
    return seconds + Self.tolerance >= from && seconds - max(from, asked) <= Self.reach
  }

  /// The picture that is on screen at this time, or nil when the file could not be read on.
  func image(at seconds: Double) -> EditorCompositor.StoredPicture? {
    while let waiting = next, waiting.time <= seconds + Self.tolerance {
      current = waiting; picture = nil; next = read()
    }
    guard reader.status != .failed, let current else { return nil }
    asked = seconds
    if picture == nil { VTCreateCGImageFromCVPixelBuffer(current.buffer, options: nil, imageOut: &picture) }
    return picture.map { EditorCompositor.StoredPicture($0, turn: turn) }
  }

  private func read() -> (time: Double, buffer: CVPixelBuffer)? {
    while let sample = output.copyNextSampleBuffer() {
      let time = CMTimeGetSeconds(CMSampleBufferGetOutputPresentationTimeStamp(sample))
      if time.isFinite, let buffer = CMSampleBufferGetImageBuffer(sample) { return (time, buffer) }
    }
    return nil
  }

  /// The quarter turn that a phone notes on a video, as the note on a photo.
  private static func turn(_ transform: CGAffineTransform) -> Int? {
    let close = { (value: CGFloat, target: CGFloat) in abs(value - target) < 0.001 }
    for (turn, a, b, c, d) in [(1, 1, 0, 0, 1), (6, 0, 1, -1, 0), (3, -1, 0, 0, -1), (8, 0, -1, 1, 0)] as [(Int, CGFloat, CGFloat, CGFloat, CGFloat)]
    where close(transform.a, a) && close(transform.b, b) && close(transform.c, c) && close(transform.d, d) { return turn }
    return nil
  }
}

/// The videos an export is reading at the moment. Used on the compositor's own queue only.
final class EditorVideoCursors {
  /// Each one holds a video decoder, and a phone has few.
  private static let limit = 4
  private var open: [EditorVideoCursor] = []
  private var missed: [URL: Double] = [:]

  /// A single picture, or a clip that plays backwards, is not worth a reader: the first request for a place
  /// is a miss, and only a second one just after it opens the file for reading on.
  func image(_ url: URL, at seconds: Double) -> EditorCompositor.StoredPicture? {
    if let index = open.lastIndex(where: { $0.url == url && $0.canServe(seconds) }) {
      let cursor = open.remove(at: index)
      guard let image = cursor.image(at: seconds) else { return nil }
      open.append(cursor); return image
    }
    let before = missed.updateValue(seconds, forKey: url)
    guard let before, seconds > before, seconds - before <= EditorVideoCursor.reach,
          let cursor = EditorVideoCursor(url: url, at: seconds), let image = cursor.image(at: seconds) else { return nil }
    if open.count >= Self.limit { open.removeFirst() }
    open.append(cursor); return image
  }

  func close() { open.removeAll(); missed.removeAll() }
}
