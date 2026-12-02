// Small pieces of the app drawn in HTML/SVG where there's no screenshot: run splits and a Snap card.
import { Mark } from './Mark';

const SPLITS = [
  ['1', 312],
  ['2', 298],
  ['3', 292],
  ['4', 305],
  ['5', 295],
] as const;

const pace = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Kilometre splits as the app shows them: a bar per km, the fastest one in white. */
export function Splits() {
  const fastest = Math.min(...SPLITS.map(([, s]) => s));
  const slowest = Math.max(...SPLITS.map(([, s]) => s));
  return (
    <div className="splits">
      <p className="splits-title">Splits</p>
      <ol aria-label="Pace for each kilometre">
        {SPLITS.map(([km, s]) => (
          <li key={km} className={s === fastest ? 'is-fastest' : undefined}>
            <span className="splits-km">{km}</span>
            <span className="splits-track" aria-hidden="true">
              {/* Faster km, longer bar: the scale starts below the slowest pace so differences show. */}
              <i style={{ width: `${40 + ((slowest + 20 - s) / (slowest + 20 - fastest)) * 60}%` }} />
            </span>
            <span className="splits-pace">
              {pace(s)}
              <span className="sr-only"> per km{s === fastest ? ', fastest' : ''}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A Snap card: route plus numbers, nothing else. */
export function SnapCard() {
  return (
    <figure className="snapcard" aria-label="A Snap share image of a run">
      <svg viewBox="0 0 240 140" aria-hidden="true">
        <path
          d="M30 110 C 50 70, 80 90, 96 60 S 130 20, 160 40 S 210 60, 200 96 S 150 120, 120 104"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <div className="snap-big">
        12.84<small>km</small>
      </div>
      <div className="snap-row">
        <span>42:18</span>
        <span>
          4:52<small>/km</small>
        </span>
        <span>
          84<small>m</small>
        </span>
      </div>
      <div className="snap-foot">
        <span>19 Nov 2026</span>
        <Mark className="snap-mark" />
      </div>
    </figure>
  );
}
