import UIKit
import XCTest
@testable import EditorMedia

/// Every picture must leave the phone the right way up: the top of the source is the top of the video.
final class DirectionTests: EditorMediaTestCase {
  private func fourColourPicture() throws -> [String: String] {
    ["picture": try still("four.png", makeImage(80, 80, fourColours))]
  }

  func testStillKeepsItsTopAndItsLeft() throws {
    XCTAssertEqual(try render([visual()], sources: fourColourPicture()).corners, ["red", "green", "blue", "yellow"])
  }

  func testTurnedStillTurnsClockwise() throws {
    let sources = try fourColourPicture()
    let quarter = try render([visual("picture", ["transform": transform(["rotation": 90])])], sources: sources)
    XCTAssertEqual(quarter.corners, ["blue", "red", "yellow", "green"])
    let half = try render([visual("picture", ["transform": transform(["rotation": 180])])], sources: sources)
    XCTAssertEqual(half.corners, ["yellow", "blue", "green", "red"])
  }

  func testMirroredStillChangesOnlyTheChosenSide() throws {
    let sources = try fourColourPicture()
    let sideways = try render([visual("picture", ["transform": transform(["flipX": true])])], sources: sources)
    XCTAssertEqual(sideways.corners, ["green", "red", "yellow", "blue"])
    let over = try render([visual("picture", ["transform": transform(["flipY": true])])], sources: sources)
    XCTAssertEqual(over.corners, ["blue", "yellow", "red", "green"])
  }

  func testCropKeepsTheChosenPart() throws {
    let picture = try render([visual("picture", ["crop": ["x": 0, "y": 0, "width": 1, "height": 0.5], "fit": "cover"])],
      sources: ["picture": still("stripes.png", makeImage(80, 80, redOverBlue))])
    XCTAssertEqual(picture.corners, ["red", "red", "red", "red"])
  }

  func testBackgroundPictureIsUpright() throws {
    let small = transform(["scale": 0.2])
    let sources = ["picture": try still("white.png", makeImage(80, 80) { _, _ in (255, 255, 255, 255) }),
      "back": try still("four.png", makeImage(80, 80, fourColours))]
    let image = try render([visual("picture", ["transform": small,
      "clip": ["background": ["type": "image", "mediaId": "back"]]])], sources: sources)
    XCTAssertEqual(image.corners, ["red", "green", "blue", "yellow"])
    XCTAssertEqual(image.name(0.5, 0.5), "white")
  }

  func testBlurredBackgroundIsUpright() throws {
    let image = try render([visual("picture", ["transform": transform(["scale": 0.2]),
      "clip": ["background": ["type": "blur", "blur": 4]]])],
      sources: ["picture": still("stripes.png", makeImage(80, 80, redOverBlue))])
    XCTAssertEqual([image.name(0.1, 0.1), image.name(0.1, 0.9)], ["red", "blue"])
  }

  func testShapeKeepsItsPointOnTop() throws {
    let triangle = visual("shape", ["media": ["kind": "graphic", "graphic": ["shape": "triangle", "color": "#ffffff"]]])
    let picture = try render([triangle], sources: [:])
    XCTAssertEqual([picture.name(0.1, 0.12), picture.name(0.5, 0.2), picture.name(0.2, 0.88), picture.name(0.8, 0.88)],
      ["black", "white", "white", "white"])
  }

  func testPersonMaskIsUpright() throws {
    let mask = makeImage(80, 80) { x, y in y < 0.5 && x < 0.5 ? (255, 255, 255, 255) : (0, 0, 0, 0) }
    let sources = ["picture": try still("white.png", makeImage(80, 80) { _, _ in (255, 255, 255, 255) }),
      "mask": try still("mask.png", mask)]
    let masked = visual("picture", ["semanticMaskSourceFrame": 0,
      "clip": ["semanticMask": ["category": "person", "mediaId": "mask", "sourceFrame": 0]]])
    XCTAssertEqual(try render([masked], sources: sources).corners, ["white", "black", "black", "black"])
  }

  func testSoftAndHardMaskCoverTheSamePlace() throws {
    let sources = ["picture": try still("white.png", makeImage(80, 80) { _, _ in (255, 255, 255, 255) })]
    for rotation in [0, 30] {
      for feather in [0, 0.02] {
        let mask: [String: Any] = ["shape": "rectangle", "x": 0.3, "y": 0.2, "width": 0.4, "height": 0.2,
          "rotation": rotation, "feather": feather, "inverted": false]
        let picture = try render([visual("picture", ["mask": mask])], sources: sources)
        XCTAssertEqual([picture.name(0.3, 0.2), picture.name(0.3, 0.8), picture.name(0.7, 0.2)], ["white", "black", "black"])
        if rotation == 0 && feather > 0 {
          // Both points are just inside the soft edge: 2.5 and 1.5 pixels from it, with a blur of 2.4 pixels.
          XCTAssertEqual(Double(picture.pixel(0.43, 0.275).red), 217, accuracy: 20)
          XCTAssertEqual(Double(picture.pixel(0.43, 0.11).red), 187, accuracy: 20)
        } else {
          // A turned mask has its right end lower, as on the website.
          XCTAssertEqual([picture.name(0.43, 0.275), picture.name(0.43, 0.11)], ["white", rotation == 0 ? "white" : "black"])
        }
      }
    }
  }

