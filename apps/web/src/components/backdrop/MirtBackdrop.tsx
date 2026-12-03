import { useEffect, useRef } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import {
  BACKDROP_STYLES,
  type BackdropStyleName,
  FRAGMENT_SHADER,
  VERTEX_SHADER,
} from "./backdropShader";

export type BackdropEmphasis = "hero" | "ambient";

/** Where the hero headline and composer sit, as fractions of the chat column. */
const HERO_SAFE_RECT = [0.17, 0.2, 0.83, 0.66] as const;
const NO_SAFE_RECT = [2, 2, 2, 2] as const;
const STRENGTH = { subtle: 0.72, rich: 1 } as const;
const MOTION_FRAME_MS = 1000 / 30;
/** Matches the CSS that hides the backdrop, so a hidden field never holds a WebGL context. */
const HIDE_QUERY =
  "(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)";

interface RenderInput {
  readonly style: BackdropStyleName;
  readonly emphasis: BackdropEmphasis;
  readonly strength: number;
  readonly animate: boolean;
}

/**
 * The luminous field behind the chat column: drawn once per size, theme or setting change, and
 * only animated when the user turns motion on (and the OS allows it). Falls back to a static CSS
 * gradient when WebGL is unavailable or its context is lost.
 */
export function MirtBackdrop({ emphasis }: { readonly emphasis: BackdropEmphasis }) {
  const style = useClientSettings((settings) => settings.backdrop);
  const intensity = useClientSettings((settings) => settings.backdropIntensity);
  const motion = useClientSettings((settings) => settings.backdropMotion);
  const hidden = useMediaQuery(HIDE_QUERY);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<RenderInput | null>(null);
  const backdropRef = useRef<ReturnType<typeof startBackdrop> | null>(null);
  const mounted = style !== "off" && !hidden;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the WebGL context, observers and frame loop for the mounted canvas
  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!mounted || !host || !canvas) return;
    const backdrop = startBackdrop(host, canvas, () => inputRef.current);
    backdropRef.current = backdrop;
    return () => {
      backdropRef.current = null;
      backdrop.dispose();
    };
  }, [mounted]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes settings into the running WebGL scene without rebuilding it
  useEffect(() => {
    if (style === "off") return;
    inputRef.current = {
      style,
      emphasis,
      strength: STRENGTH[intensity],
      animate: motion && !reducedMotion,
    };
    backdropRef.current?.restart();
  }, [style, emphasis, intensity, motion, reducedMotion]);

  if (!mounted) return null;
  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-mirt-backdrop={style}
      data-emphasis={emphasis}
      className={cn("mirt-backdrop pointer-events-none absolute inset-0 -z-10 overflow-hidden")}
    >
      <canvas ref={canvasRef} className="size-full" />
    </div>
  );
}

function startBackdrop(
  host: HTMLDivElement,
  canvas: HTMLCanvasElement,
  readInput: () => RenderInput | null,
) {
  let renderer = createRenderer(canvas);
  let frame = 0;
  let lastDraw = 0;
  const startedAt = performance.now();
  const showFallback = (fallback: boolean) => {
    if (fallback) host.dataset.fallback = "true";
    else delete host.dataset.fallback;
  };
  showFallback(!renderer);

  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    if (now - lastDraw < MOTION_FRAME_MS) return;
    renderer?.draw((now - startedAt) / 1000);
    lastDraw = now;
  };
  // Measures layout and theme once per change; the motion loop only advances time.
  const restart = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const input = readInput();
    if (!renderer || !input) return;
    renderer.configure(input);
    renderer.draw(input.animate ? (performance.now() - startedAt) / 1000 : 0);
    if (input.animate && document.visibilityState === "visible") {
      frame = requestAnimationFrame(loop);
    }
  };
  const onContextLost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    renderer = null;
    showFallback(true);
  };
  const onContextRestored = () => {
    renderer = createRenderer(canvas);
    showFallback(!renderer);
    restart();
  };

  const stopResize = observeResize(host, restart);
  const theme = new MutationObserver(restart);
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style", "data-theme-id"],
  });
  document.addEventListener("visibilitychange", restart);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  restart();

  return {
    restart,
    dispose() {
      cancelAnimationFrame(frame);
      stopResize();
      theme.disconnect();
      document.removeEventListener("visibilitychange", restart);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      renderer?.dispose();
    },
  };
}

function readCanvasColor(probe: CanvasRenderingContext2D, color: string): [number, number, number] {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = probe.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: false,
  });
  if (!gl || gl.isContextLost()) return null;
  const program = linkProgram(gl);
  if (!program) return null;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    res: uniform("uRes"),
    time: uniform("uTime"),
    style: uniform("uStyle"),
    dark: uniform("uDark"),
    strength: uniform("uStrength"),
    ambient: uniform("uAmbient"),
    pixelRatio: uniform("uPixelRatio"),
    base: uniform("uBase"),
    safe: uniform("uSafe"),
  };
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

  return {
    /** Everything but time: size, theme and settings. Called on change, never per frame. */
    configure(input: RenderInput) {
      // Static frames render at full density so the grain stays crisp; motion trades it for speed.
      const density = Math.min(window.devicePixelRatio || 1, 2) * (input.animate ? 0.5 : 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * density));
      const height = Math.max(1, Math.round(canvas.clientHeight * density));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      const background = getComputedStyle(document.documentElement)
        .getPropertyValue("--background")
        .trim();
      const base = probe ? readCanvasColor(probe, background || "#000") : ([0, 0, 0] as const);
      const safe = input.emphasis === "hero" ? HERO_SAFE_RECT : NO_SAFE_RECT;
      gl.uniform2f(u.res, width, height);
      gl.uniform1f(u.style, BACKDROP_STYLES[input.style]);
      gl.uniform1f(u.dark, document.documentElement.classList.contains("dark") ? 1 : 0);
      gl.uniform1f(u.strength, input.strength);
      gl.uniform1f(u.ambient, input.emphasis === "ambient" ? 1 : 0);
      gl.uniform1f(u.pixelRatio, density);
      gl.uniform3f(u.base, base[0], base[1], base[2]);
      gl.uniform4f(u.safe, safe[0], safe[1], safe[2], safe[3]);
    },
    draw(seconds: number) {
      gl.uniform1f(u.time, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      // No loseContext: the canvas outlives a settings change and would hand back the lost context.
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

function linkProgram(gl: WebGLRenderingContext) {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };
  const vertex = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = vertex && fragment ? gl.createProgram() : null;
  if (program && vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (!program) return null;
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}
