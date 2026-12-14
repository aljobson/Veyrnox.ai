import AVFoundation
import ImageIO
import XCTest
@testable import EditorMedia

/// Large and very long pictures stay within a fixed working size, and each limit has its own code.
final class LimitTests: EditorMediaTestCase {
  /// Red and green on top, blue and yellow below, as it has to look in the video. It is stored with a turn note.
  private func photo(_ name: String, _ width: Int, _ height: Int, turn: Int) throws -> String {
    let side = turn > 4, across = side ? height : width, down = side ? width : height
    let context = try XCTUnwrap(CGContext(data: nil, width: across, height: down, bitsPerComponent: 8, bytesPerRow: 0,
      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
    let colours: [[CGFloat]] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0]]
    // Which quarter of the upright picture is stored at the top left, top right, bottom left and bottom right.
    let places = [1: [0, 1, 2, 3], 2: [1, 0, 3, 2], 3: [3, 2, 1, 0], 4: [2, 3, 0, 1],
      5: [0, 2, 1, 3], 6: [1, 3, 0, 2], 7: [3, 1, 2, 0], 8: [2, 0, 3, 1]]
    for (place, quarter) in try XCTUnwrap(places[turn]).enumerated() {
      let colour = colours[quarter]
      context.setFillColor(CGColor(srgbRed: colour[0], green: colour[1], blue: colour[2], alpha: 1))
      context.fill(CGRect(x: place % 2 == 0 ? 0 : across / 2, y: place < 2 ? down / 2 : 0, width: across / 2, height: down / 2))
    }
    return try still(name, XCTUnwrap(context.makeImage()), properties: [kCGImagePropertyOrientation: turn])
  }

