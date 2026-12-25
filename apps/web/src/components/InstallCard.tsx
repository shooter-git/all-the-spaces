import { Button, Icon, Section } from '@ats/ui';
import { useRef, useState } from 'react';
import { useInstall } from '../lib/pwa.ts';
import { useSolidBar } from '../lib/screen-edges.ts';

/** Offers to put the space on the home screen, with a step-by-step guide on iPhone and iPad. */
export function InstallCard({ name }: { name: string }) {
  const install = useInstall();
  const dialog = useRef<HTMLDialogElement>(null);
  if (install.mode === 'installed') return <AddAgainCard name={name} />;
  if (install.mode === 'unavailable') return null;

  return (
    <Section title="Add to your home screen">
      <p className="ats-muted">{name} opens full-screen like an app, in portrait or landscape.</p>
      <div>
        {install.mode === 'prompt' ? (
          <Button onClick={install.install}>
            <Icon name="download" size={16} />
            Install
          </Button>
        ) : (
          <Button onClick={() => dialog.current?.showModal()}>
            <Icon name="info" size={16} />
            Show me how
          </Button>
        )}
      </div>
      <dialog ref={dialog} className="ats-sheet" aria-label="How to add to your home screen">
        <div className="ats-stack">
          <h2>Add to Home Screen</h2>
          <ol style={{ margin: 0, paddingLeft: '1.25rem', lineHeight: 1.8 }}>
            <li>
              Tap the <strong>Share</strong> button (the square with an arrow).
            </li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>.
            </li>
            <li>
              Tap <strong>Add</strong>. {name} will appear with your other apps.
            </li>
          </ol>
          <Button block onClick={() => dialog.current?.close()}>
            Got it
          </Button>
        </div>
      </dialog>
    </Section>
  );
}

const SEEN = 'ats-add-again-seen';
const seen = () => {
  try {
    return localStorage.getItem(SEEN) !== null;
  } catch {
    return false;
  }
};

/**
 * For an iPhone or iPad app added while the status bar was solid. iOS settles that when the app is
 * added, so creations can only fill the screen in one that's added again. Told once. Safari may
 * still open the copy of the app it kept before that: added from there, the bar is solid again.
 */
function AddAgainCard({ name }: { name: string }) {
  const solidBar = useSolidBar();
  const [done, setDone] = useState(seen);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!solidBar || done) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(SEEN, new Date().toISOString());
    } catch {
      // Storage may be unavailable: it goes away for now.
    }
    setDone(true);
  };

  return (
    <Section title="Creations can fill your whole screen">
      <p className="ats-muted">
        To let them run up behind the clock, take {name} off your home screen and add it again.
      </p>
      <div className="ats-row">
        <Button onClick={() => dialog.current?.showModal()}>
          <Icon name="info" size={16} />
          Show me how
        </Button>
        <Button variant="ghost" onClick={dismiss}>
          Don't show this again
        </Button>
      </div>
      <dialog ref={dialog} className="ats-sheet" aria-label="How to add it again">
        <div className="ats-stack">
          <h2>Add {name} again</h2>
          <p className="ats-muted">
            You'll sign in again and turn notifications back on. Everything else is kept with your
            account.
          </p>
          <ol style={{ margin: 0, paddingLeft: '1.25rem', lineHeight: 1.8 }}>
            <li>
              Open <strong>{window.location.host}</strong> in Safari. If it says a new version is
              ready, tap <strong>Refresh</strong> first.
            </li>
            <li>
              On your home screen, hold this app's icon, then tap <strong>Remove App</strong> and{' '}
              <strong>Delete from Home Screen</strong>.
            </li>
            <li>
              Back in Safari, tap the <strong>Share</strong> button (the square with an arrow), then{' '}
              <strong>Add to Home Screen</strong> and <strong>Add</strong>.
            </li>
          </ol>
          <Button block onClick={() => dialog.current?.close()}>
            Got it
          </Button>
        </div>
      </dialog>
    </Section>
  );
}
