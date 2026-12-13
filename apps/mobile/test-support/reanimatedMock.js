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
    FadeIn: transition(),
    FadeInDown: transition(),
    FadeOut: transition(),
};
