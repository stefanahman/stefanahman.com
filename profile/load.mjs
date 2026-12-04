// Reads the CV and the statements from disk and builds the fit check's CV
// lines. Node only: the Worker imports the JSON instead. The evals and the
// local fit server both load through here, so they read the same evidence.
import { readFileSync } from 'node:fs';
import { cvToProfile } from './cv.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));

export function readProfile() {
  const cv = read('cv.json');
  const statements = read('statements.json');
  return { cv, statements, profile: cvToProfile(cv, statements) };
}
