// Skia ships as ES modules that Jest cannot load, and it draws on a native surface that does not exist in tests.
// Screens that only decorate with it render these stand-ins; a test that needs more mocks the module itself.
const React = require('react');

function Canvas(props) { return React.createElement('SkCanvas', props); }
function Path(props) { return React.createElement('SkPath', props); }
function Rect(props) { return React.createElement('SkRect', props); }

module.exports = { __esModule: true, Canvas, Path, Rect };
