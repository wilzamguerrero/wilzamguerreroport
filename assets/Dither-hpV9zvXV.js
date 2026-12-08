import{r as g,j as N}from"./index-CD5I8Kfa.js";const q=`#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}`,D=`#version 300 es
precision highp float;
out vec4 fragColor;

uniform vec2 resolution;
uniform float time;
uniform float waveSpeed;
uniform float waveFrequency;
uniform float waveAmplitude;
uniform vec3 waveColor;
uniform vec2 mousePos;
uniform float mouseRadius;
uniform float colorNum;
uniform float pixelSize;

vec4 mod289(vec4 x) { return x - floor(x * (1.0/289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
vec2 fade(vec2 t) { return t*t*t*(t*(t*6.0-15.0)+10.0); }

float cnoise(vec2 P) {
  vec4 Pi = floor(P.xyxy) + vec4(0.0,0.0,1.0,1.0);
  vec4 Pf = fract(P.xyxy) - vec4(0.0,0.0,1.0,1.0);
  Pi = mod289(Pi);
  vec4 ix = Pi.xzxz;
  vec4 iy = Pi.yyww;
  vec4 fx = Pf.xzxz;
  vec4 fy = Pf.yyww;
  vec4 i = permute(permute(ix) + iy);
  vec4 gx = fract(i * (1.0/41.0)) * 2.0 - 1.0;
  vec4 gy = abs(gx) - 0.5;
  vec4 tx = floor(gx + 0.5);
  gx = gx - tx;
  vec2 g00 = vec2(gx.x, gy.x);
  vec2 g10 = vec2(gx.y, gy.y);
  vec2 g01 = vec2(gx.z, gy.z);
  vec2 g11 = vec2(gx.w, gy.w);
  vec4 norm = taylorInvSqrt(vec4(dot(g00,g00), dot(g01,g01), dot(g10,g10), dot(g11,g11)));
  g00 *= norm.x; g01 *= norm.y; g10 *= norm.z; g11 *= norm.w;
  float n00 = dot(g00, vec2(fx.x, fy.x));
  float n10 = dot(g10, vec2(fx.y, fy.y));
  float n01 = dot(g01, vec2(fx.z, fy.z));
  float n11 = dot(g11, vec2(fx.w, fy.w));
  vec2 fade_xy = fade(Pf.xy);
  vec2 n_x = mix(vec2(n00, n01), vec2(n10, n11), fade_xy.x);
  return 2.3 * mix(n_x.x, n_x.y, fade_xy.y);
}

const int OCTAVES = 4;
float fbm(vec2 p) {
  float value = 0.0;
  float amp = 1.0;
  float freq = waveFrequency;
  for (int i = 0; i < OCTAVES; i++) {
    value += amp * abs(cnoise(p));
    p *= freq;
    amp *= waveAmplitude;
  }
  return value;
}

float pattern(vec2 p) {
  vec2 p2 = p - time * waveSpeed;
  return fbm(p + fbm(p2));
}

const float bayerMatrix8x8[64] = float[64](
  0.0/64.0, 48.0/64.0, 12.0/64.0, 60.0/64.0,  3.0/64.0, 51.0/64.0, 15.0/64.0, 63.0/64.0,
  32.0/64.0,16.0/64.0, 44.0/64.0, 28.0/64.0, 35.0/64.0,19.0/64.0, 47.0/64.0, 31.0/64.0,
  8.0/64.0, 56.0/64.0,  4.0/64.0, 52.0/64.0, 11.0/64.0,59.0/64.0,  7.0/64.0, 55.0/64.0,
  40.0/64.0,24.0/64.0, 36.0/64.0, 20.0/64.0, 43.0/64.0,27.0/64.0, 39.0/64.0, 23.0/64.0,
  2.0/64.0, 50.0/64.0, 14.0/64.0, 62.0/64.0,  1.0/64.0,49.0/64.0, 13.0/64.0, 61.0/64.0,
  34.0/64.0,18.0/64.0, 46.0/64.0, 30.0/64.0, 33.0/64.0,17.0/64.0, 45.0/64.0, 29.0/64.0,
  10.0/64.0,58.0/64.0,  6.0/64.0, 54.0/64.0,  9.0/64.0,57.0/64.0,  5.0/64.0, 53.0/64.0,
  42.0/64.0,26.0/64.0, 38.0/64.0, 22.0/64.0, 41.0/64.0,25.0/64.0, 37.0/64.0, 21.0/64.0
);

vec3 dither(vec2 uv, vec3 color) {
  vec2 scaledCoord = floor(uv * resolution / pixelSize);
  int x = int(mod(scaledCoord.x, 8.0));
  int y = int(mod(scaledCoord.y, 8.0));
  float threshold = bayerMatrix8x8[y * 8 + x] - 0.25;
  float step = 1.0 / (colorNum - 1.0);
  color += threshold * step;
  float bias = 0.2;
  color = clamp(color - bias, 0.0, 1.0);
  return floor(color * (colorNum - 1.0) + 0.5) / (colorNum - 1.0);
}

void main() {
  vec2 fragUV = gl_FragCoord.xy / resolution.xy;

  // Pixelado (efecto retro)
  vec2 normalizedPixelSize = pixelSize / resolution;
  vec2 uvPixel = normalizedPixelSize * floor(fragUV / normalizedPixelSize);

  // Coordenadas de la onda a partir del uv pixelado
  vec2 wuv = uvPixel - 0.5;
  wuv.x *= resolution.x / resolution.y;

  float f = pattern(wuv);

  // Hueco/oscurecimiento en 'mousePos' (incondicional; si el punto está fuera de
  // pantalla el efecto vale 0). Se alimenta con el mouse o con un punto fijo.
  {
    vec2 mouseNDC = (mousePos / resolution - 0.5) * vec2(1.0, -1.0);
    mouseNDC.x *= resolution.x / resolution.y;
    float dist = length(wuv - mouseNDC);
    float effect = 1.0 - smoothstep(0.0, mouseRadius, dist);
    f -= 1.3 * effect;
  }

  vec3 col = mix(vec3(0.0), waveColor, f);
  col = dither(fragUV, col);
  fragColor = vec4(col, 1.0);
}`;function _(i,f,l){const n=i.createShader(f);return n?(i.shaderSource(n,l),i.compileShader(n),i.getShaderParameter(n,i.COMPILE_STATUS)?n:(console.error("[Dither] shader error:",i.getShaderInfoLog(n)),i.deleteShader(n),null)):null}function V({waveSpeed:i=.05,waveFrequency:f=3,waveAmplitude:l=.3,waveColor:n=[.5,.5,.5],colorNum:p=4,pixelSize:y=2,disableAnimation:h=!1,enableMouseInteraction:w=!0,mouseRadius:P=1,focusUV:S=null}){const A=g.useRef(null),R=g.useRef({waveSpeed:i,waveFrequency:f,waveAmplitude:l,waveColor:n,colorNum:p,pixelSize:y,disableAnimation:h,enableMouseInteraction:w,mouseRadius:P,focusUV:S});return R.current={waveSpeed:i,waveFrequency:f,waveAmplitude:l,waveColor:n,colorNum:p,pixelSize:y,disableAnimation:h,enableMouseInteraction:w,mouseRadius:P,focusUV:S},g.useEffect(()=>{const t=A.current;if(!t)return;const e=t.getContext("webgl2",{antialias:!0,premultipliedAlpha:!1});if(!e){console.warn("[Dither] WebGL2 no disponible");return}const m=_(e,e.VERTEX_SHADER,q),v=_(e,e.FRAGMENT_SHADER,D);if(!m||!v)return;const r=e.createProgram();if(e.attachShader(r,m),e.attachShader(r,v),e.linkProgram(r),!e.getProgramParameter(r,e.LINK_STATUS)){console.error("[Dither] link error:",e.getProgramInfoLog(r));return}e.useProgram(r);const z=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,z),e.bufferData(e.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),e.STATIC_DRAW);const C=e.getAttribLocation(r,"position");e.enableVertexAttribArray(C),e.vertexAttribPointer(C,2,e.FLOAT,!1,0,0);const a={resolution:e.getUniformLocation(r,"resolution"),time:e.getUniformLocation(r,"time"),waveSpeed:e.getUniformLocation(r,"waveSpeed"),waveFrequency:e.getUniformLocation(r,"waveFrequency"),waveAmplitude:e.getUniformLocation(r,"waveAmplitude"),waveColor:e.getUniformLocation(r,"waveColor"),mousePos:e.getUniformLocation(r,"mousePos"),mouseRadius:e.getUniformLocation(r,"mouseRadius"),colorNum:e.getUniformLocation(r,"colorNum"),pixelSize:e.getUniformLocation(r,"pixelSize")},s={x:0,y:0},u=Math.min(window.devicePixelRatio||1,2),b=()=>{const o=Math.max(1,Math.floor(t.clientWidth*u)),c=Math.max(1,Math.floor(t.clientHeight*u));(t.width!==o||t.height!==c)&&(t.width=o,t.height=c),e.viewport(0,0,t.width,t.height)};b();const L=new ResizeObserver(b);L.observe(t);const U=o=>{const c=t.getBoundingClientRect();s.x=(o.clientX-c.left)*u,s.y=(o.clientY-c.top)*u};t.addEventListener("pointermove",U);const T=performance.now();let d=0,E=0;const F=()=>{const o=R.current;o.disableAnimation||(E=(performance.now()-T)/1e3),e.uniform2f(a.resolution,t.width,t.height),e.uniform1f(a.time,E),e.uniform1f(a.waveSpeed,o.waveSpeed),e.uniform1f(a.waveFrequency,o.waveFrequency),e.uniform1f(a.waveAmplitude,o.waveAmplitude),e.uniform3f(a.waveColor,o.waveColor[0],o.waveColor[1],o.waveColor[2]);let c=-1e6,x=-1e6;o.focusUV?(c=o.focusUV[0]*t.width,x=o.focusUV[1]*t.height):o.enableMouseInteraction&&(c=s.x,x=s.y),e.uniform2f(a.mousePos,c,x),e.uniform1f(a.mouseRadius,o.mouseRadius),e.uniform1f(a.colorNum,o.colorNum),e.uniform1f(a.pixelSize,o.pixelSize),e.drawArrays(e.TRIANGLE_STRIP,0,4),d=requestAnimationFrame(F)};return d=requestAnimationFrame(F),()=>{cancelAnimationFrame(d),L.disconnect(),t.removeEventListener("pointermove",U),e.deleteProgram(r),e.deleteShader(m),e.deleteShader(v),e.deleteBuffer(z)}},[]),N.jsx("canvas",{ref:A,style:{width:"100%",height:"100%",display:"block"}})}export{V as default};
