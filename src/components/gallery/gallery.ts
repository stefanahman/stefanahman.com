import closeWall from '../../assets/gallery/close.avif';
import { ARRIVE, LAND, motionSwitch, still, way } from './motion';
import { Wall } from './wall';

const one = <T extends HTMLElement>(selector: string, within: ParentNode = document) =>
  within.querySelector<T>(selector)!;
const all = <T extends HTMLElement>(selector: string, within: ParentNode = document) => [
  ...within.querySelectorAll<T>(selector),
];

const gallery = one('#gallery');
const wallEl = one('#wall');
const photoEl = one('#photo');
const live = one('#live');
const home = gallery.dataset.home!;

// ---- what there is, read from the page ----

/** Where you can be: '' is the wall, anything else the name of a series or a photograph. */
type Place = string;
const WALL: Place = '';

const works = (el: HTMLElement) => all<HTMLAnchorElement>('.work', el);
const idOf = (el: HTMLElement) => el.dataset.id!;

const pages = new Map(all<HTMLTemplateElement>('template[data-id]').map((page) => [idOf(page), page]));
const roomEls = new Map(all('.room').map((el) => [idOf(el), el]));
const onWall = works(wallEl).map(idOf);
/** Every photograph in the order you meet them, the ones in a series included. */
const everyPhoto = onWall.flatMap((id) => (roomEls.has(id) ? works(roomEls.get(id)!).map(idOf) : [id]));

const isPhoto = (place: Place) => pages.has(place);
/** Where a photograph hangs: in the room of its series, or on the wall. A room is entered from the wall. */
const parentOf = (place: Place): Place => pages.get(place)?.dataset.series ?? WALL;
const address = (place: Place) => (place === WALL ? home : `${home}${place}/`);
const elOf = (place: Place) => roomEls.get(place) ?? wallEl;

// ---- the walls ----

const mark = (el: HTMLElement, at: number) =>
  all('.dots button', el).forEach((dot, i) => {
    dot.classList.toggle('on', i === at);
    if (i === at) dot.setAttribute('aria-current', 'true');
    else dot.removeAttribute('aria-current');
  });
const arrows = (el: HTMLElement, left: boolean, right: boolean) => {
  one<HTMLButtonElement>('[data-step="-1"]', el).disabled = !left;
  one<HTMLButtonElement>('[data-step="1"]', el).disabled = !right;
};

let place: Place = gallery.dataset.open!;
let telling = 0;

const wall: Wall = new Wall(one('.rail', wallEl), (at) => {
  mark(wallEl, at);
  arrows(wallEl, at > 0, at < onWall.length - 1);
  // Say where you stopped, not everything you passed.
  clearTimeout(telling);
  telling = window.setTimeout(() => {
    if (place === WALL) live.textContent = works(wallEl)[at].dataset.name!;
  }, 500);
});

const rooms = new Map<Place, Wall>();
for (const [id, el] of roomEls) {
  const room: Wall = new Wall(one('.rail', el), (at) => {
    // The first stop is the words about the series, which has no dot.
    mark(el, (at || (room.shares(0, 1) ? 1 : 0)) - 1);
    arrows(el, room.can(-1), room.can(1));
  });
  rooms.set(id, room);
}
/** The wall you are walking along, unless you are at a photograph. */
const walking = () => (place === WALL ? wall : rooms.get(place));

// ---- the page of a photograph ----

/** What the visitor chose, kept from one photograph to the next. */
let finish = 'oak';
let size: string | undefined;

const shownPhoto = () => one('.pane:first-of-type > :last-child .frame', photoEl);

/** The picture is ready to be seen, or has had its time. */
const ready = (img: HTMLImageElement | null | undefined, ms: number) =>
  Promise.race([img?.decode().catch(() => {}), new Promise((done) => setTimeout(done, ms))]);

