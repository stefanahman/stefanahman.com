// The rules, plus loading the profile from disk. Node only.
import { readFileSync } from 'node:fs';

export * from './rules.mjs';

export function loadProfile(path = new URL('../profile/profile.json', import.meta.url)) {
  const profile = JSON.parse(readFileSync(path, 'utf8'));
  return { ...profile, byId: new Map(profile.lines.map((line) => [line.id, line])) };
}
