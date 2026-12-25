import { Button } from '@ats/ui';
import { useState } from 'react';
import { Sheet } from '../../components/Sheet.tsx';
import { setSharing, sharing } from '../../lib/perf.ts';
import type { SoundPrefs } from '../../lib/sound.ts';

/** Sound in the space, sharing how smoothly it runs, and the numbers for how it's running. */
export function SpaceSettings({
  sound,
  onSound,
  showPerf,
  onTogglePerf,
  onClose,
}: {
  sound: SoundPrefs;
  onSound: (prefs: SoundPrefs) => void;
  showPerf: boolean;
  onTogglePerf: () => void;
  onClose: () => void;
}) {
  const [share, setShare] = useState(sharing);
  return (
    <Sheet title="Sound and settings" onClose={onClose}>
      {(close) => (
        <>
          <div className="space-sound">
            <h3>Sound</h3>
            <label className="ats-check">
              <input
                type="checkbox"
                checked={sound.on}
                onChange={(e) => onSound({ ...sound, on: e.target.checked })}
              />
              Footsteps, room sounds and message alerts
            </label>
            <label className="space-sound-row">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sound.volume}
                disabled={!sound.on}
                onChange={(e) => onSound({ ...sound, volume: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="space-sound">
            <h3>Smoothness</h3>
            <label className="ats-check">
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => {
                  setSharing(e.target.checked);
                  setShare(e.target.checked);
                }}
              />
              <span>
                Share how smoothly things run on this device
                <span className="ats-muted ats-check-hint">
                  So everyone starts at the right quality. Anonymous, and it stays on this server.
                </span>
              </span>
            </label>
          </div>
          <div className="ats-row space-sheet-end">
            <Button variant="ghost" onClick={onTogglePerf}>
              {showPerf ? 'Hide' : 'Show'} performance
            </Button>
            <Button onClick={close}>Close</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}
