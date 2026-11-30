// Reads the public profile from disk. Node only: the Worker imports the JSON.
import { readFileSync } from 'node:fs';
import { loadEvidence } from './lib.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`../profile/${name}`, import.meta.url), 'utf8'));

export const loadEvidenceFromDisk = () => loadEvidence(read('profile.json'), read('statements.json'));
