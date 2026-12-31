import CoreImage
import ImageIO
import XCTest
@testable import EditorMedia

/// When a picture goes through Core Image, and what happens when Core Image gives nothing back.
final class PixelTests: EditorMediaTestCase {
  private var real: ((CIImage, CGRect) -> CGImage?)!
  private var calls = 0

  override func setUpWithError() throws {
    try super.setUpWithError()
    real = EditorCompositor.makeCoreImage; calls = 0
    EditorCompositor.makeCoreImage = { [weak self] image, extent in self?.calls += 1; return self?.real(image, extent) }
  }
  override func tearDown() { EditorCompositor.makeCoreImage = real; super.tearDown() }

  private func source(_ level: Int = 100) throws -> [String: String] {
    ["picture": try still("grey-\(level).png", makeImage(120, 120) { _, _ in (level, level, level, 255) })]
  }

  func testUnchangedPictureNeedsNoCoreImage() throws {
    let curves = ["master", "red", "green", "blue"].reduce(into: [String: Any]()) { $0[$1] = [["x": 0, "y": 0], ["x": 1, "y": 1]] }
    let colour: [String: Any] = ["exposure": 0, "temperature": 0, "tint": 0, "shadows": 0, "highlights": 0, "gamma": 1,
      "hsl": ["red": ["hue": 0, "saturation": 0, "luminance": 0]], "curves": curves]
    let picture = try render([visual("picture", ["colour": colour, "transition": ["blur": 0],
      "clip": ["effect": ["type": "mono", "intensity": 0], "smartPicture": ["denoise": 0, "keyEnabled": false, "light": 0]]])],
      sources: source())
    XCTAssertEqual(calls, 0)
    XCTAssertTrue(picture.pixel(0.5, 0.5) == (100, 100, 100, 255), "\(picture.pixel(0.5, 0.5))")
  }

  func testEachChangeReachesThePicture() throws {
    let sources = try source()
    let level = { (changes: [String: Any]) in try self.render([self.visual("picture", changes)], sources: sources).pixel(0.5, 0.5) }
    XCTAssertGreaterThan(try level(["filter": filter(["brightness": 1.5])]).red, 115)
    XCTAssertLessThan(try level(["filter": filter(["contrast": 1.5])]).red, 95)
    XCTAssertGreaterThan(calls, 1)
    XCTAssertGreaterThan(try level(["colour": ["exposure": 0.5]]).red, 115)
    XCTAssertGreaterThan(try level(["colour": ["temperature": 1]]).red, try level(["colour": ["temperature": 1]]).blue + 20)
    XCTAssertGreaterThan(try level(["colour": ["curves": ["master": [["x": 0, "y": 0.5], ["x": 1, "y": 1]]]]]).red, 130)
  }

  func testColourMatchesTheWebsite() throws {
    // Worked out with adjustColourPixels in editorColour.mjs, which the website uses.
    let colour: [String: Any] = ["exposure": 0.2, "temperature": 0.4, "tint": -0.1, "shadows": 0.15, "highlights": -0.1, "gamma": 1.1,
      "hsl": ["orange": ["hue": 8, "saturation": 0.25, "luminance": 0.05]], "curves": ["blue": [["x": 0, "y": 0.1], ["x": 1, "y": 0.9]]]]
    let wanted = [((200, 150, 120), (255, 193, 130)), ((40, 60, 110), (64, 85, 130)), ((120, 120, 120), (158, 149, 132)), ((30, 140, 60), (45, 171, 84))]
    for (from, to) in wanted {
      let sources = ["picture": try still("colour-\(from.0)-\(from.2).png", makeImage(120, 120) { _, _ in (from.0, from.1, from.2, 255) })]
      let got = try render([visual("picture", ["colour": colour])], sources: sources).pixel(0.5, 0.5)
      for (one, other) in [(got.red, to.0), (got.green, to.1), (got.blue, to.2)] { XCTAssertLessThanOrEqual(abs(one - other), 6, "\(from): \(got)") }
    }
  }

  func testColourKeepsUpWithAnExport() throws {
    let sources = try source(), colour: [String: Any] = ["temperature": 0.4, "shadows": 0.1]
    let picture = { _ = try self.render([self.visual("picture", ["colour": colour])], sources: sources, width: 1280, height: 720) }
    try picture()
    let started = Date()
    for _ in 0..<5 { try picture() }
    let took = Date().timeIntervalSince(started), one = pixelByPixel(1280, 720, colour: colour)
    // The grid is built once, so five whole pictures are quicker than the sums for every pixel of one.
    XCTAssertLessThan(took, one)
  }

  func testBlurGlowAndPixelateLookTheSameInEverySize() throws {
    let sources = ["picture": try still("halves.png", makeImage(720, 720) { x, _ in x < 0.5 ? (255, 0, 0, 255) : (0, 0, 255, 255) })]
    let changes: [[String: Any]] = [["filter": filter(["blur": 30])], ["clip": ["effect": ["type": "soft-glow", "intensity": 1]]],
      ["clip": ["effect": ["type": "pixelate", "intensity": 1]]]]
    for change in changes {
      let small = try render([visual("picture", change)], sources: sources, width: 360, height: 360)
      let large = try render([visual("picture", change)], sources: sources, width: 1080, height: 1080)
      for x in [0.44, 0.47, 0.53, 0.56] {
        let a = small.pixel(x, 0.5), b = large.pixel(x, 0.5), apart = max(abs(a.red - b.red), abs(a.green - b.green), abs(a.blue - b.blue))
        XCTAssertLessThanOrEqual(apart, 10, "\(change) at \(x): small \(a), large \(b)")
      }
    }
  }

  func testFailedFilterStopsWithItsReason() throws {
    EditorCompositor.makeCoreImage = { _, _ in nil }
    let sources = try source()
    let changes: [[String: Any]] = [["filter": filter(["blur": 4])], ["colour": ["temperature": 0.5]], ["clip": ["effect": ["type": "soft-glow", "intensity": 1]]],
      ["clip": ["background": ["type": "blur", "blur": 4]]], ["mask": ["shape": "circle", "x": 0.5, "y": 0.5, "width": 0.5, "height": 0.5, "rotation": 0, "feather": 0.2]]]
    for change in changes {
      XCTAssertEqual(try answer([visual("picture", change)], sources: sources)["reason"] as? String, "compositor-filter-failed", "\(change)")
    }
    XCTAssertEqual(try answer([visual()], sources: sources)["ok"] as? Bool, true)
  }

  func testPhotoStoredOnItsSideIsUpright() throws {
    // Orientation 6: the stored picture has to be turned clockwise, so its left side becomes the top.
    let stored = makeImage(120, 120) { x, _ in x < 0.5 ? (255, 0, 0, 255) : (0, 0, 255, 255) }
    let sources = ["picture": try still("photo.jpg", stored, properties: [kCGImagePropertyOrientation: 6])]
    let picture = try render([visual()], sources: sources)
    XCTAssertEqual([picture.name(0.5, 0.2), picture.name(0.5, 0.8)], ["red", "blue"])
  }
}
