import type { ComponentRef } from 'react';
import { forwardRef, useEffect, useState } from 'react';
import {
    Pressable,
    type PressableProps,
    type PressableStateCallbackType,
    type StyleProp,
    type ViewStyle,
} from 'react-native';
import Animated, { cubicBezier, type AnimatedStyle } from 'react-native-reanimated';

import { ds } from '../../theme';
import { useReducedMotion } from './useReducedMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

export type MotionPressableProps = Omit<PressableProps, 'style'> & {
    /** Cards scale and fade; rows only fade so dividers stay visually anchored. */
    motion?: 'card' | 'row' | 'none';
    pressedOpacity?: number;
    pressedScale?: number;
    style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
};

/**
 * Immediate, interruptible press feedback shared by the app's controls.
 * Reanimated CSS transitions keep the work on the UI runtime; Reduce Motion
 * retains a gentle opacity acknowledgement without spatial movement.
 */
export const MotionPressable = forwardRef<ComponentRef<typeof Pressable>, MotionPressableProps>(function MotionPressable({
    disabled,
    motion = 'card',
    onHoverIn,
    onHoverOut,
    onPressIn,
    onPressOut,
    pressedOpacity = 0.82,
    pressedScale = ds.motion.pressScale,
    style,
    ...props
}, ref) {
    const reduced = useReducedMotion();
    const [hovered, setHovered] = useState(false);
    const [pressed, setPressed] = useState(false);
    const canMove = motion === 'card' && !reduced;

    useEffect(() => {
        if (disabled) { setPressed(false); setHovered(false); }
    }, [disabled]);

    // Reanimated's wrapper drops a style function, and every style in it with it. Resolve it here.
    const interaction = { pressed: pressed && !disabled, hovered: hovered && !disabled };
    const ownStyle = typeof style === 'function' ? style(interaction) : style;

    const motionStyle: AnimatedStyle<ViewStyle> = motion === 'none' ? {} : {
        ...(pressed && !disabled ? { opacity: pressedOpacity } : {}),
        ...(pressed && !disabled && canMove ? { transform: [{ scale: pressedScale }] } : {}),
        transitionProperty: reduced || motion === 'row' ? ['opacity'] : ['opacity', 'transform'],
        transitionDuration: ds.motion.press,
        transitionTimingFunction: EASE_OUT,
    };

    return (
        <AnimatedPressable
            ref={ref}
            {...props}
            disabled={disabled}
            onHoverIn={(event) => { setHovered(true); onHoverIn?.(event); }}
            onHoverOut={(event) => { setHovered(false); onHoverOut?.(event); }}
            onPressIn={(event) => {
                setPressed(true);
                onPressIn?.(event);
            }}
            onPressOut={(event) => {
                setPressed(false);
                onPressOut?.(event);
            }}
            style={[...(Array.isArray(ownStyle) ? ownStyle : [ownStyle]), motionStyle]}
        />
    );
});
