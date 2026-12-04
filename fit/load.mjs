// Reads the public profile from disk. Node only: the Worker imports the JSON.
import { loadEvidence } from './lib.mjs';
import { readProfile } from '../profile/load.mjs';

export function loadEvidenceFromDisk() {
  const { profile, statements } = readProfile();
  return loadEvidence(profile, statements);
}
