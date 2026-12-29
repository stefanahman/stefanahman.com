import { LAND, move, still, type Feel } from './motion';

/** Sets a style only when it changes, so what stands still costs nothing. */
const set = (el: HTMLElement, name: string, value: string) => {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
};

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Fetches the pictures of a stop that is about to be seen, and lets each one fade in if it is late. */
function wake(stop: HTMLElement | undefined): void {
  stop?.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((img) => {
    img.loading = 'eager';
    if (img.complete || !img.closest('.opening')) return;
    img.classList.add('late');
    const show = () => img.classList.remove('late');
    img.addEventListener('load', show, { once: true });
    img.addEventListener('error', show, { once: true });
  });
}

/**
 * A wall you walk along. Touch and trackpad use the browser's own scrolling, and
 * a mouse drag ends in a spring that keeps the speed you gave it. Arrows, keys
 * and dots slide the wall sideways, with the landing in motion.ts.
 */
export class Wall {
  /** The stop you stand at. */
  at = -1;
  /** The stop you are on your way to. */
  private to: number | null = null;
  private frame = 0;
  private speed = 0;
  private pull: number | undefined;

  private readonly stops: HTMLElement[];
  private readonly nearer: { el: HTMLElement; middle: number; rate: number }[];
  /** The scroll position of each stop, read once per window size so that a moving frame only writes. */
  private places: number[] = [];
  private middles: number[] = [];
  private half = 0;
  private bay = 1;
  private measured = '';

  private held = false;
  private dragged = false;
  private wheel = { at: 0, sum: 0, free: 0 };
  private painting = 0;

  constructor(
    private readonly rail: HTMLElement,
    private readonly onStop: (at: number) => void,
  ) {
    this.stops = [...rail.querySelectorAll<HTMLElement>('.spot')];
    this.nearer = [...rail.querySelectorAll<HTMLElement>('.bench, .lamp')].map((el) => ({
      el,
      middle: 0,
      rate: el.classList.contains('lamp') ? 0.06 : 0.3,
    }));

    rail.addEventListener('scroll', () => this.queue(), { passive: true });
    rail.addEventListener('pointerdown', (e) => this.grab(e));
    rail.addEventListener('touchstart', () => this.stop(), { passive: true });
    rail.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // The end of a drag is not a click on the photograph under the pointer.
    rail.addEventListener(
      'click',
      (e) => {
        if (!this.dragged) return;
        e.stopPropagation();
        e.preventDefault();
        this.dragged = false;
      },
      true,
    );
    rail.addEventListener('focusin', (e) => {
      const target = e.target as HTMLElement;
      const spot = target.closest<HTMLElement>('.spot');
      if (spot && target.matches(':focus-visible')) this.go(this.stops.indexOf(spot));
    });
    let size = this.size();
    new ResizeObserver(() => {
      const now = this.size();
      if (!rail.clientWidth || now === size) return;
      size = now;
      this.place(this.to ?? Math.max(0, this.at));
    }).observe(rail);
  }

  get moving(): boolean {
    return this.frame !== 0;
  }

  get busy(): boolean {
    return this.moving || this.held;
  }

  /** More than one stop left to go. */
  get far(): boolean {
    return this.moving && this.to !== null && Math.abs(this.to - this.at) > 1;
  }

  /** Whether there is somewhere else to go in this direction. */
  can(direction: number): boolean {
    this.measure();
    const here = this.places[this.at];
    return direction < 0 ? here > this.places[0] + 1 : here < this.places[this.places.length - 1] - 1;
  }

  /** On a wide window the first stops of a room can share one place. */
  shares(a: number, b: number): boolean {
    this.measure();
    return Math.abs(this.places[a] - this.places[b]) < this.bay * 0.3;
  }

  /** Stand at a stop, at once. */
  place(i: number): void {
    this.stop();
    this.measure();
    this.rail.scrollLeft = this.places[i];
    this.paint();
  }

  /** The next stop that is really somewhere else. */
  step(direction: number): void {
    const here = this.to ?? this.at;
    let next = here + direction;
    while (this.stops[next] && this.shares(next, here)) next += direction;
    this.go(next);
  }