  /// The most extra memory in use while `work` runs, in bytes.
  private func extraMemory(_ work: () throws -> Void) throws -> Int {
    let before = Self.memory(), done = DispatchSemaphore(value: 0), ended = DispatchSemaphore(value: 0)
    var most = before
    Thread.detachNewThread {
      repeat { most = max(most, Self.memory()) } while done.wait(timeout: .now() + .milliseconds(1)) == .timedOut
      ended.signal()
    }
    let result = Result { try work() }
    done.signal(); ended.wait()
    try result.get()
    return most - before
  }
  private static func memory() -> Int {
    var info = task_vm_info_data_t(), count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let status = withUnsafeMutablePointer(to: &info) { pointer in
      pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return status == KERN_SUCCESS ? Int(info.phys_footprint) : 0
  }

  func testEveryTurnOfAPhotoIsUpright() throws {
    for turn in 1...8 {
      let sources = ["picture": try photo("turn-\(turn).jpg", 160, 240, turn: turn)]
      XCTAssertEqual(try render([visual("picture", ["fit": "cover"])], sources: sources).corners, ["red", "green", "blue", "yellow"], "turn \(turn)")
      let corner = visual("picture", ["crop": ["x": 0.5, "y": 0, "width": 0.5, "height": 0.5], "fit": "cover"])
      XCTAssertEqual(try render([corner], sources: sources).corners, ["green", "green", "green", "green"], "cropped, turn \(turn)")
    }
  }

  func testLargePhotoUsesNoMoreThanItsOutputNeeds() throws {
    let sources = ["picture": try photo("large.jpg", 4000, 6000, turn: 6)]
    for crop in [["x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0], ["x": 0.4, "y": 0.4, "width": 0.2, "height": 0.2]] {
      var picture: Picture?
      let memory = try extraMemory {
        picture = try render([visual("picture", ["crop": crop, "fit": "cover"])], sources: sources, width: 720, height: 1280)
      }
      XCTAssertEqual(picture?.corners, ["red", "green", "blue", "yellow"])
      XCTAssertLessThan(memory, 64 * 1024 * 1024)
    }
  }

  func testCroppedLargePhotoStaysSharp() throws {
    // The colours meet in the middle of the cropped part, so a soft copy would show a wide edge.
    let sources = ["picture": try photo("large.jpg", 3000, 4000, turn: 6)]
    let picture = try render([visual("picture", ["crop": ["x": 0.4, "y": 0.4, "width": 0.2, "height": 0.2], "fit": "cover"])],
      sources: sources, width: 600, height: 800)
    XCTAssertEqual([picture.name(0.49, 0.25), picture.name(0.51, 0.25), picture.name(0.49, 0.75), picture.name(0.51, 0.75)],
      ["red", "green", "blue", "yellow"])
  }

  func testVeryLongPictureThatFillsTheFrameStaysWithinTheLimit() throws {
    let sources = ["picture": try photo("long.png", 4, 4000, turn: 1)]
    var picture: Picture?
    let memory = try extraMemory {
      picture = try render([visual("picture", ["fit": "cover"])], sources: sources, width: 320, height: 180)
    }
    XCTAssertEqual(picture?.name(0.2, 0.2), "red"); XCTAssertEqual(picture?.name(0.8, 0.8), "yellow")
    XCTAssertLessThan(memory, 64 * 1024 * 1024)
  }

  func testPreparedPictureIsNeverAboveTheLimit() {
    for (width, height) in [(320.0, 320_000.0), (320_000.0, 180.0), (12_000.0, 12_000.0), (1e6, 1e6)] {
      let size = EditorCompositor.bounded(width, height)
      XCTAssertLessThanOrEqual(size.width * size.height, EditorCompositor.maximumPixels)
      XCTAssertLessThanOrEqual(max(size.width, size.height), 16_384); XCTAssertGreaterThanOrEqual(min(size.width, size.height), 1)
    }
    let normal = EditorCompositor.bounded(1080, 1920)
    XCTAssertEqual([normal.width, normal.height], [1080, 1920])
  }

  func testSoftMaskOfAZoomedPictureStaysWithinTheLimit() throws {
    let real = EditorCompositor.makeCoreImage; defer { EditorCompositor.makeCoreImage = real }
    var sizes: [CGSize] = []
    EditorCompositor.makeCoreImage = { image, extent in sizes.append(image.extent.size); return real(image, extent) }
    let mask: [String: Any] = ["shape": "circle", "x": 0.5, "y": 0.5, "width": 0.5, "height": 0.5, "rotation": 0, "feather": 0.2, "inverted": false]
    // A tall picture that fills the largest square frame: without its limit the mask would be about twice as large.
    let result = try answer([visual("picture", ["mask": mask, "fit": "cover", "transform": transform(["scale": 8])])],
      sources: ["picture": photo("zoomed.png", 800, 2400, turn: 1)], width: 960, height: 960)
    XCTAssertEqual(result["ok"] as? Bool, true, "\(result)")
    XCTAssertFalse(sizes.isEmpty)
    for size in sizes { XCTAssertLessThanOrEqual(size.width * size.height, 4.3 * 1024 * 1024, "with the room for the soft edge") }
  }

  func testAFullPhoneAndOurOwnLimitHaveTheirOwnCodes() throws {
    let code = { (used: Int, available: Int64) -> String? in
      do { try EditorMediaPaths.checkRoom(used: Int64(used), available: available, needed: 1000); return nil }
      catch { return (error as? EditorMediaFailure)?.dictionary["code"] as? String }
    }
    XCTAssertNil(code(0, 1000))
    XCTAssertEqual(code(0, 999), "disk-full"); XCTAssertEqual(code(EditorMediaPaths.quota + 1, 1000), "work-limit")
    XCTAssertEqual(code(EditorMediaPaths.quota + 1, 0), "disk-full")
  }

  func testOnlyAFullPhoneGivesTheStorageCode() {
    let code = { (error: Error?) in EditorMediaFailure.writing(error, "video-append-failed").dictionary }
    let full = NSError(domain: NSPOSIXErrorDomain, code: Int(ENOSPC))
    for error in [full, NSError(domain: NSCocoaErrorDomain, code: NSFileWriteOutOfSpaceError),
      NSError(domain: AVFoundationErrorDomain, code: AVError.Code.diskFull.rawValue),
      NSError(domain: AVFoundationErrorDomain, code: -11800, userInfo: [NSUnderlyingErrorKey: full])] {
      XCTAssertEqual(code(error)["code"] as? String, "disk-full", "\(error)")
    }
    XCTAssertEqual(code(NSError(domain: AVFoundationErrorDomain, code: -11800))["code"] as? String, "write-failed")
    XCTAssertEqual(code(nil)["code"] as? String, "write-failed")
    XCTAssertEqual(code(EditorMediaFailure.result(.cancelled))["code"] as? String, "cancelled")
  }
}