/** Lays the copy that hung on the wall under the larger one, until that has loaded. */
function underlay(picture: HTMLElement, id: Place): HTMLImageElement {
  const large = one<HTMLImageElement>('.opening img', picture);
  const small = all<HTMLImageElement>(`.layer .frame[data-photo="${id}"] .opening img`).find(
    (img) => img.complete && img.naturalWidth,
  );
  if (!small) return large;
  const under = new Image();
  under.src = small.currentSrc;
  under.alt = '';
  large.closest('picture')!.before(under);
  large.addEventListener('load', () => large.decode().then(() => under.replaceWith(), () => {}), { once: true });
  return under;
}

/** Makes the choices on a photograph's page work. */
function wire(picture: HTMLElement, story: HTMLElement): void {
  const inputs = all<HTMLInputElement>('input', story);
  const sizes = inputs.filter((input) => input.dataset.price);
  const finishes = inputs.filter((input) => !input.dataset.price);
  const order = one<HTMLAnchorElement>('.order', story);

  const draw = () => {
    const print = sizes.find((input) => input.checked)!;
    picture.style.setProperty('--s', print.dataset.scale!);
    picture.dataset.finish = finish;
    order.href = print.dataset.link!;
    one('.price', order).textContent = print.dataset.price!;
  };
  for (const input of sizes) {
    if (input.value === size) input.checked = true;
    input.addEventListener('change', () => {
      size = input.value;
      draw();
    });
  }
  for (const input of finishes) {
    input.checked = input.value === finish;
    input.addEventListener('change', () => {
      finish = input.value;
      draw();
    });
  }
  draw();
}

/** Fetches a picture from a page that is not shown yet. */
function fetchPicture(img: HTMLImageElement): HTMLImageElement {
  const copy = one<HTMLImageElement>('img', document.importNode(img.parentElement!, true));
  copy.loading = 'eager';
  copy.decode().catch(() => {});
  return copy;
}

/** Every frame in every finish: a few small files. Held on to, so the browser keeps them at hand. */
const frames = new Map<string, HTMLImageElement>();
function fetchFrames(): void {
  for (const page of pages.values()) {
    for (const img of page.content.querySelectorAll<HTMLImageElement>('.molding')) {
      if (!frames.has(img.src)) frames.set(img.src, fetchPicture(img));
    }
  }
}

/** Fetches what the page of a photograph needs, before the visitor gets there. */
const fetched = new Set<Place>();
function fetchAhead(id: Place | undefined): void {
  if (!id || !isPhoto(id) || fetched.has(id)) return;
  fetched.add(id);
  fetchPicture(pages.get(id)!.content.querySelector<HTMLImageElement>('.opening img')!);
  if (fetched.size > 1) return;
  fetchFrames();
  const surface = document.createElement('link');
  Object.assign(surface, { rel: 'preload', as: 'image', type: 'image/avif', href: closeWall.src });
  document.head.append(surface);
}
function fetchNeighbours(id: Place): void {
  const at = everyPhoto.indexOf(id);
  fetchAhead(everyPhoto[at + 1]);
  fetchAhead(everyPhoto[at - 1]);
}

/** Everything about the page except the photograph itself. */
function dress(id: Place): void {
  const series = parentOf(id);
  const back = one<HTMLAnchorElement>('.back', photoEl);
  back.href = address(series);
  one('span', back).textContent = series ? 'Back to the series' : 'Back to the wall';
  const at = everyPhoto.indexOf(id);
  arrows(photoEl, at > 0, at < everyPhoto.length - 1);
}

/** Puts a photograph on its page, and says which pictures to wait for. `direction` slides it in from that side. */
function showPhoto(id: Place, direction = 0): HTMLImageElement[] {
  const panes = all('.pane', photoEl);
  const page = pages.get(id)!.content.cloneNode(true) as DocumentFragment;
  const next = [...page.children] as HTMLElement[];
  const [picture, story] = next;
  // It starts outside the window, where a lazy picture would wait until it has slid in.
  for (const img of all<HTMLImageElement>('img', picture)) img.loading = 'eager';
  for (const img of all<HTMLImageElement>('.molding', picture)) img.decoding = 'sync';
  const photo = underlay(picture, id);
  wire(picture, story);
  dress(id);

  panes.forEach((pane, i) => {
    // Pressed again on the way: what was already leaving goes at once.
    const old = [...pane.children] as HTMLElement[];
    const leaving = old.pop();
    old.forEach((el) => el.replaceWith());
    pane.append(next[i]);
    if (!leaving) return;
    if (!direction) return leaving.replaceWith();
    leaving.inert = true;
    leaving.getAnimations().forEach((animation) => animation.cancel());
    slide(leaving, next[i], direction, i === 0);
  });
  if (!direction) photoEl.scrollTop = 0;
  panes[1].scrollTop = 0;

  // The large picture first, then the ones beside it.
  ready(one<HTMLImageElement>('.opening img:last-child', picture), 3000).then(() => {
    if (place === id) fetchNeighbours(id);
  });
  return [photo, ...all<HTMLImageElement>(`.molding.${finish}`, picture)];
}