  /** Slides to a stop. Pressed again on the way, it keeps its place and speed, so quick presses run together. */
  go(i: number, feel: Feel = LAND): void {
    const { rail } = this;
    this.measure();
    i = clamp(i, 0, this.stops.length - 1);
    this.wake(i);

    const to = this.places[i];
    const x = rail.scrollLeft;
    const bays = Math.abs(to - x) / this.bay;
    if (bays * this.bay < 0.5 && !this.moving) return;
    if (still()) return this.dissolve(i);

    // A long way takes longer, but not as much longer as it is far.
    const far = bays > 1 ? bays ** -0.35 : 1;
    const eased = { strength: feel.strength * far, onset: feel.onset * far };
    const it = { x, speed: this.speed, pull: this.moving ? (this.pull ?? x) : x };
    this.to = i;
    this.run((dt) => {
      move(it, to, dt, eased);
      this.speed = it.speed;
      this.pull = it.pull;
      return this.arrive(it.x, to);
    });
  }

  /** After a drag: a spring that takes over the speed of the hand. */
  private fling(i: number): void {
    i = clamp(i, 0, this.stops.length - 1);
    this.wake(i);
    const strength = 5.2;
    const to = this.places[i];
    let x = this.rail.scrollLeft;
    this.to = i;
    this.pull = undefined;
    this.run((dt) => {
      const h = dt / 4;
      for (let n = 0; n < 4; n++) {
        this.speed += (-strength * strength * (x - to) - 2 * strength * this.speed) * h;
        x += this.speed * h;
      }
      return this.arrive(x, to);
    });
  }

  private arrive(x: number, to: number): boolean {
    const there = Math.abs(x - to) < 0.4 && Math.abs(this.speed) < 6;
    this.rail.scrollLeft = there ? to : x;
    return there;
  }

