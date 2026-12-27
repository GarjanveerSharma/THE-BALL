"use client";

import { useEffect, useRef } from "react";

import { heatColor } from "@/lib/heat";

export type BallMode = "solo" | "split" | "reject" | "race" | "merge";

export interface BallStage {
  mode: BallMode;
  heat: number;
  /** Center as a fraction of the screen, radius as a fraction of its smaller side. */
  x: number;
  y: number;
  r: number;
}

const POINTS = 40;
const KIDS = 6;
const LOSERS = new Set([1, 3, 4]);
const WINNER = 2;
const TAU = Math.PI * 2;

/** The soft glass ball behind the landing page. Drag it, or press it. */
export function Ball({ stage, onPress }: { stage: BallStage; onPress: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef(stage);
  const redrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    stageRef.current = stage;
    redrawRef.current();
  }, [stage]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const handle = handleRef.current!;
    const ctx = canvas.getContext("2d")!;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const offset = new Float32Array(POINTS);
    const speed = new Float32Array(POINTS);
    const kids = Array.from({ length: KIDS }, () => ({ d: 0, vd: 0, r: 0, a: 0, h: 0 }));
    const ball = { x: 0, y: 0, vx: 0, vy: 0, r: 0, heat: stageRef.current.heat };
    let width = 0;
    let height = 0;
    let clock = 0;
    let frame = 0;
    let pointer: { x: number; y: number } | null = null;
    let drag: { x: number; y: number; moved: boolean } | null = null;

    const radius = () => Math.min(width, height) * stageRef.current.r;

    function orbit() {
      return radius() + Math.min(width, height) * 0.13;
    }

    function kidTarget(i: number) {
      const { mode, heat } = stageRef.current;
      const size = radius() * 0.27;
      const lost = LOSERS.has(i);
      switch (mode) {
        case "split":
          return { d: orbit(), r: size, a: 1, h: heat };
        case "reject":
          return lost ? { d: orbit() * 1.35, r: 0, a: 0, h: 0 } : { d: orbit(), r: size, a: 1, h: heat };
        case "race":
          return lost
            ? { d: orbit() * 1.35, r: 0, a: 0, h: 0 }
            : { d: orbit(), r: size * (i === WINNER ? 1.5 : 0.75), a: 1, h: i === WINNER ? 1 : 0.4 };
        case "merge":
          return { d: 0, r: 0, a: i === WINNER ? 1 : 0, h: 1 };
        default:
          return { d: 0, r: 0, a: 0, h: heat };
      }
    }

    function resize() {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!ball.r) settle();
      if (calm.matches) settle();
    }

    /** Jump straight to the final picture (first frame, or reduced motion). */
    function settle() {
      const s = stageRef.current;
      Object.assign(ball, { x: s.x * width, y: s.y * height, vx: 0, vy: 0, r: radius(), heat: s.heat });
      kids.forEach((kid, i) => Object.assign(kid, kidTarget(i), { vd: 0 }));
      offset.fill(0);
      draw();
    }

    function step() {
      const s = stageRef.current;
      clock += 1 / 60;
      const free = drag?.moved && pointer;
      const tx = free ? pointer!.x : s.x * width;
      const ty = free ? pointer!.y : s.y * height + Math.sin(clock * 1.2) * 7;
      ball.vx = (ball.vx + (tx - ball.x) * 0.03) * 0.85;
      ball.vy = (ball.vy + (ty - ball.y) * 0.03) * 0.85;
      ball.x += ball.vx;
      ball.y += ball.vy;
      ball.r += (radius() - ball.r) * 0.08;
      ball.heat += (s.heat - ball.heat) * 0.04;

      const reach = ball.r * 0.7;
      for (let i = 0; i < POINTS; i++) {
        const cx = Math.cos((i / POINTS) * TAU);
        const cy = Math.sin((i / POINTS) * TAU);
        const next = offset[(i + 1) % POINTS];
        const prev = offset[(i + POINTS - 1) % POINTS];
        let force = -offset[i] * 0.06 + (next + prev - 2 * offset[i]) * 0.22;
        force -= (cx * ball.vx + cy * ball.vy) * 0.1;
        if (pointer && !free) {
          const gap = Math.hypot(ball.x + cx * ball.r - pointer.x, ball.y + cy * ball.r - pointer.y);
          if (gap < reach) force -= (reach - gap) * (drag ? 0.075 : 0.035);
        }
        speed[i] = (speed[i] + force) * 0.9;
      }
      const limit = ball.r * 0.42;
      for (let i = 0; i < POINTS; i++) {
        offset[i] = Math.max(-limit, Math.min(limit, offset[i] + speed[i]));
      }
      kids.forEach((kid, i) => {
        const target = kidTarget(i);
        kid.vd = (kid.vd + (target.d - kid.d) * 0.05) * 0.8;
        kid.d += kid.vd;
        kid.r += (target.r - kid.r) * 0.1;
        kid.a += (target.a - kid.a) * 0.08;
        kid.h += (target.h - kid.h) * 0.08;
      });
    }

    function outline(cx: number, cy: number, r: number, soft: boolean) {
      ctx.beginPath();
      if (!soft) return ctx.arc(cx, cy, r, 0, TAU);
      const at = (i: number) => {
        const k = r + offset[i % POINTS];
        const angle = ((i % POINTS) / POINTS) * TAU;
        return [cx + Math.cos(angle) * k, cy + Math.sin(angle) * k];
      };
      for (let i = 0; i <= POINTS; i++) {
        const [ax, ay] = at(i);
        const [bx, by] = at(i + 1);
        if (i === 0) ctx.moveTo((ax + bx) / 2, (ay + by) / 2);
        else ctx.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
      }
      ctx.closePath();
    }

    function glass(cx: number, cy: number, r: number, heat: number, alpha: number, soft: boolean) {
      if (r < 0.5 || alpha < 0.01) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      outline(cx, cy, r, soft);
      const fill = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.04, cx, cy, r * 1.25);
      fill.addColorStop(0, heatColor(heat, 1, 85));
      fill.addColorStop(0.45, heatColor(heat, 0.96));
      fill.addColorStop(0.85, heatColor(heat, 0.8, -60));
      fill.addColorStop(1, heatColor(heat, 0.9, 10));
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = Math.max(1, r * 0.012);
      ctx.strokeStyle = "rgba(255,255,255,.5)";
      ctx.stroke();
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.34, cy - r * 0.52, r * 0.33, r * 0.15, -0.55, 0, TAU);
      ctx.fillStyle = "rgba(255,255,255,.6)";
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + r * 0.3, cy + r * 0.72, r * 0.42, r * 0.12, -0.35, 0, TAU);
      ctx.fillStyle = "rgba(255,255,255,.16)";
      ctx.fill();
      ctx.restore();
    }

    function draw() {
      ctx.clearRect(0, 0, width, height);
      const spin = calm.matches ? 0 : clock * 0.12;
      const placed = kids.map((kid, i) => {
        const angle = (i / KIDS) * TAU - 0.5 + spin;
        return { ...kid, x: ball.x + Math.cos(angle) * kid.d, y: ball.y + Math.sin(angle) * kid.d };
      });
      for (const kid of placed) {
        if (kid.a < 0.02) continue;
        ctx.beginPath();
        ctx.moveTo(ball.x, ball.y);
        ctx.lineTo(kid.x, kid.y);
        ctx.strokeStyle = `rgba(214,236,242,${0.35 * kid.a})`;
        ctx.stroke();
      }
      glass(ball.x, ball.y, ball.r, ball.heat, 1, true);
      for (const kid of placed) glass(kid.x, kid.y, kid.r, kid.h, kid.a, false);
      const size = ball.r * 2;
      handle.style.width = handle.style.height = `${size}px`;
      handle.style.transform = `translate(${ball.x - ball.r}px,${ball.y - ball.r}px)`;
    }

    let last = 0;
    let behind = 0;
    let slow = 0;
    function loop(now: number) {
      const delta = Math.min(50, now - last);
      last = now;
      behind += delta;
      // Turn the blur off when the device cannot keep up for about two seconds.
      slow = delta > 34 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 60) document.documentElement.dataset.lite = "";
      while (behind >= 16.6) {
        step();
        behind -= 16.6;
      }
      draw();
      frame = requestAnimationFrame(loop);
    }
    function start() {
      cancelAnimationFrame(frame);
      if (calm.matches) return settle();
      if (document.hidden) return;
      frame = requestAnimationFrame((now) => {
        last = now;
        loop(now);
      });
    }
    redrawRef.current = () => {
      if (calm.matches) settle();
    };

    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) drag.moved = true;
    };
    const onDown = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      drag = { x: e.clientX, y: e.clientY, moved: false };
      handle.setPointerCapture(e.pointerId);
    };
    let wasDrag = false;
    const onUp = (e: PointerEvent) => {
      wasDrag = !!drag?.moved;
      drag = null;
      if (e.pointerType !== "mouse") pointer = null;
    };
    const onClick = (e: MouseEvent) => {
      if (wasDrag && e.detail) e.stopImmediatePropagation(); // a drag is not a press
      wasDrag = false;
    };
    const onLeave = () => {
      if (!drag) pointer = null;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    start();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("visibilitychange", start);
    calm.addEventListener("change", start);
    handle.addEventListener("pointerdown", onDown);
    handle.addEventListener("click", onClick, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", start);
      calm.removeEventListener("change", start);
      handle.removeEventListener("pointerdown", onDown);
      handle.removeEventListener("click", onClick, true);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-0">
      <canvas ref={canvasRef} aria-hidden className="size-full" />
      <button
        ref={handleRef}
        type="button"
        onClick={onPress}
        aria-label="Evolve the ball"
        className="absolute left-0 top-0 cursor-grab touch-none rounded-full active:cursor-grabbing"
      />
    </div>
  );
}