  func testSoftMaskFadesLikeTheWebsite() throws {
    let sources = ["picture": try still("white.png", makeImage(80, 80) { _, _ in (255, 255, 255, 255) })]
    for inverted in [false, true] {
      // A band from 0.3 to 0.7 that goes past the left and the right side of the picture.
      let mask: [String: Any] = ["shape": "rectangle", "x": 0.5, "y": 0.5, "width": 2, "height": 0.4,
        "rotation": 0, "feather": 0.05, "inverted": inverted]
      let picture = try render([visual("picture", ["mask": mask])], sources: sources)
      let inside = inverted ? "black" : "white", outside = inverted ? "white" : "black"
      XCTAssertEqual([picture.name(0.02, 0.5), picture.name(0.5, 0.5), picture.name(0.98, 0.5)], [inside, inside, inside])
      XCTAssertEqual([picture.name(0.5, 0.05), picture.name(0.5, 0.95)], [outside, outside])
      // Half of the picture shows on the edge itself.
      let edge = (Int(picture.pixel(0.5, 0.296).red) + Int(picture.pixel(0.5, 0.304).red)) / 2
      XCTAssertEqual(Double(edge), 127, accuracy: 20)
    }
  }

  func testEffectStaysInsideThePicture() throws {
    let half = makeImage(80, 80) { _, y in y < 0.5 ? (255, 0, 0, 255) : (0, 0, 0, 0) }
    let negative: [String: Any] = ["clip": ["effect": ["type": "negative", "intensity": 1]]]
    let picture = try render([visual("picture", negative)], sources: ["picture": still("half.png", half)])
    XCTAssertEqual(picture.corners, ["cyan", "cyan", "black", "black"])
    let whole = try render([visual("picture", negative)], sources: fourColourPicture())
    XCTAssertEqual(whole.corners, ["cyan", "magenta", "yellow", "blue"])
  }

  func testMirrorAndTilesAreUpright() throws {
    let sources = try fourColourPicture()
    let mirror = try render([visual("picture", ["clip": ["effect": ["type": "mirror", "intensity": 1]]])], sources: sources)
    XCTAssertEqual(mirror.corners, ["red", "red", "blue", "blue"])
    let tiles = try render([visual("picture", ["clip": ["effect": ["type": "tiles", "intensity": 0.2]]])], sources: sources)
    XCTAssertEqual([tiles.name(0.1, 0.1), tiles.name(0.4, 0.1), tiles.name(0.1, 0.4), tiles.name(0.4, 0.4)],
      ["red", "green", "blue", "yellow"])
  }

  func testLightStaysWhereItWasPut() throws {
    let grey = try still("grey.png", makeImage(80, 80) { _, _ in (80, 80, 80, 255) })
    let picture = try render([visual("picture", ["clip": ["smartPicture": ["light": 1, "lightX": 0.5, "lightY": 0.1,
      "lightRadius": 0.2]]])], sources: ["picture": grey])
    XCTAssertGreaterThan(picture.pixel(0.5, 0.1).red, picture.pixel(0.5, 0.9).red + 40)
  }

  func testTitleIsUpright() throws {
    let title: [String: Any] = ["item": ["id": "title", "x": 0.5, "y": 0.5, "size": 60, "style": ["color": "#ffffff"]],
      "presentation": ["text": "L", "ranges": []], "transform": transform()]
    for visuals in [[], [visual()]] {
      let picture = try render(visuals, texts: [title],
        sources: ["picture": still("dark.png", makeImage(80, 80) { _, _ in (0, 0, 0, 255) })])
      var rows = [Int](repeating: 0, count: 120), columns = rows
      for row in 0..<120 { for column in 0..<120 where picture.pixel((Double(column) + 0.5) / 120, (Double(row) + 0.5) / 120).red > 128 {
        rows[row] += 1; columns[column] += 1
      } }
      let first = try XCTUnwrap(rows.firstIndex { $0 > 0 }), last = try XCTUnwrap(rows.lastIndex { $0 > 0 })
      XCTAssertGreaterThan(rows[last - 1], rows[first + 1] * 2, "the foot of the L is at the bottom")
      let left = try XCTUnwrap(columns.firstIndex { $0 > 0 }), right = try XCTUnwrap(columns.lastIndex { $0 > 0 })
      XCTAssertGreaterThan(columns[left + 1], columns[right - 1] * 2, "the stem of the L is on the left")
    }
  }
}
