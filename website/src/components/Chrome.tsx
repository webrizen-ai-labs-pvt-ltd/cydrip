// Top bar, footer and the install buttons, shared by the landing page and the legal pages.
import { DOWNLOAD, ISSUES, REPO, STORE, VERSION, WEBRIZEN } from '../site';
import { Mark } from './Mark';

/** PhonePe's official badge, used as provided: not recoloured, cropped or redrawn. */
export function StoreBadge() {
  return (
    <a className="store-badge" href={STORE}>
      <img src="/img/phonepe-appstore.png" width={620} height={198} alt="Download on PhonePe Appstore" />
    </a>
  );
}

/** The APK from GitHub Releases, styled like the app's own primary button. */
export function Download({ label = 'Download the APK' }: { label?: string }) {
  return (
    <a className="button" href={DOWNLOAD}>
      {label}
    </a>
  );
}

/** `onHome` keeps section links as in-page anchors; elsewhere they point back to the landing page. */
export function Bar({ onHome = false }: { onHome?: boolean }) {
  const at = (hash: string) => (onHome ? hash : `/${hash}`);
  return (
    <header className="bar">
      <a className="brand" href="/" aria-label="CyDrip home">
        <Mark className="brand-mark" />
        <span>CyDrip</span>
      </a>
      <nav aria-label="Main">
        <a href={at('#ride')}>Ride</a>
        <a href={at('#where-to')}>Where to?</a>
        <a href={at('#run')}>Run</a>
        <a href={at('#privacy')}>Privacy</a>
        <a href={REPO}>GitHub</a>
      </nav>
      <a className="button button-small" href={at('#install')}>
        Install
      </a>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-row">
        <a className="brand" href="/" aria-label="CyDrip home">
          <Mark className="brand-mark" />
          <span>CyDrip</span>
        </a>
        <nav aria-label="Footer">
          <a href={STORE}>PhonePe Appstore</a>
          <a href={REPO}>GitHub</a>
          <a href={ISSUES}>Report a bug</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href={`${REPO}/blob/main/LICENSE`}>MIT licence</a>
        </nav>
      </div>
      <div className="foot-row foot-small">
        <span>
          Version {VERSION}, built and maintained by <a href={WEBRIZEN}>Webrizen AI Labs</a>
        </span>
        <span>
          Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, tiles by{' '}
          <a href="https://openfreemap.org">OpenFreeMap</a>
        </span>
      </div>
    </footer>
  );
}
