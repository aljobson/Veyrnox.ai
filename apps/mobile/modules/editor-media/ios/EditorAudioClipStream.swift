import Foundation

/// The sound of one clip, made piece by piece from its first sample to its last. Everything an effect
/// remembers (an echo, a filter, the overlap of a stretched sound) goes on in the next piece, so the
/// result is the same as when the clip is made in one go.
final class EditorAudioClipStream {
  private typealias Mix = EditorAdvancedAudioMix
  private static let rate = Double(EditorAdvancedAudioMix.sampleRate)
  /// Extra sound around a piece: a compressed file needs a moment before its first samples are right.
  private static let margin = 0.3

  /// Where the clip starts in the video and how long it is, in samples.
  let first: Int, count: Int
  private(set) var position = 0
  private let clip: EditorAdvancedAudioMix.Clip, identity: EditorMediaIdentity, paths: EditorMediaPaths
  private let semitones: Double, echoLength: Int, echoWeights: [Double]
  private var isSilent = false, noise: [Double]?
  private var stretched = Stretch(), envelope = 0.0, gate = 1.0
  /// The sound just before this piece, from before the echo.
  private var past: [[Float]]
  private var filters: [Biquad]

  init(_ clip: EditorAdvancedAudioMix.Clip, identity: EditorMediaIdentity, paths: EditorMediaPaths) {
    self.clip = clip; self.identity = identity; self.paths = paths
    first = Int((clip.start * Self.rate).rounded())
    count = max(1, Int(((clip.length + clip.transitionOut) * Self.rate).rounded(.up)))
    semitones = max(-12, min(12, clip.processing.pitch
      + (clip.processing.voice == "deep" ? -5 : clip.processing.voice == "bright" ? 5 : 0)))
    let effects = clip.effects
    if effects.echoMix > 0 {
      let weights = (1...effects.echoRepeats).map { pow(effects.echoDecay, Double($0)) }, total = weights.reduce(0, +)
      echoWeights = weights.map { $0 / total }
      echoLength = Int((effects.echoDelay * Double(effects.echoRepeats) * Self.rate).rounded())
    } else { echoWeights = []; echoLength = 0 }
    past = [[Float](repeating: 0, count: echoLength), [Float](repeating: 0, count: echoLength)]
    filters = [Biquad(.lowshelf, frequency: 200, gainDb: clip.equalizer.low),
      Biquad(.peaking, frequency: 1_000, gainDb: clip.equalizer.mid),
      Biquad(.highshelf, frequency: 5_000, gainDb: clip.equalizer.high)].compactMap { $0 }
    if clip.processing.voice == "radio" {
      filters += [Biquad(.highpass, frequency: 300, gainDb: 0), Biquad(.lowpass, frequency: 3_400, gainDb: 0)].compactMap { $0 }
    }
  }

  /// The two channels from `position` up to `end`.
  func next(upTo end: Int, cancelled: () -> Bool) throws -> [[Float]] {
    let start = position
    guard end > start else { return [[], []] }
    defer { position = end }
    let source = try isSilent ? nil : read(start, end, cancelled: cancelled)
    guard let source else { return [[Float]](repeating: [Float](repeating: 0, count: end - start), count: 2) }
    var channels = clip.preservePitch || semitones != 0
      ? try stretch(source, start, end, cancelled: cancelled) : try remap(source, start, end, cancelled: cancelled)
    gateAndVoice(&channels, from: start)
    applyGainEffects(&channels, from: start)
    applyFades(&channels, from: start)
    for index in filters.indices { filters[index].apply(&channels) }
    applyPan(&channels)
    return channels
  }

  /// Nil when the file has no sound at all.
  private func read(_ start: Int, _ end: Int, cancelled: () -> Bool) throws -> EditorAdvancedAudioMix.Decoded? {
    let fastest = clip.speedCurve.map(\.rate).max() ?? clip.rate
    let reach = Double(Stretch.size) * fastest * pow(2, abs(semitones) / 12) / Self.rate + Self.margin
    let times = [time(max(0, start - Stretch.size)), time(min(count - 1, end + Stretch.size))]
    let decoded = try Mix.decode(clip, from: times.min()! - reach, to: max(0, times.max()!) + reach,
      identity: identity, paths: paths, cancelled: cancelled)
    guard !decoded.left.isEmpty else { isSilent = true; return nil }
    let settings = clip.processing
    guard settings.noiseReduction > 0 else { return decoded }
    if noise == nil {
      noise = try Mix.noiseProfile(Mix.decode(clip, from: settings.noiseStart - Self.margin,
        to: settings.noiseStart + settings.noiseLength + Self.margin, identity: identity, paths: paths,
        cancelled: cancelled), settings: settings)
    }
    return try Mix.suppressNoise(decoded, profile: noise!, settings: settings, cancelled: cancelled)
  }

