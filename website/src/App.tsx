import type { ReactNode } from 'react';

import { Bar, Download, Footer, StoreBadge } from './components/Chrome';
import { Cluster } from './components/Cluster';
import { Fade, Reveal, useMotion } from './components/motion';
import { SceneLayer } from './components/SceneLayer';
import { SnapCard, Splits } from './components/Widgets';
import { REPO } from './site';

/** A phone screen from the app: a real screenshot with the phone's rounded corners. `depth` sets its parallax. */
function Screen({ src, alt, caption, depth = 0 }: { src: string; alt: string; caption?: string; depth?: number }) {
  return (
    <figure className="screen" data-depth={depth || undefined} style={{ '--depth': depth } as React.CSSProperties}>
      <img src={`/img/app/${src}.webp`} width={540} height={1169} loading="lazy" alt={alt} />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

/** Term on the left, what it means on the right, a hairline between rows. */
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="facts" data-reveal="">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function App() {
  useMotion();
  return (
    <div className="page">
      <a className="skip" href="#main">
        Skip to content
      </a>

      <SceneLayer />
      <Bar onHome />

      {/* Sections with data-stage are windows onto the 3D layer; .solid sections scroll over it. */}
      <main id="main">
        <section className="hero window" data-stage="0" data-aura="1,0,0" data-shift="0,0" data-shift-m="0,0">
          <div className="hero-copy">
            <Reveal as="h1">Your handlebar, as an instrument cluster.</Reveal>
            <Fade delay={500}>
              <p className="lede">
                CyDrip is a free, open-source ride and run tracker for Android. Big live numbers, a 3D map that leans
                into every turn, spoken directions, and GPS that keeps recording with the screen off.
              </p>
            </Fade>
            <Fade delay={700}>
              <div className="install-row">
                <StoreBadge />
                <Download />
              </div>
              <p className="hero-note">Free. No account, no ads. Your rides stay on your phone.</p>
            </Fade>
          </div>
        </section>

        <section className="manifesto window" data-stage="1" data-aura="1,0,0.12" data-shift="0,-0.1" data-shift-m="0,-0.12">
          <Reveal as="p" className="manifesto-line">
            Six triangles make the mark. The seventh is you.
          </Reveal>
          <Fade delay={300}>
            <p className="manifesto-note">
              Seven links, one chain. The one in the middle is the arrow you follow on the map when you ride.
            </p>
          </Fade>
        </section>

        <section className="drive window" data-stage="2" data-aura="0.15,0,1" data-shift="0,0.24" data-shift-m="0,0.2">
          <Fade>
            <Cluster />
          </Fade>
          <Fade delay={200}>
            <p className="drive-note">The screen on your handlebar. Every number updates once a second, from GPS.</p>
          </Fade>
        </section>

        <section id="ride" className="feature solid">
          <div className="feature-copy">
            <Reveal>Big enough to read at 30 km/h.</Reveal>
            <Fade>
              <p>
                Your speed fills the screen, with distance and ride time right under it. A tilted 3D map of the
                streets around you glides along at your speed, built from OpenStreetMap. It pulls back as you go
                faster and buildings rise around you as it closes in.
              </p>
            </Fade>
            <Facts
              rows={[
                ['Live numbers', 'Speed, distance and ride time, every second. Average and max speed, climb and calories.'],
                ['Any mount', 'Portrait or landscape. The screen stays on while you ride.'],
                ['Day and night', 'Follows your phone’s light or dark setting, map included.'],
                ['Bump-proof', 'Finishing takes a press and hold, so a pothole can’t end your ride.'],
                ['No data? Fine', 'Simple view draws a road grid instead of the map and needs no internet.'],
              ]}
            />
          </div>
          <div className="feature-media pair">
            <Screen src="streets" depth={40} alt="Riding at 23.8 km/h with the 3D street map and its buildings above the numbers" />
            <Screen src="simple" depth={110} alt="Simple view: the route on a road grid, no map needed" caption="Simple view" />
          </div>
        </section>

        <section id="where-to" className="feature solid">
          <div className="feature-copy">
            <Reveal>Pick a place. Follow the blue line.</Reveal>
            <Fade>
              <p>
                Search for a place, street or landmark and see the whole route, with its distance and roughly how
                long it takes, before you set off. On the way, the next turn, how far away it is and when you’ll
                arrive stay on screen. Take a different road and CyDrip plans a new route from where you are.
              </p>
            </Fade>
            <Facts
              rows={[
                ['Into every turn', 'The map closes in and tilts up as you reach a turn, turning toward the street you’re heading into, and paints the turn on the road.'],
                ['Tricky junctions', 'Forks, many-armed junctions, roundabouts and turns close together get it sooner, with a ring of light around the junction.'],
                ['Spoken directions', 'Hear each turn ahead of time and again at it, with a buzz you can feel. One tap mutes it.'],
              ]}
            />
            <Fade>
              <p className="aside">Rides get cycling routes. Runs get walking routes that can use footpaths.</p>
            </Fade>
          </div>
          <div className="feature-media trio">
            <Screen src="search" depth={20} alt="Searching for Bangalore Palace in Where to?" caption="Search" />
            <Screen src="plan" depth={90} alt="The planned route to Bangalore Palace, 4.7 km, about 17 minutes by bike" caption="Plan" />
            <Screen src="turn" depth={50} alt="Coming up to a left turn onto Queen’s Road in 130 m, with the turn painted on the road" caption="Ride" />
          </div>
        </section>

        <section id="recording" className="feature feature-text solid">
          <div className="feature-copy">
            <Reveal>Lock the screen. It keeps recording.</Reveal>
            <Fade>
              <p>
                Put your phone in your pocket or switch to another app. GPS keeps going until you say you’re done,
                and Android shows a notification the whole time so you know it’s on.
              </p>
            </Fade>
          </div>
          <Facts
            rows={[
              ['Auto-pause', 'Stops counting at traffic lights and picks up again when you move.'],
              ['Smoothed GPS', 'Filters out GPS jitter, so distance stays honest and routes stay clean.'],
              ['Stays on the road', 'Your line snaps to the street you’re on, worked out on your phone, so it doesn’t wander through buildings.'],
              ['Trains and buses', 'Keeps tracking inside carriages and through tunnels, where GPS is weak, so the journey isn’t lost.'],
              ['GPS log', 'Each activity shows how well GPS worked, and you can share the raw log if something looks off.'],
            ]}
          />
        </section>

        <section id="run" className="run window" data-stage="3" data-aura="0.35,0.2,0" data-shift="0.26,0" data-shift-m="0,-0.24">
          <div className="run-copy">
            <Reveal>On a run, the big number is your pace.</Reveal>
            <Fade>
              <p>
                Minutes per kilometre instead of km/h, with a split for every kilometre afterwards. The screen sleeps
                on runs, so the phone can stay in your pocket.
              </p>
            </Fade>
            <Fade delay={150}>
              <Splits />
            </Fade>
          </div>
        </section>

        <section id="after" className="feature solid">
          <div className="feature-copy">
            <Reveal>Every ride, mapped and kept.</Reveal>
            <Fade>
              <p>
                Each activity gets its route, speed and elevation charts. Stats sets this week against last, with an
                8-week chart, totals, personal bests and your streak.
              </p>
            </Fade>
            <Fade>
              <div className="snap">
                <div className="snap-tilt" data-depth="60" style={{ '--depth': 60 } as React.CSSProperties}>
                  <SnapCard />
                </div>
                <div>
                  <h3>Snap</h3>
                  <p>
                    Turn any ride or run into a share image of your route and numbers. Four styles, including a
                    transparent sticker for your own photos, in story or square.
                  </p>
                </div>
              </div>
            </Fade>
          </div>
          <div className="feature-media pair">
            <Screen src="activity" depth={30} alt="An activity: the route, 1.75 km in 4 minutes 34 seconds, and its stats" />
            <Screen src="stats" depth={100} alt="Stats: 9.1 km this week, with streak and totals" />
          </div>
        </section>

        <section id="privacy" className="feature feature-text solid">
          <div className="feature-copy">
            <Reveal>Your rides stay on your phone.</Reveal>
            <Fade>
              <p>
                There’s nothing to sign up for and no server of ours to send your rides to. Read exactly what the app
                does in the <a href="/privacy">privacy policy</a>, or in the code itself.
              </p>
            </Fade>
          </div>
          <Facts
            rows={[
              ['Account', 'None. Open the app and ride.'],
              ['Ads and analytics', 'None.'],
              ['Your data', 'Stored only on your device. Uninstall and it’s gone.'],
              [
                'Source code',
                <>
                  Open, MIT licensed, <a href={REPO}>on GitHub</a>.
                </>,
              ],
            ]}
          />
        </section>

        <section id="install" className="install window" data-stage="4" data-aura="0.35,1,0" data-shift="0,-0.13" data-shift-m="0,-0.17">
          <div className="install-body">
            <Reveal>Install CyDrip</Reveal>
            <ol className="steps">
              <li data-reveal="">
                <h3>Get the app</h3>
                <p>From the PhonePe Appstore, which also keeps it up to date.</p>
                <StoreBadge />
                <p className="steps-or">
                  Or download the APK from GitHub and open it. Android asks you to allow installs from your browser
                  the first time.
                </p>
                <Download />
              </li>
              <li data-reveal="" style={{ '--d': '120ms' } as React.CSSProperties}>
                <h3>Allow location</h3>
                <p>“While using the app” is all CyDrip needs. It asks when you start your first ride.</p>
              </li>
              <li data-reveal="" style={{ '--d': '240ms' } as React.CSSProperties}>
                <h3>Mount it and ride</h3>
                <p>
                  If your phone closes apps to save battery, set CyDrip’s battery use to Unrestricted, and on Xiaomi,
                  Redmi and POCO phones turn on Autostart.
                </p>
              </li>
            </ol>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
