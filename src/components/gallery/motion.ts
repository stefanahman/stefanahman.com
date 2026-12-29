/**
 * The slide lands softly: a weight pulled to its place, which sets off quickly
 * and settles slowly without swinging past.
 * `strength` is how hard it is pulled, `onset` how quickly the pull takes hold.
 */
export interface Feel {
  strength: number;
  onset: number;
}
export const LAND: Feel = { strength: 6.5, onset: 14 };
/** The last steps to the first photograph, on arrival. */
export const ARRIVE: Feel = { strength: 3.2, onset: 9 };

/** Something on its way: its place, its speed, and the point it is pulled to now. */
export interface Moving {
  x: number;
  speed: number;
  pull: number;
}

/** Moves it `dt` seconds along. */
export function move(it: Moving, to: number, dt: number, { strength: s, onset }: Feel): void {
  const steps = 8;
  const h = dt / steps;
  for (let n = 0; n < steps; n++) {
    it.pull += onset * (to - it.pull) * h;
    it.speed += (s * s * (it.pull - it.x) - 2 * s * it.speed) * h;
    it.x += it.speed * h;
  }
}

/** The whole way from 0 to 1, a place for every frame at 60 a second. */
export function way(feel: Feel): number[] {
  const it: Moving = { x: 0, speed: 0, pull: 0 };
  const places = [0];
  while (places.length < 180 && (1 - it.x > 0.0006 || it.speed > 0.01)) {
    move(it, 1, 1 / 60, feel);
    places.push(it.x);
  }
  return [...places, 1];
}

/**
 * Visitors who ask their computer for less motion get a soft dissolve instead
 * of the slide, and a switch to turn the slide on. The choice is remembered.
 */
const KEY = 'gallery-slide';
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
let slideOn = false;
try {
  slideOn = localStorage.getItem(KEY) === 'on';
} catch {
  // Storage can be blocked. The switch still works for this visit.
}

export const still = () => lessMotion.matches && !slideOn;

export function motionSwitch(button: HTMLButtonElement, root: HTMLElement): void {
  const show = () => {
    root.classList.toggle('still', still());
    button.hidden = !lessMotion.matches;
    button.textContent = slideOn
      ? 'Slide is on. Use less motion'
      : 'Your computer asks for less motion. Turn the slide on';
  };
  button.addEventListener('click', () => {
    slideOn = !slideOn;
    try {
      localStorage.setItem(KEY, slideOn ? 'on' : 'off');
    } catch {
      // As above.
    }
    show();
  });
  lessMotion.addEventListener('change', show);
  show();
}
