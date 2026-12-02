// The WebGL layer behind the whole page: an aura shader and seven interlocking triangular chain links
// that hang, lock into the CyDrip mark, drop onto a road, close into a loop and reassemble — driven by
// scroll. Sections with data-stage are windows onto it; solid sections scroll over it like curtains.
// The links answer the pointer: it shoves them, they clash with sparks, a flare, an electric arc and a
// shockwave, and a very fast swipe sets off a supernova (see interact.ts).
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { type BloomEffect, Effect, EffectAttribute, ToneMappingMode } from 'postprocessing';
import { type ReactNode, type RefObject, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Color,
  type InstancedMesh,
  type Mesh,
  MeshBasicMaterial,
  Object3D,
  type PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  ShaderMaterial,
  TubeGeometry,
  Uniform,
  Vector2,
  Vector3,
} from 'three';

import {
  auraFragment,
  auraVertex,
  linkFragment,
  linkVertex,
  flareFragment,
  flareVertex,
  roadFragment,
  roadVertex,
  shockFragment,
  streakFragment,
  streakVertex,
} from './glsl';
import {
  arcs,
  emitArc,
  emitFlare,
  emitSparks,
  flares,
  flash,
  kick,
  links,
  MAX_ARCS,
  MAX_FLARES,
  MAX_SPARKS,
  nova,
  NOVA_SPEED,
  pointer,
  reduceMotion,
  shake,
  shock,
  sparks,
  startShock,
  stepFlares,
  stepSparks,
  swarm,
  toAura,
} from './interact';
import { scrollTarget } from './scroll';
import { CAMERAS, COLORS, ease, STAGES, triangleShape } from './stages';

/** Smoothed scene state shared by every component; the Director updates it first each frame. */
const state = { time: 0, stage: 0, a: 1, v: 0, s: 0, sx: 0, sy: 0, px: 0, py: 0, ptx: 0, pty: 0 };

if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    state.ptx = (e.clientX / window.innerWidth - 0.5) * 2;
    state.pty = (e.clientY / window.innerHeight - 0.5) * 2;
  });
}

const roadWeight = () => Math.max(0, 1 - Math.abs(state.stage - 2) * 1.4);

function Director() {
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05);
    if (!reduceMotion) state.time += d;
    const k = 1 - Math.pow(0.002, d); // frame-rate independent easing toward the scroll target
    state.stage += (scrollTarget.stage - state.stage) * k;
    state.a += (scrollTarget.a - state.a) * k;
    state.v += (scrollTarget.v - state.v) * k;
    state.s += (scrollTarget.s - state.s) * k;
    state.sx += (scrollTarget.sx - state.sx) * k;
    state.sy += (scrollTarget.sy - state.sy) * k;
    state.px += (state.ptx - state.px) * k;
    state.py += (state.pty - state.py) * k;

    // Pointer speed falls away quickly once the mouse stops; heat follows it up fast and down slowly.
    pointer.speed *= Math.pow(0.004, d);
    const target = Math.min(1, Math.max(0, (pointer.speed - 0.8) / (NOVA_SPEED - 0.8)));
    nova.heat += (target - nova.heat) * (1 - Math.pow(target > nova.heat ? 0.0001 : 0.15, d));
    nova.age += d;
    // Moving pulls the links in quickly; stopping lets them go back out more gently.
    const moving = pointer.on && pointer.speed > 0.12;
    swarm.pull += ((moving ? 1 : 0) - swarm.pull) * (1 - Math.pow(moving ? 0.02 : 0.2, d));
    // A supernova: the flash is a burst of light, so it stays off for people who ask for less motion.
    if (!reduceMotion && pointer.on && pointer.speed > NOVA_SPEED && nova.age > 1.1) {
      nova.age = 0;
      nova.pending = true;
    }
  }, -1);
  return null;
}

function useNarrow() {
  return useThree((s) => s.size.width < 520);
}

