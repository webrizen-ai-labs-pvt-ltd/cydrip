// GLSL for the landing scene.

const NOISE = /* glsl */ `
  float hash(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 x){
    vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a*noise(p); p *= 2.02; a *= 0.5; } return s; }
`;

export const auraVertex = /* glsl */ `void main(){ gl_Position = vec4(position.xy, 0.999, 1.0); }`;

/** Three moods blended by scroll: iridescent aura, blue light streaks, ember vortex. */
export const auraFragment = /* glsl */ `
  uniform float uTime, uAura, uVortex, uStreak; uniform vec2 uRes, uCenter;
  uniform vec2 uPtr; uniform float uPtrOn, uHeat;
  ${NOISE}
  vec3 iri(float t){ return 0.5 + 0.5*cos(6.28318*(vec3(0.0, 0.33, 0.67) + t)); }
  void main(){
    vec2 uv = (gl_FragCoord.xy - 0.5*uRes)/uRes.y - uCenter;
    float r = length(uv); float a = atan(uv.y, uv.x);
    float t = uTime;

    // Iridescent aura: a warped, breathing blob of light.
    float n  = fbm(vec3(uv*2.0, t*0.07));
    float n2 = fbm(vec3(uv*2.6 + n*1.6, t*0.11 + 7.0));
    float blob = smoothstep(0.62, 0.05, r + (n2 - 0.5)*0.42);
    vec3 pal = iri(n2*1.1 + sin(a)*0.12 + cos(a*2.0)*0.05 + t*0.025);
    pal = mix(vec3(0.08, 0.25, 1.0), pal, 0.65);
    pal.g *= 0.5; // keep it blue, violet and ember, never murky green
    vec3 auraCol = pal*blob*0.32 + vec3(0.1, 0.25, 1.0)*exp(-r*r*5.0)*0.06;

    // Ember vortex: spiral bands caught in a ring.
    float sw = a + 3.2*log(r + 0.04) - t*0.7;
    float bands = pow(0.5 + 0.5*sin(sw*3.0 + n*5.0), 4.0);
    float ringBody = exp(-pow((r - 0.30 - (n - 0.5)*0.06)/0.11, 2.0));
    float rim = exp(-pow((r - 0.30)/0.018, 2.0));
    vec3 vort = vec3(1.0, 0.32, 0.06)*bands*ringBody*0.75 + vec3(1.0, 0.62, 0.3)*rim*0.3*bands
              + vec3(0.55, 0.12, 0.02)*exp(-r*r*6.0)*0.08;

    // Light streaks: tall shimmering columns of blue.
    float cols = 46.0;
    float cx = floor((uv.x + 2.0)*cols); float h = fract(sin(cx*91.7)*437.53);
    float sx = smoothstep(0.5, 0.0, abs(fract((uv.x + 2.0)*cols) - 0.5));
    float sy = noise(vec3(cx, uv.y*2.4 - t*(0.5 + h*0.9), h*10.0));
    float streak = sx*pow(sy, 5.0)*step(0.35, h)*smoothstep(0.75, 0.05, abs(uv.x))*smoothstep(0.6, 0.0, abs(uv.y)*0.7);
    vec3 strCol = vec3(0.22, 0.48, 1.0)*streak*1.1;

    vec3 c = auraCol*uAura + vort*uVortex + strCol*uStreak;
    c *= smoothstep(1.5, 0.15, length(uv*vec2(0.8, 1.0)));

    // A soft light follows the pointer, warming from blue toward white as it moves faster.
    vec2 sp = (gl_FragCoord.xy - 0.5*uRes)/uRes.y;
    float dp = length(sp - uPtr);
    vec3 lamp = mix(vec3(0.15, 0.35, 1.0), vec3(0.55, 0.65, 1.0), uHeat);
    c += lamp*exp(-dp*dp*22.0)*(0.06 + uHeat*0.07)*uPtrOn;

    float grain = (hash(vec3(gl_FragCoord.xy, t)) - 0.5)*0.02;
    gl_FragColor = vec4(c + grain, 1.0);
  }
`;