  private func localFrame(_ sample: Int) -> Double { Double(sample) / Self.rate * clip.fps }
  /// The place in the file that is heard at this sample of the clip.
  private func time(_ sample: Int) -> Double { Mix.sourceTime(clip, offsetFrames: localFrame(sample)) }

  private func remap(_ source: EditorAdvancedAudioMix.Decoded, _ start: Int, _ end: Int, cancelled: () -> Bool) throws -> [[Float]] {
    var out = [[Float](repeating: 0, count: end - start), [Float](repeating: 0, count: end - start)]
    for index in start..<end {
      if index % EditorAdvancedAudioMix.sampleRate == 0 { try Mix.checkCancellation(cancelled) }
      let time = time(index)
      out[0][index - start] = Mix.sample(source, time: time, channel: 0)
      out[1][index - start] = Mix.sample(source, time: time, channel: 1)
    }
    return out
  }

  /// The overlap that a stretched sound still has to add to: `values[0]` is the sample at `base`.
  private struct Stretch {
    static let size = 2_048, hop = 512
    static let window = (0..<size).map { 0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size - 1)) }
    var base = 0, center = 0, grain = 0
    var values: [[Float]] = [[], []], weight: [Double] = []

    mutating func grow(to end: Int) {
      let missing = end - base - weight.count
      guard missing > 0 else { return }
      weight += [Double](repeating: 0, count: missing)
      for channel in 0..<2 { values[channel] += [Float](repeating: 0, count: missing) }
    }
    /// Takes out the samples before `end`. No later grain reaches back to them.
    mutating func take(to end: Int) -> [[Float]] {
      let length = end - base
      let done = values.map { channel in (0..<length).map { weight[$0] == 0 ? channel[$0] : channel[$0] / Float(weight[$0]) } }
      for channel in 0..<2 { values[channel].removeFirst(length) }
      weight.removeFirst(length); base = end
      return done
    }
  }

  /// Similarity-aligned overlap-add, ported from editorTimeStretch.mjs (2048/512, ±5 ms search).
  private func stretch(_ source: EditorAdvancedAudioMix.Decoded, _ start: Int, _ end: Int, cancelled: () -> Bool) throws -> [[Float]] {
    let size = Stretch.size, hop = Stretch.hop, half = size / 2, window = Stretch.window
    let direction = clip.reverse ? -1.0 : 1.0, pitch = pow(2, semitones / 12), search = Int(Self.rate * 0.005)
    let ends = [time(0), time(count - 1)], lower = ends.min()!, upper = ends.max()! + 1 / Self.rate
    func bounded(_ time: Double, _ channel: Int) -> Float {
      time < lower || time > upper ? 0 : Mix.sample(source, time: time, channel: channel)
    }
    var state = stretched; stretched = Stretch() // Moved out and back, so that Swift does not copy the arrays.
    state.grow(to: min(count, end + size))
    let base = state.base
    while state.center < min(count, end) + half {
      if state.grain % 32 == 0 { try Mix.checkCancellation(cancelled) }
      let anchorSample = min(count - 1, state.center), anchor = time(anchorSample)
      let step = direction * pitch * (clip.preservePitch ? 1 : Mix.speedAt(clip, frame: localFrame(anchorSample)))
      let begin = state.center - half
      var best = 0, bestScore = -Double.infinity
      if state.center > 0, begin + size - hop < count {
        func correlation(_ delta: Int) -> Double {
          var cross = 0.0, energy = 0.0, reference = 0.0
          for j in stride(from: 0, to: size - hop, by: 8) {
            let destination = begin + j - base
            if begin + j < 0 || begin + j >= count || state.weight[destination] == 0 { continue }
            let time = anchor + Double(j - half) * step / Self.rate + Double(delta) / Self.rate
            let al = Double(state.values[0][destination]) / state.weight[destination]
            let ar = Double(state.values[1][destination]) / state.weight[destination]
            let bl = Double(bounded(time, 0)), br = Double(bounded(time, 1))
            cross += al * bl + ar * br; energy += bl * bl + br * br; reference += al * al + ar * ar
          }
          return energy > 1e-12 && reference > 1e-12 ? cross / sqrt(energy * reference) : -Double.infinity
        }
        func consider(_ delta: Int) {
          let score = correlation(delta)
          if score > bestScore + 1e-6 || (abs(score - bestScore) < 1e-6 && abs(delta) < abs(best)) {
            bestScore = score; best = delta
          }
        }
        for delta in stride(from: -search, through: search, by: 8) { consider(delta) }
        let coarse = best
        for delta in max(-search, coarse - 7)...min(search, coarse + 7) { consider(delta) }
      }
      for j in 0..<size where begin + j >= 0 && begin + j < count {
        let destination = begin + j - base, w = window[j]
        let time = anchor + Double(j - half) * step / Self.rate + Double(best) / Self.rate
        state.weight[destination] += w
        state.values[0][destination] += Float(Double(bounded(time, 0)) * w)
        state.values[1][destination] += Float(Double(bounded(time, 1)) * w)
      }
      state.center += hop; state.grain += 1
    }
    let done = state.take(to: end)
    stretched = state
    return done
  }

  private func gateAndVoice(_ channels: inout [[Float]], from start: Int) {
    let settings = clip.processing, threshold = pow(10, settings.gateDb / 20)
    let attack = 1 - exp(-1 / (Self.rate * 0.005)), release = 1 - exp(-1 / (Self.rate * 0.08))
    for index in channels[0].indices {
      let l = Double(channels[0][index]), r = Double(channels[1][index])
      let level = sqrt((l * l + r * r) * 0.5)
      envelope += (level - envelope) * (level > envelope ? attack : release)
      let target = settings.gateDb <= -96 ? 1 : max(0, min(1, (envelope - threshold * 0.5) / (threshold * 0.5)))
      gate += (target - gate) * (target > gate ? attack : release)
      for channel in 0..<2 {
        var value = Double(channels[channel][index]) * gate
        if settings.voice == "robot" { value *= 0.5 + 0.5 * sin(Double(start + index) / Self.rate * 2 * Double.pi * 50) }
        if settings.voice == "radio" { value = tanh(value * 2) / tanh(2) }
        channels[channel][index] = Float(value)
      }
    }
  }

  private func applyGainEffects(_ channels: inout [[Float]], from start: Int) {
    let effects = clip.effects, dry = [past[0] + channels[0], past[1] + channels[1]]
    /// One sample with its volume, width and tremolo, but without the echo.
    func shaped(_ index: Int) -> (left: Double, right: Double) {
      let at = index - start + echoLength
      let gain = clip.volume * Mix.automationGain(clip.automation, frame: localFrame(index))
      var left = Double(dry[0][at]) * gain, right = Double(dry[1][at]) * gain
      if effects.width != 1 {
        (left, right) = (left * (1 + effects.width) / 2 + right * (1 - effects.width) / 2,
          left * (1 - effects.width) / 2 + right * (1 + effects.width) / 2)
      }
      if effects.tremoloDepth > 0 {
        let tremolo = 1 - effects.tremoloDepth / 2
          + effects.tremoloDepth / 2 * sin(2 * Double.pi * effects.tremoloRate * Double(index) / Self.rate)
        left *= tremolo; right *= tremolo
      }
      return (left, right)
    }
    for offset in channels[0].indices {
      let index = start + offset
      var value = shaped(index)
      if effects.echoMix > 0 {
        var wet = (left: 0.0, right: 0.0)
        for tap in 0..<effects.echoRepeats {
          let sourceIndex = index - Int((effects.echoDelay * Double(tap + 1) * Self.rate).rounded())
          guard sourceIndex >= 0 else { continue }
          // Every finite tap branches from the pre-echo tail, exactly like the web graph.
          let heard = shaped(sourceIndex)
          wet.left += heard.left * echoWeights[tap]; wet.right += heard.right * echoWeights[tap]
        }
        value = (value.left * (1 - effects.echoMix) + wet.left * effects.echoMix,
          value.right * (1 - effects.echoMix) + wet.right * effects.echoMix)
      }
      channels[0][offset] = Float(value.left); channels[1][offset] = Float(value.right)
    }
    if echoLength > 0 { past = dry.map { Array($0.suffix(echoLength)) } }
  }

  private func applyFades(_ channels: inout [[Float]], from start: Int) {
    for index in channels[0].indices {
      let time = Double(start + index) / Self.rate
      let entering = clip.fadeIn > 0 ? min(1, time / clip.fadeIn) : 1
      let leaving = clip.fadeOut > 0 ? min(1, max(0, clip.length - time) / clip.fadeOut) : 1
      let transition = clip.transitionOut > 0 && time >= clip.length
        ? min(1, max(0, clip.length + clip.transitionOut - time) / clip.transitionOut) : 1
      let gain = Float(entering * leaving * transition)
      channels[0][index] *= gain; channels[1][index] *= gain
    }
  }

  private func applyPan(_ channels: inout [[Float]]) {
    guard clip.pan != 0 else { return }
    for index in channels[0].indices {
      let left = Double(channels[0][index]), right = Double(channels[1][index])
      if clip.pan <= 0 {
        let angle = (clip.pan + 1) * Double.pi / 2
        channels[0][index] = Float(left + right * cos(angle))
        channels[1][index] = Float(right * sin(angle))
      } else {
        let angle = clip.pan * Double.pi / 2
        channels[0][index] = Float(left * cos(angle))
        channels[1][index] = Float(right + left * sin(angle))
      }
    }
  }

  /// RBJ cookbook coefficients at Web Audio's default Q=1. This preserves the browser graph's
  /// frequencies, gains and stateful order without depending on device audio-unit implementations.
  private struct Biquad {
    enum Kind { case lowshelf, peaking, highshelf, highpass, lowpass }
    private let b0: Double, b1: Double, b2: Double, a1: Double, a2: Double
    private var memory = [[Double]](repeating: [0, 0, 0, 0], count: 2)

    init?(_ type: Kind, frequency: Double, gainDb: Double) {
      if gainDb == 0 && (type == .lowshelf || type == .peaking || type == .highshelf) { return nil }
      let omega = 2 * Double.pi * frequency / EditorAudioClipStream.rate, cosine = cos(omega), sine = sin(omega)
      let a = pow(10, gainDb / 40), alpha = sine / 2, root = sine * sqrt(2 * a)
      let top: (Double, Double, Double), bottom: (Double, Double, Double)
      switch type {
      case .peaking:
        top = (1 + alpha * a, -2 * cosine, 1 - alpha * a); bottom = (1 + alpha / a, -2 * cosine, 1 - alpha / a)
      case .lowshelf:
        top = (a * ((a + 1) - (a - 1) * cosine + root), 2 * a * ((a - 1) - (a + 1) * cosine), a * ((a + 1) - (a - 1) * cosine - root))
        bottom = ((a + 1) + (a - 1) * cosine + root, -2 * ((a - 1) + (a + 1) * cosine), (a + 1) + (a - 1) * cosine - root)
      case .highshelf:
        top = (a * ((a + 1) + (a - 1) * cosine + root), -2 * a * ((a - 1) + (a + 1) * cosine), a * ((a + 1) + (a - 1) * cosine - root))
        bottom = ((a + 1) - (a - 1) * cosine + root, 2 * ((a - 1) - (a + 1) * cosine), (a + 1) - (a - 1) * cosine - root)
      case .highpass:
        top = ((1 + cosine) / 2, -(1 + cosine), (1 + cosine) / 2); bottom = (1 + alpha, -2 * cosine, 1 - alpha)
      case .lowpass:
        top = ((1 - cosine) / 2, 1 - cosine, (1 - cosine) / 2); bottom = (1 + alpha, -2 * cosine, 1 - alpha)
      }
      b0 = top.0 / bottom.0; b1 = top.1 / bottom.0; b2 = top.2 / bottom.0
      a1 = bottom.1 / bottom.0; a2 = bottom.2 / bottom.0
    }

    mutating func apply(_ channels: inout [[Float]]) {
      for channel in 0..<2 {
        var x1 = memory[channel][0], x2 = memory[channel][1], y1 = memory[channel][2], y2 = memory[channel][3]
        for index in channels[channel].indices {
          let x = Double(channels[channel][index])
          let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
          channels[channel][index] = Float(y); x2 = x1; x1 = x; y2 = y1; y1 = y
        }
        memory[channel] = [x1, x2, y1, y2]
      }
    }
  }
}
