/**
 * The Mirt backdrop: one fragment shader drawing a red, orange and magenta ribbon (or aurora, or
 * a halftone dissolve) with grain. Text safety lives here: inside `uSafe`, along the header strip,
 * and everywhere when `uAmbient` is set, luminance is pulled toward the canvas so muted text keeps
 * 4.5:1 (docs/DESIGN.md, Text safety).
 */

export const BACKDROP_STYLES = { ribbon: 0, aurora: 1, halftone: 2 } as const;
export type BackdropStyleName = keyof typeof BACKDROP_STYLES;

export const VERTEX_SHADER = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const FRAGMENT_SHADER = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uStyle;
uniform float uDark;
uniform float uStrength;
uniform float uAmbient;
uniform float uPixelRatio;
uniform vec3 uBase;
uniform vec4 uSafe;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
// The exact sRGB transfer, so the guard below measures luminance the way WCAG does.
vec3 toLinear(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float luminance(vec3 linear) { return dot(linear, vec3(0.2126, 0.7152, 0.0722)); }

// The ribbon's center line rises from the bottom left to the top right, under the hero text.
float ribbonCenter(float x, float t) {
  float c = 0.9 - 0.16 * x - 0.58 * pow(x, 3.2);
  c += 0.1 * (fbm(vec2(x * 2.2, 1.7) + t * 0.04) - 0.5);
  c += 0.018 * sin(x * 6.5 + t * 0.35);
  return c;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = vec2(frag.x / uRes.x, 1.0 - frag.y / uRes.y);
  float aspect = uRes.x / uRes.y;
  float t = uTime;

  // Warp x a little so the band flows instead of following a clean curve.
  float x = uv.x + 0.06 * (fbm(vec2(uv.y * 2.0, t * 0.03) + 7.3) - 0.5);
  float c = ribbonCenter(x, t);
  float slope = (-0.16 - 0.58 * 3.2 * pow(max(x, 0.0001), 2.2)) / aspect;
  float d = (uv.y - c) / sqrt(1.0 + slope * slope);
  float thick = 0.06 + 0.07 * fbm(vec2(x * 2.6, 4.0 + t * 0.02)) + 0.05 * smoothstep(0.6, 1.0, x);

  float core = exp(-pow(d / thick, 2.0));
  float halo = exp(-pow(d / (thick * 3.4), 2.0));
  float hot = exp(-pow((d + thick * 0.18) / (thick * 0.32), 2.0));
  float fibers = 0.5 + 0.5 * sin(d / thick * 10.0 + fbm(vec2(x * 5.0, d * 8.0)) * 7.0);
  core *= 0.82 + 0.18 * fibers;
  // A second, fainter strand above the first.
  float d2 = (uv.y - (c - thick * 2.6 - 0.03 * sin(x * 4.0 + 1.3))) / sqrt(1.0 + slope * slope);
  float strand = exp(-pow(d2 / (thick * 0.45), 2.0)) * 0.45;

  float field = core;
  float edge = halo;
  float spark = hot;
  if (uStyle > 0.5 && uStyle < 1.5) {
    // Aurora: three soft lights, no hard band.
    vec2 p = vec2(uv.x * aspect, uv.y);
    vec2 w = vec2(fbm(p * 1.4 + t * 0.02), fbm(p * 1.4 + 5.2 - t * 0.02)) - 0.5;
    vec2 q = p + w * 0.3;
    // A warm sun rising from the bottom right, a magenta veil top left, black in between.
    float a = exp(-pow(length((q - vec2(0.9 * aspect, 1.06)) / vec2(0.78, 0.5)), 2.0));
    float b = exp(-pow(length((q - vec2(0.04 * aspect, -0.06)) / vec2(0.42, 0.3)), 2.0));
    float m = exp(-pow(length((q - vec2(0.42 * aspect, 1.12)) / vec2(0.36, 0.2)), 2.0));
    float veil = 0.9 + 0.1 * sin(q.x * 9.0 + fbm(q * 2.0) * 5.0);
    field = clamp((a * 1.0 + b * 0.7 + m * 0.6) * veil, 0.0, 1.0);
    edge = clamp(a + b + m, 0.0, 1.0) * 0.6;
    spark = pow(a, 4.0) * 0.6;
    strand = 0.0;
  }
  field *= uStrength;
  edge *= uStrength;
  spark *= uStrength;
  strand *= uStrength;

  vec3 red = vec3(0.831, 0.141, 0.094);
  float hue = fbm(vec2(uv.x * 1.8, 9.0 + t * 0.02));

  vec3 col;
  if (uDark > 0.5) {
    // Carbon: the ribbon is light, not paint. Colors add onto the canvas, so the halo reads as a
    // violet haze, the body as hot pink to red, and the core burns orange to peach-white.
    vec3 haze = vec3(0.32, 0.04, 0.40);
    vec3 hotPink = vec3(0.95, 0.12, 0.48);
    vec3 signal = vec3(0.92, 0.13, 0.07);
    vec3 ember = vec3(1.0, 0.42, 0.10);
    vec3 peach = vec3(1.0, 0.86, 0.72);
    vec3 body = mix(hotPink, signal, smoothstep(0.08, 0.55, field + hue * 0.28));
    body = mix(body, ember, smoothstep(0.55, 0.95, field) * smoothstep(0.25, 0.75, hue + 0.15));
    vec3 light = haze * edge * 0.5 + body * field * 1.05 + peach * clamp(spark, 0.0, 1.0) * 0.85;
    light += mix(ember, peach, 0.35) * strand * 0.75;
    col = uBase + light;
    // Roll off highlights instead of clipping them flat.
    col = col - max(col - 0.82, 0.0) * 0.55;
  } else {
    // Paper: watercolor tints around a lighter, glowing core.
    vec3 blush = vec3(0.97, 0.78, 0.83);
    vec3 coral = vec3(0.98, 0.45, 0.35);
    col = mix(uBase, blush, edge * 0.45);
    vec3 band = mix(vec3(0.9, 0.28, 0.5), red, smoothstep(0.2, 0.6, field + hue * 0.3));
    band = mix(band, coral, smoothstep(0.55, 0.95, field) * smoothstep(0.3, 0.7, hue + 0.2));
    band = mix(band, vec3(1.0, 0.95, 0.9), clamp(spark, 0.0, 1.0) * 0.75);
    col = mix(col, band, clamp(field, 0.0, 1.0) * 0.9);
    col = mix(col, coral, strand * 0.6);
  }

  if (uStyle > 1.5) {
    // Halftone: the ribbon through a 30° dot screen, solid only in the core.
    float cell = 7.0 * uPixelRatio;
    mat2 rot = mat2(0.866, 0.5, -0.5, 0.866);
    vec2 g = rot * frag / cell;
    float dist = length(fract(g) - 0.5);
    float ink = clamp(field + edge * 0.35, 0.0, 1.0);
    float radius = 0.56 * sqrt(ink);
    float aa = 1.2 / cell;
    float dot = smoothstep(radius + aa, radius - aa, dist);
    vec3 screened = mix(uBase, col, dot);
    col = mix(screened, col, smoothstep(0.62, 0.95, field));
  }

  // Film grain over everything, a touch stronger in the light.
  float grain = hash(frag + 17.0) - 0.5;
  col += grain * (uDark > 0.5 ? 0.05 : 0.035) * (0.55 + 0.45 * clamp(field + edge, 0.0, 1.0));

  // Keep text legible: inside the safe rectangle, under the header (its top 56 CSS px, fading
  // out by 88), and everywhere in ambient mode. Grain is already in col, so it is guarded too.
  vec2 feather = vec2(0.14, 0.12);
  float inSafe = smoothstep(uSafe.x - feather.x, uSafe.x, uv.x) * smoothstep(uSafe.z + feather.x, uSafe.z, uv.x)
               * smoothstep(uSafe.y - feather.y, uSafe.y, uv.y) * smoothstep(uSafe.w + feather.y, uSafe.w, uv.y);
  float header = smoothstep(88.0, 56.0, (uRes.y - frag.y) / uPixelRatio);
  float guard = max(max(inSafe, header), uAmbient);
  col = clamp(col, 0.0, 1.0);
  vec3 linBase = toLinear(uBase);
  vec3 lin = toLinear(col);
  float lb = luminance(linBase);
  float lc = luminance(lin);
  // Muted text (#a19d92 on carbon, #66625a on paper) keeps about 4.7:1 at these limits.
  float limit = uDark > 0.5 ? 0.032 : 0.78;
  bool beyond = uDark > 0.5 ? lc > limit && lc > lb + 0.0001 : lc < limit && lc < lb - 0.0001;
  if (beyond) {
    // Mixing in linear light moves luminance linearly, so k lands exactly on the limit.
    float k = clamp((limit - lb) / (lc - lb), 0.0, 1.0);
    col = mix(col, toSrgb(mix(linBase, lin, k)), guard);
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