export const linkVertex = /* glsl */ `
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  void main(){
    vec4 mv = modelViewMatrix*vec4(position, 1.0);
    vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position;
    gl_Position = projectionMatrix*mv;
  }
`;

/** A glowing tube: hot core where it faces you, a bright rim, and molten veins running along it. */
export const linkFragment = /* glsl */ `
  uniform float uTime, uGlow, uSeed; uniform vec3 uColor;
  varying vec3 vN; varying vec3 vV; varying vec3 vP;
  ${NOISE}
  void main(){
    vec3 N = normalize(vN), V = normalize(vV);
    float facing = abs(dot(N, V));
    float rim = pow(1.0 - facing, 2.0);
    vec3 p = vP*6.0 + vec3(uSeed, uSeed*0.7, uTime*0.35);
    float n = fbm(p + fbm(p*0.5 + uTime*0.08)*1.3);
    float vein = pow(smoothstep(0.7, 1.0, 1.0 - abs(n*2.0 - 1.0)), 2.0);
    vec3 col = uColor*(0.22 + 0.5*facing)*uGlow
      + uColor*rim*1.6
      + uColor*vein*1.8*uGlow
      + vec3(1.0)*pow(vein, 3.0)*0.9*uGlow
      + vec3(1.0)*pow(facing, 6.0)*0.35*uGlow;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const roadVertex = /* glsl */ `
  varying vec3 vW;
  void main(){ vec4 w = modelMatrix*vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }
`;

/** Grid floor sliding toward you, with the blue lane down the middle. */
export const roadFragment = /* glsl */ `
  uniform float uTime, uOpacity; varying vec3 vW;
  void main(){
    vec2 g = vec2(vW.x, vW.z + uTime*6.0)*0.9;
    vec2 d = abs(fract(g - 0.5) - 0.5)/fwidth(g);
    float line = 1.0 - min(min(d.x, d.y), 1.0);
    float fade = exp(-abs(vW.z + 6.0)*0.07)*smoothstep(-34.0, -8.0, vW.z);
    float lane = exp(-abs(vW.x)*6.0);
    vec3 c = vec3(0.17, 0.2, 0.27)*line*fade*0.8 + vec3(0.24, 0.55, 1.0)*lane*fade*0.9;
    gl_FragColor = vec4(c*uOpacity, 1.0);
  }
