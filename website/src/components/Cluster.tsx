// The hero: CyDrip's ride screen at full size, fed one pretend GPS fix per second, like the real thing.
// It pulls away from a stop, then cruises. With reduced motion it holds still.
import { useEffect, useRef, useState } from 'react';

type Ride = { speed: number; dist: number; secs: number; max: number; climb: number; kcal: number };

const START: Ride = { speed: 0, dist: 12.71, secs: 42 * 60 + 2, max: 38.2, climb: 84, kcal: 309 };
const STILL: Ride = { speed: 27.6, dist: 12.84, secs: 42 * 60 + 18, max: 38.2, climb: 84, kcal: 312 };
/** Pulling away from a red light, one fix per second. */
const RAMP = [6.4, 13.1, 18.7, 22.9, 25.6, 27.1];

function next(r: Ride, tick: number): Ride {
  const speed =
    tick < RAMP.length
      ? RAMP[tick]
      : Math.min(31.4, Math.max(24.2, r.speed + (Math.random() - 0.5) * 1.6 + (27.4 - r.speed) * 0.15));
  return {
    speed,
    dist: r.dist + speed / 3600,
    secs: r.secs + 1,
    max: Math.max(r.max, speed),
    climb: r.climb + (Math.random() < 0.04 ? 1 : 0),
    kcal: r.kcal + (tick % 9 === 8 ? 1 : 0),
  };
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function useRide() {
  const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [ride, setRide] = useState<Ride>(still ? STILL : START);
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (still || !el.current) return;
    let tick = 0;
    let timer: number | undefined;
    let visible = true;
    const run = () => {
      window.clearInterval(timer);
      timer = undefined;
      if (visible && !document.hidden) {
        timer = window.setInterval(() => setRide((r) => next(r, tick++)), 1000);
      }
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      run();
    });
    io.observe(el.current);
    document.addEventListener('visibilitychange', run);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', run);
      window.clearInterval(timer);
    };
  }, [still]);

  return { ride, el };
}

export function Cluster() {
  const { ride, el } = useRide();
  const avg = ride.dist / (ride.secs / 3600);
  return (
    <div className="cluster" ref={el}>
      <p className="sr-only">
        The CyDrip ride screen: your speed in big numbers, with distance and ride time below, then average speed,
        max speed, climb and calories.
      </p>
      <div aria-hidden="true">
        <div className="cluster-status">
          <span className="rec-dot">Recording</span>
          <span>GPS ±4 m</span>
        </div>
        <div className="cluster-speed">
          <span className="cluster-num">{ride.speed.toFixed(1)}</span>
          <span className="cluster-unit">km/h</span>
        </div>
        <div className="cluster-pair">
          <div>
            <b>
              {ride.dist.toFixed(2)}
              <small>km</small>
            </b>
            <span>Distance</span>
          </div>
          <div>
            <b>{clock(ride.secs)}</b>
            <span>Ride time</span>
          </div>
        </div>
        <div className="cluster-four">
          <div>
            <b>{avg.toFixed(1)}</b>
            <span>Avg km/h</span>
          </div>
          <div>
            <b>{ride.max.toFixed(1)}</b>
            <span>Max km/h</span>
          </div>
          <div>
            <b>
              {ride.climb}
              <small>m</small>
            </b>
            <span>Climb</span>
          </div>
          <div>
            <b>{ride.kcal}</b>
            <span>kcal</span>
          </div>
        </div>
      </div>
    </div>
  );
}
