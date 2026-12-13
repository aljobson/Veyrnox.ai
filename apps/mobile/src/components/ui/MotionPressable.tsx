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
    onPressIn,
    onPressOut,
    pressedOpacity = 0.82,
    pressedScale = ds.motion.pressScale,
    style,
    ...props
}, ref) {
    const reduced = useReducedMotion();
    const [pressed, setPressed] = useState(false);
    const canMove = motion === 'card' && !reduced;

    useEffect(() => {
        if (disabled) setPressed(false);
    }, [disabled]);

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
            onPressIn={(event) => {
                setPressed(true);
                onPressIn?.(event);
            }}
            onPressOut={(event) => {
                setPressed(false);
                onPressOut?.(event);
            }}
            style={typeof style === 'function'
                ? (state: PressableStateCallbackType) => {
                    const resolvedStyle = style(state);
                    return [...(Array.isArray(resolvedStyle) ? resolvedStyle : [resolvedStyle]), motionStyle];
                }
                : [...(Array.isArray(style) ? style : [style]), motionStyle]}
        />
    );
});
