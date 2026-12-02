import type { ReactNode } from 'react';

import { Bar, Download, Footer, StoreBadge } from './components/Chrome';
import { Cluster } from './components/Cluster';
import { SnapCard, Splits } from './components/Widgets';
import { REPO } from './site';

/** A phone screen from the app: a real screenshot with the phone's rounded corners. */
function Screen({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  return (
    <figure className="screen">
      <img src={`/img/app/${src}.webp`} width={540} height={1169} loading="lazy" alt={alt} />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

/** Term on the left, what it means on the right, a hairline between rows. */
function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="facts">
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
  return (
    <div className="page">
      <a className="skip" href="#main">
        Skip to content
      </a>

      <Bar onHome />

      <main id="main">
        <section className="hero">
          <Cluster />
          <div className="hero-copy">
            <h1>Your handlebar, as an instrument cluster.</h1>
            <p className="lede">
              CyDrip is a free, open-source ride and run tracker for Android. Big live numbers, a 3D map of the
              streets around you, and GPS that keeps recording with the screen off.
            </p>
            <div className="install-row">
              <StoreBadge />
              <Download />
            </div>
            <p className="hero-note">Free. No account, no ads. Your rides stay on your phone.</p>
          </div>
        </section>

        <section id="ride" className="feature">
          <div className="feature-copy">
            <h2>Big enough to read at 30&nbsp;km/h.</h2>
            <p>
              Your speed fills the screen, with distance and ride time right under it. A tilted 3D map of the
              streets around you follows along, built from OpenStreetMap.
            </p>
            <Facts
              rows={[
                ['Live numbers', 'Speed, distance and ride time, every second. Average and max speed, climb and calories.'],
                ['Any mount', 'Portrait or landscape. The screen stays on while you ride.'],
                ['Bump-proof', 'Finishing takes a press and hold, so a pothole can’t end your ride.'],
                ['No data? Fine', 'Simple view draws a road grid instead of the map and needs no internet.'],
              ]}
            />
          </div>
          <div className="feature-media pair">
            <Screen src="streets" alt="Riding at 27.6 km/h with the 3D street map above the numbers" />
            <Screen src="simple" alt="Simple view: the route on a road grid, no map needed" caption="Simple view" />
          </div>
        </section>

        <section id="where-to" className="feature">
          <div className="feature-copy">
            <h2>Pick a place. Follow the blue line.</h2>
            <p>
              Search for a place, street or landmark and see the whole route, with its distance and roughly how long
              it takes, before you set off. On the way, the next turn and how far away it is stay at the top of the
              screen. Take a different road and CyDrip plans a new route from where you are.
            </p>
            <p className="aside">Rides get cycling routes. Runs get walking routes that can use footpaths.</p>
          </div>
          <div className="feature-media trio">
            <Screen src="search" alt="Searching for Bangalore Palace in Where to?" caption="Search" />
            <Screen src="plan" alt="The planned route to Bangalore Palace, 4.7 km, about 17 minutes by bike" caption="Plan" />
            <Screen src="turn" alt="Riding with the next turn, 350 m, shown above the map" caption="Ride" />
          </div>
        </section>

        <section id="recording" className="feature feature-text">
          <div className="feature-copy">
            <h2>Lock the screen. It keeps recording.</h2>
            <p>
              Put your phone in your pocket or switch to another app. GPS keeps going until you say you’re done, and
              Android shows a notification the whole time so you know it’s on.
            </p>
          </div>
          <Facts
            rows={[
              ['Auto-pause', 'Stops counting at traffic lights and picks up again when you move.'],
              ['Smoothed GPS', 'Filters out GPS jitter, so distance stays honest and routes stay clean.'],
              ['GPS log', 'Each activity shows how well GPS worked, and you can share the raw log if something looks off.'],
            ]}
          />
        </section>

        <section id="run" className="feature">
          <div className="feature-copy">
            <h2>On a run, the big number is your pace.</h2>
            <p>
              Minutes per kilometre instead of km/h, with a split for every kilometre afterwards. The screen sleeps on
              runs, so the phone can stay in your pocket.
            </p>
          </div>
          <div className="feature-media">
            <Splits />
          </div>
        </section>

        <section id="after" className="feature">
          <div className="feature-copy">
            <h2>Every ride, mapped and kept.</h2>
            <p>
              Each activity gets its route, speed and elevation charts. Stats sets this week against last, with an
              8-week chart, totals, personal bests and your streak.
            </p>
            <div className="snap">
              <SnapCard />
              <div>
                <h3>Snap</h3>
                <p>
                  Turn any ride or run into a share image of your route and numbers. Four styles, including a
                  transparent sticker for your own photos, in story or square.
                </p>
              </div>
            </div>
          </div>
          <div className="feature-media pair">
            <Screen src="activity" alt="An activity: the route, 1.51 km in 3 minutes 56 seconds, and its stats" />
            <Screen src="stats" alt="Stats: 1.5 km this week, with streak and totals" />
          </div>
        </section>

        <section id="privacy" className="feature feature-text">
          <div className="feature-copy">
            <h2>Your rides stay on your phone.</h2>
            <p>
              There’s nothing to sign up for and no server of ours to send your rides to. Read exactly what the app
              does in the <a href="/privacy">privacy policy</a>, or in the code itself.
            </p>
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

        <section id="install" className="install">
          <h2>Install CyDrip</h2>
          <ol className="steps">
            <li>
              <h3>Get the app</h3>
              <p>From the PhonePe Appstore, which also keeps it up to date.</p>
              <StoreBadge />
              <p className="steps-or">
                Or download the APK from GitHub and open it. Android asks you to allow installs from your browser the
                first time.
              </p>
              <Download />
            </li>
            <li>
              <h3>Allow location</h3>
              <p>“While using the app” is all CyDrip needs. It asks when you start your first ride.</p>
            </li>
            <li>
              <h3>Mount it and ride</h3>
              <p>
                If your phone closes apps to save battery, set CyDrip’s battery use to Unrestricted, and on Xiaomi,
                Redmi and POCO phones turn on Autostart.
              </p>
            </li>
          </ol>
        </section>
      </main>

      <Footer />
    </div>
  );
}
