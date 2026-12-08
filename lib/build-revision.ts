// The GitHub commit this build was made from, for GET /api/revision (8 December 2026). deploy/vps/deploy-main.sh builds
// the production image from `git archive <revision>`, which replaces the placeholder below with the full commit hash
// (.gitattributes: export-subst on this file only). A checkout, the dev server or any other build keeps the
// placeholder, and the revision is unknown (null). Public information only: the hash of a commit on GitHub main.
const archived = '$Format:%H$';

export function revisionFrom(value: string): string | null {
  return /^[0-9a-f]{40}$/.test(value) ? value : null;
}

export const buildRevision = revisionFrom(archived);