// ---------------------------------------------------------------- aura
function Aura() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uRes: { value: new Vector2() },
          uCenter: { value: new Vector2() },
          uAura: { value: 1 },
          uVortex: { value: 0 },
          uStreak: { value: 0 },
          uPtr: { value: new Vector2() },
          uPtrOn: { value: 0 },
          uHeat: { value: 0 },
        },
        vertexShader: auraVertex,
        fragmentShader: auraFragment,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  useFrame(() => {
    const u = material.uniforms;
    u.uRes.value.set(size.width * dpr, size.height * dpr);
    u.uTime.value = state.time;
    u.uAura.value = state.a;
    u.uVortex.value = state.v;
    u.uStreak.value = state.s;
    const p = toAura(pointer.cx, pointer.cy);
    u.uPtr.value.set(p.x, p.y);
    u.uPtrOn.value += ((pointer.on ? 1 : 0) - u.uPtrOn.value) * 0.08;
    u.uHeat.value = nova.heat;
  });
  return (
    <mesh frustumCulled={false} renderOrder={-10} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

// ---------------------------------------------------------------- chain links
function Links() {
  const narrow = useNarrow();
  // A hollow triangular link: a tube swept around the rounded triangle outline.
  const geometry = useMemo(() => {
    const outline = triangleShape()
      .getSpacedPoints(90)
      .slice(0, -1)
      .map((p) => new Vector3(p.x, p.y, 0));
    return new TubeGeometry(new CatmullRomCurve3(outline, true), 180, 0.05, 14, true);
  }, []);
  const materials = useMemo(
    () =>
      COLORS.map(
        (hex, i) =>
          new ShaderMaterial({
            uniforms: {
              uTime: { value: 0 },
              uGlow: { value: 1 },
              uSeed: { value: i * 3.7 },
              uColor: { value: new Color(hex).multiplyScalar(i === 6 ? 1.5 : 1.2) },
            },
            vertexShader: linkVertex,
            fragmentShader: linkFragment,
          }),
      ),
    [],
  );
  const refs = useRef<(Mesh | null)[]>([]);
  const camera = useThree((s) => s.camera);
  const physics = useMemo(() => {
    const n = COLORS.length;
    return {
      off: Array.from({ length: n }, () => new Vector3()), // where the pointer has knocked each link to
      vel: Array.from({ length: n }, () => new Vector3()),
      base: Array.from({ length: n }, () => new Vector3()), // where the scroll stage wants it
      scale: new Float32Array(n),
      prev: Array.from({ length: n }, () => new Vector3()),
      moved: Array.from({ length: n }, () => new Vector3()),
      /** Frames drawn so far: the first few have no real velocity yet, so contacts wait. */
      frames: 0,
      pairCool: new Float32Array(n * n),
      tint: COLORS.map((c) => {
        const k = new Color(c);
        return [k.r, k.g, k.b] as [number, number, number];
      }),
      proj: new Vector3(),
      ray: new Raycaster(),
      plane: new Plane(),
      cursor: new Vector3(),
      t: new Vector3(),
      ndc: new Vector2(),
      v: new Vector3(),
      w: new Vector3(),
      q: new Quaternion(),
      z: new Vector3(0, 0, 1),
    };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const P = physics;
    const s0 = Math.min(Math.floor(state.stage), STAGES.length - 2);
    const f = state.stage - s0;
    const assembled = 1 - Math.min(Math.abs(state.stage - 1), Math.abs(state.stage - 4), 1);
    // 1 in the hero, where the links are loose bodies that bump into each other.
    const drift = Math.max(0, Math.min(1, 1 - state.stage));
    // How far they've been drawn in to swirl around the pointer.
    const gather = ease(swarm.pull) * drift;
    const fl = flash();

    // The pointer as a point in the scene, on the plane facing the camera through the middle of things.
    camera.getWorldDirection(P.v);
    P.plane.setFromNormalAndCoplanarPoint(P.v.negate(), P.w.set(0, 0, 0));
    P.ray.setFromCamera(P.ndc.set(pointer.x, pointer.y), camera);
    const aimed = pointer.on && P.ray.ray.intersectPlane(P.plane, P.cursor) !== null;

    // Where a world point lands on screen, as 0..1 UV, for the shockwave.
    const shockAt = (at: Vector3, strength: number) => {
      P.proj.copy(at).project(camera);
      startShock((P.proj.x + 1) / 2, (P.proj.y + 1) / 2, strength);
    };

    // Supernova: the air ripples out from the pointer and every link is thrown outward, hard. Nothing is
    // drawn at the pointer itself: the sparks come from the links slamming into each other.
    if (nova.pending && aimed) {
      shockAt(P.cursor, 1);
      kick(0.6);
      P.base.forEach((b, i) => {
        const d = P.w.copy(b).add(P.off[i]).sub(P.cursor);
        const dist = Math.max(d.length(), 0.25);
        P.vel[i].addScaledVector(d.normalize(), 11 / (dist + 0.35));
      });
    }
    nova.pending = false;

    // Looser springs while drifting, so a knocked link sails off and comes back slowly.
    const stiff = 26 - 17 * drift;
    const damp = 5.5 - 3.3 * drift;

    refs.current.forEach((m, i) => {
      if (!m) return;
      // Each link moves a beat after the one before it, so the formations unspool and re-form.
      const fi = ease((f - i * 0.05) / (1 - 6 * 0.05));
      const A = STAGES[s0](i, state.time, narrow);
      const B = STAGES[s0 + 1](i, state.time, narrow);
      P.base[i].lerpVectors(A.p, B.p, fi);
      P.scale[i] = A.s + (B.s - A.s) * fi;
      // In the hero, a moving pointer draws them in: they swirl tight around it, close enough to collide,
      // and the ring around them breathes so they keep knocking together.
      if (gather > 0.001) {
        const ang = (i * Math.PI * 2) / 7 + state.time * 1.4;
        const rc = (0.4 + 0.12 * Math.sin(state.time * 4.2 + i * 1.7)) * (narrow ? 1.5 : 1);
        P.t.set(P.cursor.x + Math.cos(ang) * rc, P.cursor.y + Math.sin(ang) * rc, P.cursor.z + Math.sin(ang * 2) * 0.18);
        P.base[i].lerp(P.t, gather);
        P.scale[i] *= 1 - 0.18 * gather;
      }
      m.quaternion.slerpQuaternions(A.q, B.q, fi);

      const off = P.off[i];
      const vel = P.vel[i];

      // The pointer shoves links out of its way, harder the faster it moves. It never sparks by itself.
      if (aimed) {
        const d = P.w.copy(P.base[i]).add(off).sub(P.cursor);
        const dist = d.length();
        const R = P.scale[i] + 0.25;
        // In the hero the pointer gathers them instead (above), so it doesn't also push them away there.
        if (dist < R && dist > 1e-4 && drift < 0.5) {
          const push = (1 - dist / R) ** 2 * (10 + pointer.speed * 26);
          vel.addScaledVector(d.multiplyScalar(1 / dist), push * dt);
        }
      }

      // A spring pulls each link back to where the scroll stage wants it.
      vel.addScaledVector(off, -stiff * dt).multiplyScalar(Math.exp(-damp * dt));
      off.addScaledVector(vel, dt);
      if (off.length() > 2.2) off.setLength(2.2);

      m.position.copy(P.base[i]).add(off);
      // Real velocity, base drift included, for judging how hard two links meet.
      P.moved[i].subVectors(m.position, P.prev[i]).multiplyScalar(1 / Math.max(dt, 1e-3));
      P.prev[i].copy(m.position);
      links[i].copy(m.position);

      // Knocked links tumble a little around the way they're flying.
      const speed = vel.length();
      if (speed > 0.01) {
        P.v.copy(vel).cross(P.z).normalize();
        m.quaternion.premultiply(P.q.setFromAxisAngle(P.v, -Math.min(speed * 0.16, 0.9)));
      }
      m.scale.setScalar(P.scale[i] * (1 + fl * 0.06));

      const u = materials[i].uniforms;
      u.uTime.value = state.time;
      u.uGlow.value =
        0.9 + assembled * 0.35 + Math.sin(state.time * 1.6 + i) * 0.1 + nova.heat * 0.6 + fl * 1.4 + Math.min(speed * 0.08, 0.6);
    });

    // Contacts. While drifting, two links touch when their bodies meet. In the formations the links are
    // meant to overlap (a chain's links pass through each other), so there only a knock that pushes them
    // closer than they rest counts.
    const n = refs.current.length;
    if (++P.frames < 3) return;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const pc = i * n + j;
        P.pairCool[pc] -= dt;
        const Xi = links[i];
        const Xj = links[j];
        const d = P.v.subVectors(Xi, Xj);
        const dist = d.length();
        if (dist < 1e-4) continue;
        const ri = 0.36 * P.scale[i] + 0.04;
        const rj = 0.36 * P.scale[j] + 0.04;
        const body = ri + rj;
        const rest = P.w.subVectors(P.base[i], P.base[j]).length();
        const formed = Math.min(rest, 0.72 * Math.min(P.scale[i], P.scale[j])) * 0.8;
        const contact = drift > 0.5 ? body : formed;
        if (dist >= contact) continue;
        d.multiplyScalar(1 / dist);

        // How fast they're coming together (negative when closing).
        const closing = drift > 0.5 ? P.w.subVectors(P.moved[i], P.moved[j]).dot(d) : P.w.subVectors(P.vel[i], P.vel[j]).dot(d);
        if (drift > 0.5) {
          // Solid bodies: push apart so they don't sink into each other.
          const push = (contact - dist) * 0.5;
          P.off[i].addScaledVector(d, push);
          P.off[j].addScaledVector(d, -push);
        }
        if (closing > -0.12) continue;

        // Bounce.
        const J = -closing * 0.95;
        P.vel[i].addScaledVector(d, J);
        P.vel[j].addScaledVector(d, -J);
        if (P.pairCool[pc] > 0) continue;
        P.pairCool[pc] = 0.2;

        // Where they touch: on the line between them, at the edge of each body.
        const at = P.w.copy(Xj).addScaledVector(d, (rj / body) * dist);
        const hard = Math.min(-closing, 8);
        // Sparks skid off along the contact; a flare at the point of impact; on a real knock a jolt of
        // current between the two, and on a hard one a small shockwave and a kick of the camera.
        emitSparks(at, 6 + Math.round(hard * 12), 1.3 + hard * 0.65, { normal: d, heat: 0.85 + Math.min(hard, 2) * 0.08, life: 0.55 + Math.min(hard, 3) * 0.08 });
        emitFlare(at, 36 + hard * 22, 0.7 + Math.min(hard, 4) * 0.15, [
          (P.tint[i][0] + P.tint[j][0]) / 2,
          (P.tint[i][1] + P.tint[j][1]) / 2,
          (P.tint[i][2] + P.tint[j][2]) / 2,
        ]);
        if (hard > 0.8) emitArc(i, j, 0.12 + Math.min(hard, 4) * 0.03, 0.6 + Math.min(hard, 4) * 0.15);
        if (hard > 2.5) shockAt(at, Math.min(0.45, 0.1 + hard * 0.04));
        if (hard > 1) kick(Math.min(0.45, 0.05 + hard * 0.05));
      }
    }
  });

  return (
    <>
      {materials.map((mat, i) => (
        <mesh
          key={i}
          ref={(m) => {
            refs.current[i] = m;
          }}
          geometry={geometry}
          material={mat}
        />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- road and streaks
function Road() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
        vertexShader: roadVertex,
        fragmentShader: roadFragment,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    [],
  );
  useFrame(() => {
    material.uniforms.uTime.value = state.time;
    material.uniforms.uOpacity.value = roadWeight();
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.15, -18]} material={material}>
      <planeGeometry args={[40, 60]} />
    </mesh>
  );
}

function Streaks() {
  const count = 110;
  const ref = useRef<InstancedMesh>(null);
  const { geometry, material, data } = useMemo(() => {
    const g = new PlaneGeometry(0.022, 2.2);
    g.rotateX(-Math.PI / 2);
    const m = new MeshBasicMaterial({
      color: new Color(0.45, 0.9, 3.2),
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const d = Array.from({ length: count }, () => ({
      x: (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 4),
      y: -1.1 + Math.random() * 2.6,
      z: -40 + Math.random() * 45,
      v: 14 + Math.random() * 22,
    }));
    return { geometry: g, material: m, data: d };
  }, []);
  const dummy = useMemo(() => new Object3D(), []);

  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const w = roadWeight();
    material.opacity = w * 0.9;
    mesh.visible = w > 0.01;
    if (!mesh.visible) return;
    const step = reduceMotion ? 0 : Math.min(dt, 0.05);
    data.forEach((s, i) => {
      s.z += s.v * step;
      if (s.z > 6) s.z -= 46;
      dummy.position.set(s.x, s.y, s.z);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[geometry, material, count]} frustumCulled={false} />;
}

// ---------------------------------------------------------------- impact effects
/** Sparks: one instanced quad each, stretched along its motion in the vertex shader. */
function SparkStreaks() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const { geometry, material } = useMemo(() => {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (arr: Float32Array, n: number) => new InstancedBufferAttribute(arr, n).setUsage(DynamicDrawUsage);
    g.setAttribute('iPos', attr(sparks.pos, 3));
    g.setAttribute('iVel', attr(sparks.vel, 3));
    g.setAttribute('iT', attr(sparks.t, 1));
    g.setAttribute('iSize', attr(sparks.size, 1));
    g.setAttribute('iHeat', attr(sparks.heat, 1));
    g.instanceCount = MAX_SPARKS;
    const m = new ShaderMaterial({
      uniforms: { uRes: { value: new Vector2() }, uStreak: { value: 0.045 }, uDpr: { value: 1 } },
      vertexShader: streakVertex,
      fragmentShader: streakFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    return { geometry: g, material: m };
  }, []);
  const mesh = useRef<Mesh>(null);

  useFrame((_, delta) => {
    const alive = stepSparks(Math.min(delta, 1 / 30));
    if (mesh.current) mesh.current.visible = alive;
    material.uniforms.uRes.value.set(size.width * dpr, size.height * dpr);
    material.uniforms.uDpr.value = dpr;
    if (!alive) return;
    for (const k of ['iPos', 'iVel', 'iT', 'iSize', 'iHeat']) geometry.attributes[k].needsUpdate = true;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />;
}

/** Lens flares at impacts. */
function Flares() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const { geometry, material } = useMemo(() => {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (arr: Float32Array, n: number) => new InstancedBufferAttribute(arr, n).setUsage(DynamicDrawUsage);
    g.setAttribute('fPos', attr(flares.pos, 3));
    g.setAttribute('fT', attr(flares.t, 1));
    g.setAttribute('fSize', attr(flares.size, 1));
    g.setAttribute('fPower', attr(flares.power, 1));
    g.setAttribute('fTint', attr(flares.tint, 3));
    g.instanceCount = MAX_FLARES;
    const m = new ShaderMaterial({
      uniforms: { uRes: { value: new Vector2() }, uDpr: { value: 1 } },
      vertexShader: flareVertex,
      fragmentShader: flareFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });
    return { geometry: g, material: m };
  }, []);

  useFrame((_, delta) => {
    stepFlares(Math.min(delta, 1 / 30));
    material.uniforms.uRes.value.set(size.width * dpr, size.height * dpr);
    material.uniforms.uDpr.value = dpr;
    for (const k of ['fPos', 'fT', 'fSize', 'fPower', 'fTint']) geometry.attributes[k].needsUpdate = true;
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={7} />;
}

/** Points per arc, main bolt and branch together; three vertices across each point; two ribbons each. */
const ARC_POINTS = 48;
const ARC_VERTS = MAX_ARCS * ARC_POINTS * 3 * 2;

/**
 * Electric arcs: jagged lightning rebuilt every frame by midpoint displacement, so it flickers. Each is
 * drawn twice as a ribbon facing the camera: a wide blue glow and a thin white-hot core.
 */
function Arcs() {
  const camera = useThree((s) => s.camera);
  const { geometry, material, buf } = useMemo(() => {
    const pos = new Float32Array(ARC_VERTS * 3);
    const col = new Float32Array(ARC_VERTS * 3);
    const index = new Uint32Array(ARC_VERTS * 4);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(col, 3).setUsage(DynamicDrawUsage));
    g.setIndex(new BufferAttribute(index, 1).setUsage(DynamicDrawUsage));
    const m = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const scratch = {
      a: new Vector3(),
      b: new Vector3(),
      u: new Vector3(),
      v: new Vector3(),
      view: new Vector3(),
      side: new Vector3(),
      seg: new Vector3(),
    };
    return { geometry: g, material: m, buf: { pos, col, index, scratch } };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const S = buf.scratch;
    let vert = 0;
    let idx = 0;

    /** A displaced polyline from a to b: each pass splits every segment and nudges the new point sideways. */
    const bolt = (a: Vector3, b: Vector3, passes: number, amp: number) => {
      S.seg.subVectors(b, a);
      const len = S.seg.length();
      S.u.copy(S.seg).cross(S.view).normalize();
      S.v.copy(S.seg).cross(S.u).normalize();
      let pts = [a.clone(), b.clone()];
      let k = amp * len;
      for (let p = 0; p < passes; p++) {
        const next: Vector3[] = [pts[0]];
        for (let q = 0; q < pts.length - 1; q++) {
          const mid = pts[q].clone().lerp(pts[q + 1], 0.5);
          mid.addScaledVector(S.u, (Math.random() - 0.5) * 2 * k).addScaledVector(S.v, (Math.random() - 0.5) * k);
          next.push(mid, pts[q + 1]);
        }
        pts = next;
        k *= 0.52;
      }
      return pts;
    };

    /** A ribbon along pts: centre column lit, edges dark, so it reads as a soft line. */
    const ribbon = (pts: Vector3[], width: number, r: number, g: number, bl: number) => {
      if (vert + pts.length * 3 > ARC_VERTS) return;
      const start = vert;
      for (let q = 0; q < pts.length; q++) {
        const p = pts[q];
        S.seg.subVectors(pts[Math.min(q + 1, pts.length - 1)], pts[Math.max(q - 1, 0)]);
        S.side.copy(S.seg).cross(S.view).normalize().multiplyScalar(width);
        // Thinner at the ends, like a real discharge.
        const taper = Math.sin((Math.PI * (q + 0.5)) / pts.length) * 0.7 + 0.3;
        for (let c = -1; c <= 1; c++) {
          const o = vert * 3;
          buf.pos[o] = p.x + S.side.x * c * taper;
          buf.pos[o + 1] = p.y + S.side.y * c * taper;
          buf.pos[o + 2] = p.z + S.side.z * c * taper;
          const lit = c === 0 ? 1 : 0;
          buf.col[o] = r * lit;
          buf.col[o + 1] = g * lit;
          buf.col[o + 2] = bl * lit;
          vert++;
        }
      }
      for (let q = 0; q < pts.length - 1; q++) {
        const L0 = start + q * 3;
        const L1 = L0 + 3;
        buf.index.set([L0, L0 + 1, L1, L0 + 1, L1 + 1, L1, L0 + 1, L0 + 2, L1 + 1, L0 + 2, L1 + 2, L1 + 1], idx);
        idx += 12;
      }
    };

    camera.getWorldDirection(S.view);
    for (const arc of arcs) {
      if (arc.life <= 0) continue;
      arc.life -= dt;
      const t = Math.max(0, arc.life / arc.max);
      if (arc.from >= 0) S.a.copy(links[arc.from]);
      else S.a.copy(arc.a);
      S.b.copy(links[arc.to]);
      // Start and end a little inside each link, toward the other, so it jumps between their surfaces.
      const gap = S.seg.subVectors(S.b, S.a).length();
      if (gap < 1e-3) continue;
      if (arc.from >= 0) S.a.addScaledVector(S.seg, 0.22 / gap);
      S.b.addScaledVector(S.seg, -0.22 / gap);
      // Current flickers: brightness jumps frame to frame and the bolt is redrawn every time.
      const flick = (0.55 + Math.random() * 0.45) * arc.power * (0.35 + 0.65 * t);
      const main = bolt(S.a.clone(), S.b.clone(), 4, 0.2);
      ribbon(main, 0.05, 0.25 * flick, 0.45 * flick, 1.4 * flick);
      ribbon(main, 0.009, 2.6 * flick, 2.8 * flick, 3.2 * flick);
      // A branch forking off partway along.
      if (Math.random() < 0.7) {
        const from = main[2 + Math.floor(Math.random() * (main.length - 6))];
        S.u.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        const to = from.clone().addScaledVector(S.u, gap * (0.15 + Math.random() * 0.2));
        const br = bolt(from.clone(), to, 3, 0.3);
        ribbon(br, 0.03, 0.15 * flick, 0.3 * flick, 0.9 * flick);
        ribbon(br, 0.006, 1.6 * flick, 1.8 * flick, 2.2 * flick);
      }
    }

    geometry.setDrawRange(0, idx);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    geometry.index!.needsUpdate = true;
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={8} />;
}

/** The shockwave as a post effect, so it bends everything already drawn. */
class ShockwaveEffect extends Effect {
  constructor() {
    super('ShockwaveEffect', shockFragment, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform>([
        ['uCenter', new Uniform(new Vector2(0.5, 0.5))],
        ['uAge', new Uniform(99)],
        ['uStrength', new Uniform(0)],
        ['uAspect', new Uniform(1)],
      ]),
    });
  }
}

/** Per frame: bloom swells with the pointer's heat, and the shockwave gets its clock and position. */
function EffectDriver({ bloom, wave }: { bloom: RefObject<BloomEffect | null>; wave: ShockwaveEffect }) {
  const size = useThree((s) => s.size);
  useFrame((_, delta) => {
    shock.age += Math.min(delta, 1 / 30);
    const u = wave.uniforms;
    (u.get('uCenter')!.value as Vector2).set(shock.x, shock.y);
    u.get('uAge')!.value = shock.age;
    u.get('uStrength')!.value = shock.strength;
    u.get('uAspect')!.value = size.width / Math.max(size.height, 1);
    if (bloom.current) bloom.current.intensity = 1.1 + nova.heat * 0.35 + flash() * 0.6;
  });
  return null;
}

// ---------------------------------------------------------------- camera
function CameraRig() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(size.height, 1);
  const pos = useMemo(() => new Vector3(), []);
  const look = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const s0 = Math.min(Math.floor(state.stage), CAMERAS.length - 2);
    const f = ease(state.stage - s0);
    look.lerpVectors(CAMERAS[s0].look, CAMERAS[s0 + 1].look, f);
    pos.lerpVectors(CAMERAS[s0].p, CAMERAS[s0 + 1].p, f);
    // Pull back in tall frames so the chain still fits side to side.
    const pull = Math.max(1, 1.05 / aspect);
    pos.sub(look).multiplyScalar(pull).add(look);
    pos.x += state.px * 0.16;
    pos.y -= state.py * 0.1;
    // Impacts kick the camera: a sharp jolt that dies away in a few tenths of a second.
    if (shake.amount > 0.001) {
      const a = shake.amount * shake.amount * 0.14;
      pos.x += (Math.random() - 0.5) * a;
      pos.y += (Math.random() - 0.5) * a;
      shake.amount *= 0.86;
    }
    camera.position.copy(pos);
    camera.lookAt(look);
    // Slide the picture sideways or up so the links sit beside the text, not under it.
    const { width: w, height: h } = size;
    (camera as PerspectiveCamera).setViewOffset(w, h, -state.sx * w, -state.sy * h, w, h);
  });
  return null;
}

export function Scene({ fallback, active }: { fallback: ReactNode; active: boolean }) {
  const bloom = useRef<BloomEffect | null>(null);
  const wave = useMemo(() => new ShockwaveEffect(), []);
  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ fov: 38, near: 0.1, far: 100, position: [0, 0, 6] }}
      fallback={fallback}
    >
      <Director />
      <Aura />
      <Road />
      <Streaks />
      <Links />
      <SparkStreaks />
      <Flares />
      <Arcs />
      <CameraRig />
      <EffectDriver bloom={bloom} wave={wave} />
      <EffectComposer>
        <primitive object={wave} />
        <Bloom ref={bloom} intensity={1.1} luminanceThreshold={0.5} luminanceSmoothing={0.25} mipmapBlur />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  );
}
