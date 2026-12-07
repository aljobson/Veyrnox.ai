import { AnimatePresence, motion } from 'motion/react';
import { VEY_SHOULDER } from '../../../lib/veyPointer';
import { veyPoseFor } from '../../../lib/veyMood';
import { VeyFace, VeyMoodProp, VEY_FACES } from './VeyFace';

const LOOP = { duration: 1.8, repeat: Infinity, ease: 'easeInOut' };
const QUICK_LOOP = { duration: 0.52, repeat: Infinity, ease: 'easeInOut' };
const CHEER_LOOP = { duration: 0.9, repeat: Infinity, ease: 'easeInOut' };
const HOP_ONCE = { duration: 0.72, times: [0, 0.38, 0.62, 0.8, 1], ease: 'easeOut' };
const CLAP_ONCE = { duration: 1.2, times: [0, 0.12, 0.25, 0.37, 0.5, 0.62, 0.75, 1], ease: 'easeInOut' };

function animated(reducedMotion, active, still) {
  return reducedMotion ? still : active;
}

// `mood` (lib/veyMood.js) swaps the face and adds a small prop; the body keeps animating from `pose`.
export default function VeyCharacter({ pose: poseProp = 'idle', mood = null, reducedMotion = false, hand = null }) {
  const face = mood ? VEY_FACES[mood] : null;
  const pose = veyPoseFor(poseProp, mood);
  const waving = pose === 'wave';
  const drooping = pose === 'droop';
  const firm = pose === 'firm';
  const shrugging = pose === 'shrug';
  const playing = pose === 'play';
  const waiting = pose === 'wait';
  const walking = pose === 'walking';
  const pointing = pose === 'guiding' || pose === 'tapping';
  const tapping = pose === 'tapping';
  const thinking = pose === 'thinking';
  const listening = pose === 'listening';
  const hopping = pose === 'hop';
  const clapping = pose === 'clap';
  const cheering = pose === 'cheer' || hopping || clapping;
  const worried = pose === 'worried';
  const aimed = pointing && hand;
  const dx = hand ? hand.x - VEY_SHOULDER.x : 0, dy = hand ? hand.y - VEY_SHOULDER.y : 0;
  const reach = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;

  const headAnimation = animated(reducedMotion,
    clapping
      ? { rotate: [-3, 3, -3, 3, -3, 3, -3, 0], y: [0, -2, 0, -2, 0, -2, 0, 0] }
      : cheering
      ? { rotate: [-5, 5, -5], y: [0, -4, 0] }
      : drooping
        ? { rotate: [0, 0, 0], y: [0, 0, 0] }
        : waving
          ? { rotate: [3, 6, 3], y: [0, -2, 0] }
          : firm
            ? { rotate: [0, 0, 0], y: [0, -1, 0] }
      : worried
        ? { rotate: [-7, -3, -7], y: [1, 3, 1] }
    : thinking
      ? { rotate: [-4, 5, -4], y: [0, -2, 0] }
      : walking
        ? { rotate: [-3, 3, -3], y: [0, -3, 0] }
        : pointing
          ? { rotate: [0, 4, 0], y: [0, -1, 0] }
          : { rotate: [-1.5, 1.5, -1.5], y: [0, -2, 0] },
    { rotate: pointing ? 4 : worried ? -5 : 0, y: 0 });

  const leftArmAnimation = animated(reducedMotion,
    clapping
      ? { rotate: [-14, -100, -14, -100, -14, -100, -14, -17] }
      : cheering
      ? { rotate: [82, 92, 82] }
      : drooping
        ? { rotate: [-52, -50, -52] }
        : waving
          ? { rotate: [-30, -28, -30] }
          : waiting
          ? { rotate: [-14, -18, -14] }
          : firm || playing
          ? { rotate: [-35, -34, -35] }
          : shrugging
            ? { rotate: [18, 22, 18] }
      : worried
        ? { rotate: [50, 56, 50] }
    : walking
      ? { rotate: [24, -18, 24] }
      : listening
        ? { rotate: [-8, -28, -8] }
        : thinking
          ? { rotate: [2, 10, 2] }
          : { rotate: [5, -5, 5] },
    { rotate: cheering ? 86 : drooping ? -52 : waiting ? -14 : firm || playing ? -35 : shrugging ? 20 : worried ? 53 : waving ? -30 : listening ? -18 : 0 });

  const rightArmAnimation = animated(reducedMotion,
    clapping
      ? { rotate: [14, 100, 14, 100, 14, 100, 14, 17] }
      : cheering
      ? { rotate: [-14, -22, -14] }
      : waving
        ? { rotate: [-20, -14, -20] }
        : playing
          ? { rotate: [-22, -26, -22] }
          : waiting
            ? { rotate: [34, 38, 34] }
          : shrugging
            ? { rotate: [38, 42, 38] }
        : drooping
          ? { rotate: [116, 118, 116] }
          : firm
            ? { rotate: [-10, -8, -10] }
      : worried
        ? { rotate: [16, 22, 16] }
    : tapping
      ? { rotate: [-34, -39, -34], x: [0, 5, 0] }
      : pointing
        ? { rotate: [-34, -30, -34] }
        : thinking
          ? { rotate: [-58, -64, -58], x: [-2, 0, -2] }
          : walking
            ? { rotate: [-18, 24, -18] }
            : { rotate: [12, 5, 12] },
    { rotate: cheering ? -17 : pointing ? -34 : thinking ? -60 : waving ? -17 : playing ? -24 : waiting ? 36 : shrugging ? 40 : firm ? -9 : drooping ? 116 : worried ? 19 : 8 });

  const armTransition = clapping ? CLAP_ONCE : cheering ? CHEER_LOOP : walking ? QUICK_LOOP : LOOP;
  const jump = animated(reducedMotion,
    hopping
      ? { y: [0, -30, 0, -12, 0] }
      : clapping
        ? { y: [0, -4, 0, -4, 0, -4, 0, -12] }
      : cheering
        ? { y: [0, -12, 0] }
        : { y: 0 },
    { y: 0 });
  const jumpTransition = hopping ? HOP_ONCE : clapping ? CLAP_ONCE : cheering ? CHEER_LOOP : { duration: 0.2 };

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 170"
      className="pointer-events-none h-full w-full overflow-visible drop-shadow-[0_12px_22px_rgb(0_0_0/0.34)]"
      data-vey-pose={pose}
      data-vey-mood={face ? mood : undefined}
    >
      <defs>
        <linearGradient id="vey-shell" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#dbe8ea" />
          <stop offset="1" stopColor="#91b4b7" />
        </linearGradient>
        <linearGradient id="vey-aqua" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7effec" />
          <stop offset="0.55" stopColor="#23e6c3" />
          <stop offset="1" stopColor="#009f91" />
        </linearGradient>
        <radialGradient id="vey-visor" cx="50%" cy="25%" r="85%">
          <stop offset="0" stopColor="#26343a" />
          <stop offset="0.5" stopColor="#0a1115" />
          <stop offset="1" stopColor="#020607" />
        </radialGradient>
        <filter id="vey-glow" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="2.2" result="blur" />
          <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      <motion.ellipse
        cx="80" cy="157" rx="39" ry="7"
        fill="rgb(0 0 0 / 0.32)"
        animate={animated(reducedMotion, hopping ? { rx: [39, 24, 39, 31, 39], opacity: [0.32, 0.14, 0.32, 0.22, 0.32] } : cheering ? { rx: [39, 30, 39], opacity: [0.32, 0.2, 0.32] } : walking ? { rx: [33, 42, 33], opacity: [0.26, 0.38, 0.26] } : { rx: [36, 39, 36] }, { rx: 39 })}
        transition={hopping ? HOP_ONCE : clapping ? CLAP_ONCE : cheering ? CHEER_LOOP : walking ? QUICK_LOOP : LOOP}
      />

      {drooping && <ellipse data-part="pillow" cx="30" cy="124" rx="24" ry="16" fill="#5aaee0" fillOpacity="0.35" stroke="#5aaee0" strokeWidth="1.5" />}
      <g data-part="lying" transform={drooping ? 'translate(80 118) scale(0.85) rotate(-90) translate(-80 -100)' : undefined}>
      <motion.g data-part="figure" animate={jump} transition={jumpTransition}>

      <motion.g
        data-part="left-leg"
        style={{ transformBox: 'fill-box', transformOrigin: 'top center' }}
        animate={animated(reducedMotion, walking ? { rotate: [-24, 24, -24], y: [0, -2, 0] } : { rotate: [0, 5, 0] }, { rotate: 0 })}
        transition={walking ? QUICK_LOOP : LOOP}
      >
        <circle cx="64" cy="126" r="8" fill="#172329" stroke="#83a5aa" strokeWidth="2" />
        <path d="M61 131 C55 138 53 148 57 155 C60 161 70 160 73 151 L74 140 C73 134 67 130 61 131Z" fill="url(#vey-shell)" stroke="#75999d" strokeWidth="2" />
        <path d="M57 148 C61 151 68 152 73 149 L72 154 C68 162 59 161 57 155Z" fill="url(#vey-aqua)" />
      </motion.g>

      <motion.g
        data-part="right-leg"
        style={{ transformBox: 'fill-box', transformOrigin: 'top center' }}
        animate={animated(reducedMotion, walking ? { rotate: [24, -24, 24], y: [-2, 0, -2] } : { rotate: [0, -5, 0] }, { rotate: 0 })}
        transition={walking ? QUICK_LOOP : LOOP}
      >
        <circle cx="96" cy="126" r="8" fill="#172329" stroke="#83a5aa" strokeWidth="2" />
        <path d="M88 139 C87 133 92 129 98 130 C106 132 109 142 105 152 C101 160 91 160 88 153Z" fill="url(#vey-shell)" stroke="#75999d" strokeWidth="2" />
        <path d="M89 148 C94 151 101 151 106 147 L105 153 C102 161 93 160 89 154Z" fill="url(#vey-aqua)" />
      </motion.g>

      <motion.g
        data-part="left-arm"
        style={{ transformBox: 'fill-box', transformOrigin: 'right center' }}
        animate={leftArmAnimation}
        transition={armTransition}
      >
        <path d="M51 84 C40 83 34 90 27 99" fill="none" stroke="#172329" strokeWidth="13" strokeLinecap="round" />
        <path d="M48 84 C39 83 34 90 29 96" fill="none" stroke="#718f94" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
        <path d="M30 94 C25 92 19 95 17 101 C16 107 20 112 26 112 C32 111 36 104 35 99Z" fill="url(#vey-shell)" stroke="#789b9f" strokeWidth="2" />
        <path d="M20 101 C24 104 30 105 34 101" fill="none" stroke="#1ee6c2" strokeWidth="3" />
        <motion.g
          data-part="left-hand"
          style={{ transformBox: 'fill-box', transformOrigin: 'right center' }}
          animate={animated(reducedMotion, listening ? { rotate: [-10, 14, -10] } : { rotate: [0, -4, 0] }, { rotate: listening ? 8 : 0 })}
          transition={listening ? { duration: 0.75, repeat: Infinity, ease: 'easeInOut' } : LOOP}
        >
          <path d="M18 99 C10 96 4 99 5 104 C6 107 10 108 14 107 C8 110 8 114 11 116 C14 118 19 114 22 111 C19 116 22 119 25 118 C30 116 31 108 28 104Z" fill="#172329" stroke="#6b858b" strokeWidth="1.5" />
          <path d="M9 103 L18 105 M12 112 L21 108 M22 116 L25 108" stroke="#92adb1" strokeWidth="1" strokeLinecap="round" />
        </motion.g>
      </motion.g>

      {aimed ? <g data-part="aimed-arm" transform={`translate(${VEY_SHOULDER.x} ${VEY_SHOULDER.y}) rotate(${angle})`}>
        <path d={`M0 0 L${Math.max(0, reach - 20)} 0`} fill="none" stroke="#172329" strokeWidth="13" strokeLinecap="round" />
        <path d={`M0 -2 L${Math.max(0, reach - 20)} -2`} fill="none" stroke="#718f94" strokeWidth="3" strokeLinecap="round" />
        <g data-part="pointing-hand" transform={`translate(${reach} 0)`}>
          <path d="M-24 -6 Q-28 -8 -29 -2 Q-30 6 -22 9 L-14 9 Q-9 9 -10 4 L-8 3 L0 0 Q2 -2 -1 -4 L-17 -3 L-17 -7 Q-20 -10 -24 -6Z" fill="url(#vey-shell)" stroke="#789b9f" strokeWidth="1.5" />
          <circle data-testid="assistant-fingertip" cx="0" cy="0" r="2" fill="#23e6c3" />
        </g>
      </g> : <motion.g
        data-part="right-arm"
        style={{ transformBox: 'fill-box', transformOrigin: 'left center' }}
        animate={rightArmAnimation}
        transition={tapping ? { duration: 0.36, repeat: Infinity, ease: 'easeInOut' } : armTransition}
      >
        <path d="M108 85 C120 83 128 78 136 69" fill="none" stroke="#172329" strokeWidth="13" strokeLinecap="round" />
        <path d="M111 83 C121 82 128 76 134 70" fill="none" stroke="#718f94" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
        <path d="M132 70 C130 64 133 59 139 57 C145 56 150 60 151 66 C151 72 145 77 139 76Z" fill="url(#vey-shell)" stroke="#789b9f" strokeWidth="2" />
        <path d="M133 64 C138 67 144 66 149 63" fill="none" stroke="#1ee6c2" strokeWidth="3" />
        <motion.g
          data-part="right-hand"
          style={{ transformBox: 'fill-box', transformOrigin: 'left bottom' }}
          animate={animated(reducedMotion, tapping ? { x: [0, 5, 0], rotate: [0, -3, 0] } : waving ? { rotate: [-24, 12, -24] } : firm ? { rotate: -38 } : shrugging ? { rotate: 24 } : { rotate: [0, 3, 0] }, { x: tapping ? 4 : 0, rotate: waving ? 0 : firm ? -38 : shrugging ? 24 : 0 })}
          transition={tapping ? { duration: 0.36, repeat: Infinity, ease: 'easeInOut' } : waving ? { duration: 0.55, repeat: Infinity, ease: 'easeInOut' } : LOOP}
        >
          <path d="M139 59 C137 54 139 50 143 50 C146 50 147 53 146 56 L153 48 C156 45 160 48 158 52 L151 62 C149 68 143 72 138 69 C134 67 134 62 139 59Z" fill="#172329" stroke="#6b858b" strokeWidth="1.5" />
          <path d="M146 56 L151 61 M149 53 L154 58" stroke="#92adb1" strokeWidth="1" strokeLinecap="round" />
        </motion.g>
      </motion.g>}

      <motion.g
        data-part="body"
        animate={animated(reducedMotion, walking ? { y: [0, -4, 0], rotate: [-1, 1, -1] } : { y: [0, -2, 0] }, { y: 0 })}
        transition={walking ? QUICK_LOOP : LOOP}
      >
        <path d="M48 78 C51 68 64 63 80 63 C96 63 109 68 112 78 L116 105 C116 124 102 137 80 138 C58 137 44 124 44 105Z" fill="url(#vey-shell)" stroke="#7fa3a7" strokeWidth="2.5" />
        <path d="M48 94 C57 101 68 105 80 105 C93 105 104 101 112 94 L113 107 C111 124 99 133 80 134 C61 133 49 124 47 107Z" fill="#c7d9db" opacity="0.62" />
        <circle cx="80" cy="112" r="14" fill="#111b20" stroke="#76979b" strokeWidth="2" />
        <motion.circle
          cx="80" cy="112" r="8"
          fill="url(#vey-aqua)"
          filter="url(#vey-glow)"
          animate={animated(reducedMotion, thinking ? { scale: [0.75, 1.18, 0.75], opacity: [0.75, 1, 0.75] } : { scale: [0.92, 1.08, 0.92] }, { scale: 1 })}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          transition={thinking ? { duration: 0.82, repeat: Infinity, ease: 'easeInOut' } : LOOP}
        />
      </motion.g>

      <motion.g
        data-part="head"
        style={{ transformBox: 'fill-box', transformOrigin: 'center bottom' }}
        animate={headAnimation}
        transition={clapping ? CLAP_ONCE : thinking ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut' } : cheering ? CHEER_LOOP : walking ? QUICK_LOOP : LOOP}
      >
        <path d="M28 28 C34 10 55 9 80 31 C105 9 126 10 132 28 C139 53 121 86 81 96 C40 86 21 53 28 28Z" fill="url(#vey-shell)" stroke="#83a6aa" strokeWidth="2.5" />
        <path d="M36 30 C42 18 56 18 80 40 C104 18 118 18 124 30 C131 50 114 77 80 85 C46 77 29 50 36 30Z" fill="url(#vey-visor)" stroke="#1ee6c2" strokeWidth="2" />
        <path d="M39 25 C48 14 61 21 79 38" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.58" />

        {face ? <g transform={face.tilt ? `rotate(${face.tilt} 80 60)` : undefined}><VeyFace mood={mood} reducedMotion={reducedMotion} /></g> : <motion.g
          data-part="eyes"
          animate={animated(reducedMotion, { scaleY: [1, 1, 0.12, 1, 1] }, { scaleY: 1 })}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          transition={{ duration: thinking ? 2.5 : 4.4, times: [0, 0.42, 0.46, 0.5, 1], repeat: Infinity }}
        >
          <ellipse cx="59" cy="55" rx="10" ry="15" fill="#38f0d0" filter="url(#vey-glow)" />
          <ellipse cx="101" cy="55" rx="10" ry="15" fill="#38f0d0" filter="url(#vey-glow)" />
          <ellipse cx="60" cy="57" rx="6" ry="10" fill="#102328" />
          <ellipse cx="100" cy="57" rx="6" ry="10" fill="#102328" />
          <circle cx="63" cy="52" r="2.7" fill="white" />
          <circle cx="103" cy="52" r="2.7" fill="white" />
        </motion.g>}

        {face ? null : thinking ? (
          <motion.circle cx="80" cy="72" r="4" fill="#3ef0d0" animate={animated(reducedMotion, { scale: [0.72, 1, 0.72] }, { scale: 1 })} transition={QUICK_LOOP} />
        ) : cheering ? (
          <path d="M70 68 Q80 86 90 68Z" fill="#49f3d5" stroke="#49f3d5" strokeWidth="3" strokeLinejoin="round" />
        ) : worried ? (
          <path d="M72 77 Q80 69 88 77" fill="none" stroke="#49f3d5" strokeWidth="4" strokeLinecap="round" />
        ) : (
          <path d="M72 70 Q80 79 88 70" fill="none" stroke="#49f3d5" strokeWidth="4" strokeLinecap="round" />
        )}
      </motion.g>
      </motion.g>
      </g>

      {face && <VeyMoodProp mood={mood} />}

      <AnimatePresence>
        {cheering && !reducedMotion && !face && [[22, 22, 0], [142, 28, 0.3], [128, 6, 0.6]].map(([x, y, delay]) => (
          <motion.path
            key={`${x}-${y}`}
            data-part="sparkle"
            d={`M${x} ${y - 7} V${y + 7} M${x - 7} ${y} H${x + 7}`}
            stroke="#7effec" strokeWidth="3" strokeLinecap="round"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: [0, 1, 0], scale: [0.3, 1, 0.3], rotate: [0, 45, 90] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.1, repeat: Infinity, delay, ease: 'easeInOut' }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          />
        ))}
        {worried && !reducedMotion && !face && (
          <motion.path
            key="sweat"
            data-part="sweat"
            d="M126 36 C122 44 122 48 126 49 C130 48 130 44 126 36Z"
            fill="#8fe3ff" stroke="#4cb6d8" strokeWidth="1.5"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: [0, 1, 1, 0], y: [-4, 0, 6, 12] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeIn' }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {tapping && !aimed && (
          <motion.g
            data-part="tap-ripple"
            initial={reducedMotion ? false : { opacity: 0.9, scale: 0.3 }}
            animate={reducedMotion ? { opacity: 0.8, scale: 1 } : { opacity: [0.9, 0], scale: [0.3, 1.7] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.52, repeat: reducedMotion ? 0 : Infinity, ease: 'easeOut' }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <circle cx="158" cy="49" r="7" fill="none" stroke="#4ff4d7" strokeWidth="2.5" />
            <circle cx="158" cy="49" r="2.6" fill="#4ff4d7" />
          </motion.g>
        )}
      </AnimatePresence>
    </svg>
  );
}