`;

/**
 * Sparks as motion-blurred streaks: each is a quad stretched in screen space from where the spark was a
 * moment ago to where it is now, so fast sparks draw long thin lines and slow ones short dashes.
 */
export const streakVertex = /* glsl */ `
  attribute vec3 iPos; attribute vec3 iVel; attribute float iT; attribute float iSize; attribute float iHeat;
  uniform vec2 uRes; uniform float uStreak, uDpr;
  varying vec2 vC; varying float vT; varying float vHeat;
  void main(){
    vC = position.xy; vT = iT; vHeat = iHeat;
    if (iT <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 head = projectionMatrix*viewMatrix*vec4(iPos, 1.0);
    vec4 tail = projectionMatrix*viewMatrix*vec4(iPos - iVel*uStreak, 1.0);
    float aspect = uRes.x/uRes.y;
    vec2 dir = (head.xy/head.w - tail.xy/tail.w)*vec2(aspect, 1.0);
    float len = length(dir);
    vec2 d = len > 1e-5 ? dir/len : vec2(1.0, 0.0);
    vec2 side = vec2(-d.y, d.x)/vec2(aspect, 1.0);
    vec2 fwd = d/vec2(aspect, 1.0);
    float w = iSize*uDpr*(0.45 + 0.55*iT)/uRes.y*2.0;
    vec4 p = mix(tail, head, position.x);
    p.xy += side*position.y*w*p.w + fwd*(position.x*2.0 - 1.0)*w*p.w;
    gl_Position = p;
  }
`;

/** Hot metal cools: white, then yellow, orange and finally a dull red before it goes out. */
export const streakFragment = /* glsl */ `
  varying vec2 vC; varying float vT; varying float vHeat;
  vec3 blackbody(float t){
    return vec3(1.0, clamp(t*1.25 - 0.08, 0.0, 1.0)*0.95 + 0.05*t, clamp(t*2.2 - 1.2, 0.0, 1.0));
  }
  void main(){
    float across = 1.0 - abs(vC.y);
    across *= across;
    float along = mix(0.12, 1.0, clamp(vC.x, 0.0, 1.0));
    float temp = clamp(vT*vHeat*1.2, 0.0, 1.0);
    vec3 col = blackbody(temp)*(0.5 + 3.5*temp*temp);
    float a = across*along*smoothstep(0.0, 0.12, vT);
    gl_FragColor = vec4(col*a, 1.0);
  }
`;

/** A lens flare billboard, sized in pixels: wider than tall, to fit the anamorphic streak. */
export const flareVertex = /* glsl */ `
  attribute vec3 fPos; attribute float fT; attribute float fSize; attribute float fPower; attribute vec3 fTint;
  uniform vec2 uRes; uniform float uDpr;
  varying vec2 vC; varying float vT; varying float vPower; varying vec3 vTint;
  void main(){
    vC = position.xy; vT = fT; vPower = fPower; vTint = fTint;
    if (fT <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec4 p = projectionMatrix*viewMatrix*vec4(fPos, 1.0);
    vec2 px = vec2(fSize*3.0, fSize)*uDpr*(0.6 + 0.4*fT);
    p.xy += position.xy*px/uRes*2.0*p.w;
    gl_Position = p;
  }
`;

export const flareFragment = /* glsl */ `
  varying vec2 vC; varying float vT; varying float vPower; varying vec3 vTint;
  void main(){
    vec2 q = vec2(vC.x*3.0, vC.y);
    float r2 = dot(q, q);
    float core = exp(-r2*55.0);
    float glow = exp(-r2*7.0);
    float streak = exp(-abs(vC.y)*70.0)*exp(-abs(vC.x)*3.2);
    float spike = exp(-abs(q.x)*90.0)*exp(-abs(vC.y)*4.0);
    float e = vT*vT;
    vec3 col = vec3(1.0)*core*4.0 + vTint*glow*0.9 + mix(vTint, vec3(0.65, 0.8, 1.0), 0.6)*streak*1.8 + vec3(1.0)*spike*0.6;
    gl_FragColor = vec4(col*e*vPower, 1.0);
  }
`;

/**
 * A shockwave as a post effect: the picture bends outward along an expanding ring, as air does around a
 * blast, with a little colour fringing at the front of the wave.
 */
export const shockFragment = /* glsl */ `
  uniform vec2 uCenter; uniform float uAge, uStrength, uAspect;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
    if (uStrength <= 0.001 || uAge > 1.0) { outputColor = inputColor; return; }
    vec2 d = uv - uCenter; d.x *= uAspect;
    float r = length(d);
    float front = 0.02 + uAge*(0.35 + 0.95*uStrength);
    float w = 0.03 + uAge*0.09;
    float fade = 1.0 - smoothstep(0.0, 1.0, uAge);
    float ring = exp(-pow((r - front)/w, 2.0))*fade;
    vec2 dir = r > 1e-4 ? d/r : vec2(0.0);
    dir.x /= uAspect;
    vec2 off = dir*ring*0.045*uStrength;
    vec2 ca = dir*ring*0.01*uStrength;
    vec4 c;
    c.r = texture2D(inputBuffer, uv - off + ca).r;
    c.g = texture2D(inputBuffer, uv - off).g;
    c.b = texture2D(inputBuffer, uv - off - ca).b;
    c.a = inputColor.a;
    outputColor = c;
  }
`;
