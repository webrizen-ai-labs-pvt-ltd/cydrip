import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';

import { onSceneVisible, sceneVisible, trackScroll } from '../scene/scroll';
import { Mark } from './Mark';

// three.js is big: the page renders first and the scene streams in behind it.
const Scene = lazy(() => import('../scene/Scene').then((m) => ({ default: m.Scene })));

/** Without WebGL, or with Data Saver on, a still glow of the mark stands in. */
function Still() {
  return (
    <div className="scene-still">
      <Mark className="scene-still-mark" />
    </div>
  );
}

function wantsScene() {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !nav.connection?.saveData;
}

/** The fixed WebGL layer behind the page. It only draws while a window onto it is on screen. */
export function SceneLayer() {
  const [load] = useState(wantsScene);
  const active = useSyncExternalStore(onSceneVisible, sceneVisible, () => true);
  useEffect(() => trackScroll(), []);
  return (
    <div className="scene-layer" aria-hidden="true">
      {load ? (
        <Suspense fallback={<Still />}>
          <Scene fallback={<Still />} active={active} />
        </Suspense>
      ) : (
        <Still />
      )}
    </div>
  );
}
