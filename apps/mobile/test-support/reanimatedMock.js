const { Animated, Image, Text, View } = require('react-native');

function transition() {
    return {
        duration() { return this; },
        springify() { return this; },
    };
}

const MockAnimated = {
    ...Animated,
    createAnimatedComponent: (Component) => Component,
    Image,
    Text,
    View,
};

module.exports = {
    __esModule: true,
    default: MockAnimated,
    cubicBezier: (x1, y1, x2, y2) => ({ x1, y1, x2, y2 }),
    FadeIn: transition(),
    FadeInDown: transition(),
    FadeOut: transition(),
};
