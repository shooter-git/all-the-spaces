import { type Db, schema } from '@ats/db';
import { SpaceManifest } from '@ats/space-format';
import { eq } from 'drizzle-orm';

const { spaceVersions } = schema;

/** Published versions never change, so their parsed manifests can be kept. */
const manifests = new Map<string, SpaceManifest>();

export function manifestOf(version: { id: string; manifest: unknown }): SpaceManifest {
  let m = manifests.get(version.id);
  if (!m) {
    m = SpaceManifest.parse(version.manifest);
    if (manifests.size > 200) manifests.clear();
    manifests.set(version.id, m);
  }
  return m;
}

/** Manifests being read now, so a burst of requests for one place reads it once. */
const reading = new Map<string, Promise<SpaceManifest | null>>();

/**
 * A version's manifest by its id, read from the database only the first time. A row holds a few
 * hundred kB of JSON (the manifest and the plan it was built from), and opening a place asks for
 * a hundred files or more: reading the row for each kept the server busy parsing the same JSON.
 */
export async function manifestById(db: Db, versionId: string): Promise<SpaceManifest | null> {
  const kept = manifests.get(versionId);
  if (kept) return kept;
  let read = reading.get(versionId);
  if (!read) {
    read = db
      .select({ id: spaceVersions.id, manifest: spaceVersions.manifest })
      .from(spaceVersions)
      .where(eq(spaceVersions.id, versionId))
      .then(([row]) => (row ? manifestOf(row) : null))
      .finally(() => reading.delete(versionId));
    reading.set(versionId, read);
  }
  return read;
}