  /** For less motion: the wall fades out here and fades in there. */
  private turn = 0;
  private dissolve(i: number): void {
    this.stop();
    this.to = i;
    const turn = ++this.turn;
    this.rail
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' })
      .finished.then((out) => {
        // Pressed again meanwhile: the later one takes over.
        if (turn === this.turn) {
          this.place(i);
          this.rail.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: 'ease-out' });
        }
        out.cancel();
      })
      .catch(() => {});
  }

  /** Runs `step` every frame until it says it has arrived. */
  private run(step: (dt: number) => boolean): void {
    cancelAnimationFrame(this.frame);
    this.rail.style.scrollSnapType = 'none';
    let last = performance.now();
    const tick = (now: number) => {
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      if (step(dt)) this.stop();
      else this.frame = requestAnimationFrame(tick);
      this.paint();
    };
    this.frame = requestAnimationFrame(tick);
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.speed = 0;
    this.pull = undefined;
    this.to = null;
    if (!this.held) this.rail.style.scrollSnapType = '';
  }

  private grab(e: PointerEvent): void {
    if (e.pointerType !== 'mouse' || e.button) return;
    this.dragged = false;
    const { rail } = this;
    const startX = e.clientX;
    let start = rail.scrollLeft;
    let lastX = startX;
    let lastTime = e.timeStamp;
    let on = false;

    const drag = (e: PointerEvent) => {
      if (!on) {
        if (Math.abs(e.clientX - startX) < 6) return;
        on = this.dragged = true;
        this.stop();
        this.held = true;
        start = rail.scrollLeft + (e.clientX - startX);
        rail.style.scrollSnapType = 'none';
        rail.classList.add('held');
        rail.setPointerCapture(e.pointerId);
      }
      const ms = Math.max(1, e.timeStamp - lastTime);
      this.speed = 0.6 * this.speed + ((0.4 * (lastX - e.clientX)) / ms) * 1000;
      lastX = e.clientX;
      lastTime = e.timeStamp;
      rail.scrollLeft = start - (e.clientX - startX);
    };
    const drop = (e: PointerEvent) => {
      rail.removeEventListener('pointermove', drag);
      removeEventListener('pointerup', drop);
      removeEventListener('pointercancel', drop);
      if (!on) return;
      this.held = false;
      rail.classList.remove('held');
      if (e.timeStamp - lastTime > 90) this.speed = 0;
      const from = this.nearest(start);
      const next = this.nearest(rail.scrollLeft + this.speed * 0.32);
      this.fling(next === from && Math.abs(this.speed) > 350 ? next + Math.sign(this.speed) : next);
      setTimeout(() => (this.dragged = false), 60);
    };
    rail.addEventListener('pointermove', drag);
    addEventListener('pointerup', drop);
    addEventListener('pointercancel', drop);
  }

  /** A mouse wheel turns up and down: one notch is one photograph. */
  private onWheel(e: WheelEvent): void {
    if (e.ctrlKey) return;
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) {
      if (this.moving) this.stop();
      return;
    }
    e.preventDefault();
    const now = e.timeStamp;
    if (now - this.wheel.at > 160) this.wheel.sum = 0;
    this.wheel.at = now;
    if (now < this.wheel.free) return;
    this.wheel.sum += e.deltaY;
    if (Math.abs(this.wheel.sum) > 30) {
      this.step(Math.sign(this.wheel.sum));
      this.wheel.sum = 0;
      this.wheel.free = now + 520;
    }
  }

  /** The pictures of this stop and the ones beside it, and a little later the one after those. */
  private later = 0;
  private wake(i: number): void {
    for (const n of [i, i + 1, i - 1]) wake(this.stops[n]);
    clearTimeout(this.later);
    this.later = window.setTimeout(() => wake(this.stops[i + 2]), 1500);
  }

  private size(): string {
    return `${this.rail.clientWidth}x${this.rail.clientHeight}`;
  }

  private measure(): void {
    const { rail } = this;
    const size = this.size();
    if (!rail.clientWidth || size === this.measured) return;
    this.measured = size;
    this.half = rail.clientWidth / 2;
    // The first stop is the introduction, which is not as wide as the others.
    this.bay = this.stops[this.stops.length - 1].offsetWidth;
    this.middles = this.stops.map((stop) => stop.offsetLeft + stop.offsetWidth / 2);
    // You stand in front of it with the wall at its beginning.
    this.middles[0] = Math.max(this.middles[0], this.half);
    const end = rail.scrollWidth - rail.clientWidth;
    this.places = this.middles.map((middle) => clamp(middle - this.half, 0, end));
    for (const thing of this.nearer) thing.middle = thing.el.offsetLeft + thing.el.offsetWidth / 2;
  }

  private nearest(x: number): number {
    let best = 0;
    let least = Infinity;
    this.places.forEach((place, i) => {
      const away = Math.abs(place - x);
      if (away < least - 1) {
        least = away;
        best = i;
      }
    });
    return best;
  }

  private queue(): void {
    this.painting ||= requestAnimationFrame(() => {
      this.painting = 0;
      this.paint();
    });
  }

  /** Sets the lights, the reflections and the nearer things for where you are now. */
  paint(): void {
    const { rail } = this;
    if (!rail.clientWidth) return;
    // The window changed size, so the old scroll position means another place now: stay where you stood.
    if (this.at >= 0 && this.size() !== this.measured) return this.place(this.to ?? this.at);
    this.measure();
    const x = rail.scrollLeft;
    const middle = x + this.half;
    const calm = still();
    this.stops.forEach((stop, i) => {
      const offset = (this.middles[i] - middle) / this.bay;
      const away = clamp((Math.abs(offset) - 0.06) / 0.8, 0, 1);
      set(stop, '--o', calm ? '0' : clamp(offset, -1.5, 1.5).toFixed(3));
      set(stop, '--d', (away * away * (3 - 2 * away)).toFixed(3));
    });
    if (!calm) {
      for (const { el, middle: own, rate } of this.nearer) {
        const offset = own - middle;
        if (Math.abs(offset) < this.half * 2.4) set(el, '--p', `${(offset * rate).toFixed(1)}px`);
      }
    }
    const at = this.nearest(x);
    if (at !== this.at) {
      this.at = at;
      this.wake(at);
      this.stops.forEach((stop, i) => stop.classList.toggle('on', i === at));
      this.onStop(at);
    }
  }
}