const landing = way(LAND);
function slide(old: HTMLElement, next: HTMLElement, direction: number, isPicture: boolean): void {
  const gone = () => old.replaceWith();
  if (still()) {
    // The new picture comes up over the old one. The story leaves first, so two texts never mix.
    next.style.zIndex = '1';
    if (!isPicture) old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
    next
      .animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: isPicture ? 460 : 320,
        delay: isPicture ? 0 : 160,
        easing: 'ease-out',
        fill: 'backwards',
      })
      .finished.then(() => {
        gone();
        next.style.zIndex = '';
      })
      .catch(() => {});
    return;
  }
  const duration = (landing.length * 1000) / 60;
  const along = (from: number) => landing.map((x) => ({ transform: `translateX(${direction * (from - x) * 100}%)` }));
  next.animate(along(1), { duration });
  old.animate(along(0), { duration, fill: 'forwards' }).finished.then(gone).catch(() => {});
}

// ---- going from place to place ----

const titles = document.title.split(' · ');
const siteTitle = titles[titles.length - 1];
const titleOf = (at: Place) =>
  at === WALL ? 'Gallery' : (pages.get(at)?.dataset.title ?? one('h1', roomEls.get(at)).textContent!);

/** Shows a place, and says which pictures to wait for. */
function show(next: Place): HTMLImageElement[] {
  const last = place;
  place = next;
  document.title = `${titleOf(next)} · ${siteTitle}`;

  photoEl.hidden = !isPhoto(next);
  // Once shown, the wall stays in place behind the rest, so it is there at once when you return.
  if (next === WALL) wallEl.hidden = false;
  wallEl.inert = next !== WALL;
  roomEls.forEach((el, id) => (el.hidden = id !== next));

  if (isPhoto(next)) {
    const pictures = showPhoto(next);
    one('.back', photoEl).focus({ preventScroll: true });
    return pictures;
  }
  // Stand in front of what you came from.
  const el = elOf(next);
  const here = works(el);
  const from = here.find((work) => idOf(work) === last || idOf(work) === parentOf(last));
  if (next === WALL) wall.place(from ? here.indexOf(from) : Math.max(0, wall.at));
  else {
    rooms.get(next)!.place(from ? here.indexOf(from) + 1 : 0);
    if (!from) one('.back', el).focus({ preventScroll: true });
  }
  from?.focus({ preventScroll: true });
  return [];
}

/** The photograph as it hangs in a room or on the wall, if it hangs there by itself. */
const hanging = (at: Place, photo: Place) =>
  elOf(at).querySelector<HTMLElement>(`.work[data-id="${photo}"] > .frame`);

/** Shows a place, with the photograph itself travelling between the wall and its page. */
function travel(next: Place): void {
  const last = place;
  if (next === last) return;
  if (!document.startViewTransition || document.hidden) return void show(next);

  const travels = !still() && isPhoto(last) !== isPhoto(next);
  const from = travels ? (isPhoto(last) ? shownPhoto() : hanging(last, next)) : null;
  let to: HTMLElement | null = null;
  if (from) from.style.viewTransitionName = 'photo';
  const transition = document.startViewTransition(async () => {
    if (from) from.style.viewTransitionName = '';
    const pictures = show(next);
    if (from) to = isPhoto(next) ? shownPhoto() : hanging(next, last);
    if (to) to.style.viewTransitionName = 'photo';
    await Promise.all(pictures.map((img) => ready(img, 300)));
  });
  // Going on before it is over skips the rest of it, which is fine.
  transition.ready.catch(() => {});
  transition.finished
    .catch(() => {})
    .finally(() => {
      if (to) to.style.viewTransitionName = '';
    });
}

