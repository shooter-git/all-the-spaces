import { Button, Icon } from '@ats/ui';
import type { SpaceViewer } from '@ats/viewer-core';
import { Sheet } from '../../components/Sheet.tsx';

/** Every room in the space, floor by floor: a tap goes there. */
export function TravelMenu({
  viewer,
  onClose,
}: {
  viewer: React.RefObject<SpaceViewer | null>;
  onClose: () => void;
}) {
  const targets = viewer.current?.travelTargets() ?? [];
  const here = viewer.current?.currentRoom?.key;
  const floors = [...new Set(targets.map((t) => t.floorName))];
  return (
    <Sheet title="Go to another room" onClose={onClose}>
      {(close) => (
        <>
          {floors.map((floor) => (
            <div key={floor}>
              {floors.length > 1 && <h3>{floor}</h3>}
              <ul>
                {targets
                  .filter((t) => t.floorName === floor)
                  .map((t) => (
                    <li key={t.roomKey}>
                      <Button
                        block
                        aria-current={t.roomKey === here ? 'location' : undefined}
                        onClick={() => {
                          if (t.roomKey !== here) viewer.current?.travelTo(t.roomKey);
                          close();
                        }}
                      >
                        {t.roomKey === here && <Icon name="pin" size={15} />}
                        {t.roomName}
                      </Button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <div className="ats-row space-sheet-end">
            <span />
            <Button onClick={close}>Close</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}
