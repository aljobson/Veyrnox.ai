// The few names the editor's drawing and export files use from Expo. Only the native tests build
// this file: it lets them run without the pods. The app always uses the real ExpoModulesCore.

public protocol Record {}

public enum FieldOption { case required }

@propertyWrapper public struct Field<Value> {
  public var wrappedValue: Value
  public init(wrappedValue: Value) { self.wrappedValue = wrappedValue }
  public init(wrappedValue: Value, _ option: FieldOption) { self.wrappedValue = wrappedValue }
}

public final class Promise {
  private let done: (Any?) -> Void
  public init(_ done: @escaping (Any?) -> Void) { self.done = done }
  public func resolve(_ value: Any? = nil) { done(value) }
}
