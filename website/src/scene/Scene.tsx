// The WebGL layer behind the whole page: an aura shader and seven interlocking triangular chain links
// that hang, lock into the CyDrip mark, drop onto a road, close into a loop and reassemble — driven by
// scroll. Sections with data-stage are windows onto it; solid sections scroll over it like curtains.
// The links answer the pointer: it shoves them, they spark when they clash, and a very fast swipe sets
// off a supernova (see interact.ts).
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { type BloomEffect, ToneMappingMode } from 'postprocessing';
import { type ReactNode, type RefObject, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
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
  Vector2,
  Vector3,
} from 'three';

import {
  auraFragment,
  auraVertex,
  linkFragment,
  linkVertex,
  roadFragment,
  roadVertex,
  sparkFragment,
  sparkVertex,
} from './glsl';
import { emit, flash, MAX_SPARKS, nova, NOVA_SPEED, pointer, reduceMotion, sparks, toAura } from './interact';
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
    // A supernova: the flash is a burst of light, so it stays off for people who ask for less motion.
    if (!reduceMotion && pointer.on && pointer.speed > NOVA_SPEED && nova.age > 1.1) {
      nova.age = 0;
      nova.at = toAura(pointer.cx, pointer.cy);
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
          uFlash: { value: 0 },
          uNovaAt: { value: new Vector2() },
          uNovaAge: { value: 99 },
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
    u.uFlash.value = flash();
    u.uNovaAt.value.set(nova.at.x, nova.at.y);
    u.uNovaAge.value = nova.age;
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
      hitCool: new Float32Array(n),
      pairCool: new Float32Array(n * n),
      color: COLORS.map((c) => new Color(c)),
      ray: new Raycaster(),
      plane: new Plane(),
      cursor: new Vector3(),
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
    const fl = flash();

    // The pointer as a point in the scene, on the plane facing the camera through the middle of things.
    camera.getWorldDirection(P.v);
    P.plane.setFromNormalAndCoplanarPoint(P.v.negate(), P.w.set(0, 0, 0));
    P.ray.setFromCamera(P.ndc.set(pointer.x, pointer.y), camera);
    const aimed = pointer.on && P.ray.ray.intersectPlane(P.plane, P.cursor) !== null;

    // Supernova: a burst of sparks where it went off and a shockwave that throws every link outward.
    if (nova.pending && aimed) {
      nova.pending = false;
      nova.world.copy(P.cursor);
      for (let k = 0; k < 6; k++) emit(P.cursor, P.color[k], 34, 7.5);
      emit(P.cursor, new Color(1, 1, 1), 60, 10);
      P.base.forEach((b, i) => {
        const d = P.w.copy(b).add(P.off[i]).sub(P.cursor);
        const dist = Math.max(d.length(), 0.25);
        P.vel[i].addScaledVector(d.normalize(), 9 / (dist + 0.4));
      });
    }
    nova.pending = false;

    refs.current.forEach((m, i) => {
      if (!m) return;
      // Each link moves a beat after the one before it, so the chain unspools and re-forms.
      const fi = ease((f - i * 0.05) / (1 - 6 * 0.05));
      const A = STAGES[s0](i, state.time, narrow);
      const B = STAGES[s0 + 1](i, state.time, narrow);
      P.base[i].lerpVectors(A.p, B.p, fi);
      P.scale[i] = A.s + (B.s - A.s) * fi;
      m.quaternion.slerpQuaternions(A.q, B.q, fi);

      const off = P.off[i];
      const vel = P.vel[i];
      P.hitCool[i] -= dt;

      // The pointer shoves links out of its way, harder the faster it moves.
      if (aimed) {
        const d = P.w.copy(P.base[i]).add(off).sub(P.cursor);
        const dist = d.length();
        const R = 1.0 * P.scale[i] + 0.25;
        if (dist < R && dist > 1e-4) {
          const push = (1 - dist / R) ** 2 * (10 + pointer.speed * 26);
          vel.addScaledVector(d.multiplyScalar(1 / dist), push * dt);
          // A hard hit throws sparks off the side that was struck.
          if (pointer.speed > 1.1 && dist < R * 0.6 && P.hitCool[i] <= 0) {
            P.hitCool[i] = 0.12;
            emit(P.v.copy(P.base[i]).add(off), P.color[i], 10 + Math.round(pointer.speed * 5), 2.2 + pointer.speed * 0.8, d);
          }
        }
      }

      // A spring pulls each link back to where the scroll stage wants it.
      vel.addScaledVector(off, -26 * dt).multiplyScalar(Math.exp(-5.5 * dt));
      off.addScaledVector(vel, dt);
      if (off.length() > 2.2) off.setLength(2.2);

      m.position.copy(P.base[i]).add(off);
      // Knocked links tumble a little around the way they're flying.
      const speed = vel.length();
      if (speed > 0.01) {
        P.v.copy(vel).cross(P.z).normalize();
        m.quaternion.premultiply(P.q.setFromAxisAngle(P.v, -Math.min(speed * 0.16, 0.9)));
      }
      m.scale.setScalar(P.scale[i] * (1 + fl * 0.12));

      const u = materials[i].uniforms;
      u.uTime.value = state.time;
      u.uGlow.value =
        0.9 + assembled * 0.35 + Math.sin(state.time * 1.6 + i) * 0.1 + nova.heat * 1.1 + fl * 3.5 + Math.min(speed * 0.08, 0.6);
    });

    // Links that are knocked into each other clash: they bounce apart and spark where they meet.
    const n = refs.current.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const pc = i * n + j;
        P.pairCool[pc] -= dt;
        const rest = P.w.copy(P.base[i]).sub(P.base[j]).length();
        const near = Math.min(rest, 0.72 * Math.min(P.scale[i], P.scale[j])) * 0.8;
        const d = P.v.copy(P.base[i]).add(P.off[i]).sub(P.base[j]).sub(P.off[j]);
        const dist = d.length();
        if (dist >= near || dist < 1e-4) continue;
        d.multiplyScalar(1 / dist);
        const closing = P.w.copy(P.vel[i]).sub(P.vel[j]).dot(d); // < 0 when they're moving together
        if (closing > -0.5) continue;
        const J = -closing * 0.9;
        P.vel[i].addScaledVector(d, J);
        P.vel[j].addScaledVector(d, -J);
        if (P.pairCool[pc] <= 0) {
          P.pairCool[pc] = 0.15;
          const mid = P.w
            .copy(P.base[i])
            .add(P.off[i])
            .add(P.base[j])
            .add(P.off[j])
            .multiplyScalar(0.5);
          const hard = Math.min(-closing, 8);
          emit(mid, P.color[i], 6 + Math.round(hard * 4), 1.6 + hard * 0.7);
          emit(mid, P.color[j], 6 + Math.round(hard * 4), 1.6 + hard * 0.7);
        }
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

// ---------------------------------------------------------------- sparks
function Sparks() {
  const dpr = useThree((s) => s.viewport.dpr);
  const height = useThree((s) => s.size.height);
  const { geometry, material } = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(sparks.pos, 3));
    g.setAttribute('aColor', new BufferAttribute(sparks.col, 3));
    g.setAttribute('aAlpha', new BufferAttribute(sparks.alpha, 1));
    g.setAttribute('aSize', new BufferAttribute(sparks.size, 1));
    const m = new ShaderMaterial({
      uniforms: { uScale: { value: 1 } },
      vertexShader: sparkVertex,
      fragmentShader: sparkFragment,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    return { geometry: g, material: m };
  }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const drag = Math.exp(-2.4 * dt);
    let alive = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (sparks.life[i] <= 0) {
        sparks.alpha[i] = 0;
        continue;
      }
      alive = true;
      sparks.life[i] -= dt;
      const k = i * 3;
      sparks.vel[k] *= drag;
      sparks.vel[k + 1] = sparks.vel[k + 1] * drag - 2.4 * dt; // they fall a little, like real sparks
      sparks.vel[k + 2] *= drag;
      sparks.pos[k] += sparks.vel[k] * dt;
      sparks.pos[k + 1] += sparks.vel[k + 1] * dt;
      sparks.pos[k + 2] += sparks.vel[k + 2] * dt;
      sparks.alpha[i] = Math.max(0, sparks.life[i] / sparks.max[i]);
    }
    material.uniforms.uScale.value = (height * dpr) / 14;
    if (!alive) return;
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aColor.needsUpdate = true;
    geometry.attributes.aAlpha.needsUpdate = true;
    geometry.attributes.aSize.needsUpdate = true;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />;
}

/** Bloom swells with the pointer's heat and blazes for a moment in a supernova. */
function BloomDriver({ bloom }: { bloom: RefObject<BloomEffect | null> }) {
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = 1.1 + nova.heat * 0.5 + flash() * 1.8;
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
    // The supernova shakes the camera for a beat.
    const fl = flash();
    if (fl > 0) {
      pos.x += (Math.random() - 0.5) * fl * 0.12;
      pos.y += (Math.random() - 0.5) * fl * 0.12;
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
      <Sparks />
      <CameraRig />
      <BloomDriver bloom={bloom} />
      <EffectComposer>
        <Bloom ref={bloom} intensity={1.1} luminanceThreshold={0.5} luminanceSmoothing={0.25} mipmapBlur />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>
    </Canvas>
  );
}
