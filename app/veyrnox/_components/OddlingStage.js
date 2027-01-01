'use client';

import { useEffect, useRef, useState } from 'react';
import { frameFor, paintStage, prepareStage } from '../_lib/oddlingStagePaint';

const MOVE_MS = 340; // the camera's move from the whole body to the face
const MAX_DENSITY = 2;
const ease = (t) => 1 - (1 - t) ** 3;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Keeps the camera and the scene of one canvas outside React, so a move can repaint every frame without a render. */
function createView(canvas) {
  let scene = null, camera = null, frameId = 0;
  const paint = () => { if (scene && camera) paintStage(canvas, scene, camera); };
  const moveTo = (frame) => {
    cancelAnimationFrame(frameId);
    const from = camera;
    if (!from || calm() || document.hidden) { camera = frame; paint(); return; }
    let started = 0;
    const step = (now) => {
      started ||= now;
      const t = Math.min(1, (now - started) / MOVE_MS);
      camera = from.map((v, i) => v + (frame[i] - v) * ease(t));
      paint();
      if (t < 1) frameId = requestAnimationFrame(step);
    };
    frameId = requestAnimationFrame(step);
  };
  return {
    paint,
    show(next, focus) { scene = next; moveTo(frameFor(scene, focus)); },
    look(focus) { if (scene) moveTo(frameFor(scene, focus)); },
    stop() { cancelAnimationFrame(frameId); },
  };
}

/** The live Oddling figure on a canvas. It keeps the last figure on screen until the next one is ready, so a pick never flashes empty. */
export function OddlingStage({ picks, focus = 'body', label, className = '', attempt = 0, onStatus }) {
  const canvasRef = useRef(null), viewRef = useRef(null), focusRef = useRef(focus), statusRef = useRef(onStatus);
  const [shown, setShown] = useState(false);
  useEffect(() => { statusRef.current = onStatus; }, [onStatus]);

  useEffect(() => {
    focusRef.current = focus;
    viewRef.current?.look(focus);
  }, [focus]);

  useEffect(() => {
    let live = true;
    prepareStage(picks).then((scene) => {
      if (!live) return;
      viewRef.current?.show(scene, focusRef.current);
      setShown(true);
      statusRef.current?.({ picks, seen: scene.stage.seen, missing: scene.missing });
    });
    return () => { live = false; };
  }, [picks, attempt]);

  useEffect(() => {
    const canvas = canvasRef.current, view = createView(canvas);
    viewRef.current = view;
    const fit = () => {
      const density = Math.min(MAX_DENSITY, window.devicePixelRatio || 1), width = Math.round(canvas.clientWidth * density), height = Math.round(canvas.clientHeight * density);
      if (!width || !height || (canvas.width === width && canvas.height === height)) return;
      canvas.width = width; canvas.height = height;
      view.paint();
    };
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    fit();
    return () => { observer.disconnect(); view.stop(); };
  }, []);

  return <canvas ref={canvasRef} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'} data-ready={shown} className={`block transition-opacity duration-200 data-[ready=false]:opacity-0 motion-reduce:transition-none ${className}`} />;
}