/** What the browser remembers with each address: the place, and the one the visitor came from. */
interface Step {
  place: Place;
  from?: Place;
}
const step = () => history.state as Step | null;

function enter(next: Place): void {
  history.pushState({ place: next, from: place } satisfies Step, '', address(next));
  travel(next);
}

/** From one photograph to the next, on its page. The browser's Back still leads to the wall. */
function turn(direction: number): void {
  const next = everyPhoto[everyPhoto.indexOf(place) + direction];
  if (!next) return;
  history.replaceState({ ...step(), place: next } satisfies Step, '', address(next));
  place = next;
  document.title = `${titleOf(next)} · ${siteTitle}`;
  showPhoto(next, direction);
  live.textContent = titleOf(next);
}

function back(): void {
  const parent = parentOf(place);
  if (step()?.from === parent) return history.back();
  history.replaceState({ ...step(), place: parent } satisfies Step, '', address(parent));
  travel(parent);
}

addEventListener('popstate', () => travel(step()?.place ?? WALL));

gallery.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const link = target.closest<HTMLAnchorElement>('.work, .back');
  if (link) {
    // A new tab or window is the browser's to open.
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    return link.classList.contains('back') ? back() : enter(idOf(link));
  }
  const dot = target.closest<HTMLElement>('[data-stop]');
  if (dot) return walking()?.go(Number(dot.dataset.stop) + (place === WALL ? 0 : 1));
  const arrow = target.closest<HTMLElement>('[data-step]');
  if (arrow) {
    const direction = Number(arrow.dataset.step);
    if (isPhoto(place)) turn(direction);
    else walking()?.step(direction);
  }
});

// A pointer on a photograph is a visitor about to open it.
gallery.addEventListener('pointerover', (e) => {
  fetchAhead((e.target as HTMLElement).closest<HTMLElement>('.work')?.dataset.id);
});

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape' && place !== WALL) return back();
  const walk = walking();
  if (walk && (e.key === 'Home' || e.key === 'End')) {
    e.preventDefault();
    return walk.go(e.key === 'Home' ? 0 : Infinity);
  }
  const direction = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  // The arrows also change a choice of size or frame.
  if (!direction || (e.target as HTMLElement).matches('input')) return;
  e.preventDefault();
  // A held key walks on, without running far ahead.
  if (e.repeat && walk?.far) return;
  if (!walk) return turn(direction);
  (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.work')?.blur();
  walk.step(direction);
});

// ---- arriving ----

motionSwitch(one<HTMLButtonElement>('#motion'), gallery);
if (step()?.place !== place) history.replaceState({ place } satisfies Step, '');

if (isPhoto(place)) {
  wire(one('.picture', photoEl), one('.story', photoEl));
  dress(place);
  ready(one<HTMLImageElement>('.opening img', photoEl), 5000).then(() => {
    if (isPhoto(place)) fetchNeighbours(place);
  });
} else if (place !== WALL) {
  rooms.get(place)!.place(0);
} else {
  arrive();
}

/** The lamps come up while you walk the last steps to the first photograph. */
async function arrive(): Promise<void> {
  const rail = one('.rail', wallEl);
  if (!still()) {
    rail.style.scrollSnapType = 'none';
    rail.scrollLeft = one('.spot', rail).offsetWidth * 0.85;
  }
  wall.paint();
  // Keep it dark until there is something to light, but not for long.
  const lights = one('#dark').getAnimations()[0];
  const first = [...one('.frame', wallEl).querySelectorAll('img')];
  if (first.some((img) => !img.complete)) {
    lights?.pause();
    await Promise.all(first.map((img) => ready(img, 2500)));
    lights?.play();
  }
  if (!still()) setTimeout(() => !wall.busy && place === WALL && wall.go(0, ARRIVE), 200);
}
