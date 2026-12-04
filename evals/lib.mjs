// The rules, plus loading the profile from disk. Node only.
import { readProfile } from '../profile/load.mjs';

export * from './rules.mjs';

// The CV lines, built from profile/cv.json: the same source as the /cv page.
export function loadProfile() {
  const { profile } = readProfile();
  return { ...profile, byId: new Map(profile.lines.map((line) => [line.id, line])) };
}
