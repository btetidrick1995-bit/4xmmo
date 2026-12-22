import type { ButtonPress } from '../buttons.ts';
import type { Picture } from '../render3d/portraits.ts';
import { def, kindDef } from '../sim/kinds.ts';
import type { KindId } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { barsFor, brokenOn, offered, shipShown, topicOpen, topicsShown } from '../upgrades.ts';
import type { Bar, Card } from '../upgrades.ts';

// The refit screen: a whole page for one ship, where a player's gold is spent. It shows their own
// ship, or one they might change her for. This writes everything on the page but the ship: the tabs,
// the labels, and the board at the foot. render3d/yard.ts draws the ship and puts the labels
// where they belong on her. How it looks is in src/refit.css.

type PictureOf = (of: Picture) => string;

const gold = (n: number) => `<i class="coin"></i>${n.toLocaleString('en-GB')}`;
/** What makes something on the page a button: events.ts reads it when it is clicked. */
const does = (press: ButtonPress) => `data-press='${JSON.stringify(press)}'`;
/** How long what was bought is shown for, in milliseconds. */
const PRIZE_MS = 3000;

/** A strength as a bar: what both ships have, and then what is gained in green or lost in red. */
function bar({ what, was, is }: Bar): string {
  const width = (share: number) => `style="width:${(share * 100).toFixed(0)}%"`;
  return `<span class="bar">${what}<span class="track"><i class="same" ${width(Math.min(was, is))}></i><i class="${is >= was ? 'more' : 'less'}" ${width(Math.abs(is - was))}></i></span></span>`;
}

/** A price: a button with the price, or how near the player is to being able to pay it. */
function priceTag(price: number, have: number): string {
  if (have >= price) return `<span class="buy">${gold(price)}</span>`;
  return `<span class="saving"><i style="width:${((have / price) * 100).toFixed(0)}%"></i><span>${gold(price - have)} to go</span></span>`;
}

/** What is shown for a moment over the middle of the view when something is bought, as HTML. */
function prizeFor(card: Card, pictureOf: PictureOf): string {
  const coins = Array.from({ length: 14 }, (_, i) => `<i class="coin" style="--turn:${(i * 360) / 14}deg;--far:${150 + (i % 3) * 45}px"></i>`).join('');
  return (
    `<div class="prize${card.bars ? ' ship' : ''}"><div class="rays"></div>${coins}<img src="${pictureOf(card.picture)}" alt="" />` +
    `<div class="banner"><small>${card.bars ? 'You now command the' : 'Fitted'}</small>${card.name}</div></div>`
  );
}

/** Her own ship, and each she can be changed for. */
function tabsFor(s: State): string {
  const own = s.me.ship.kind;
  const kinds: (KindId | null)[] = [null, ...((def(s.me.ship, 'hull').upgradeTo ?? []) as KindId[])];
  return kinds
    .map((k) => `<button class="${k === s.refit!.looking ? 'chosen' : ''}" ${does({ do: 'look', kind: k })}>${kindDef(k ?? own).name}<small>${k ? gold(kindDef(k).hull!.price!) : 'Your ship'}</small></button>`)
    .join('');
}

/** The labels. One has a coin on it if there is something under it that the player can pay for. */
function labelsFor(s: State, pictureOf: PictureOf): string {
  return topicsShown(s).map((t) => {
    const cheapest = Math.min(t.card?.price ?? Infinity, ...t.dots.map((d) => t.one(d.mount)?.price ?? Infinity));
    return `<div class="label ${t.key}"><div class="line"></div><button ${does({ do: 'open', topic: t.key })}><img src="${pictureOf(t.picture)}" alt="" draggable="false" />${t.title}${cheapest <= s.me.gold ? '<i class="coin"></i>' : ''}</button></div>`;
  }).join('');
}

/** A mark on each thing that is broken, and then a ring round each gun of the open label, which is seen when its dot is chosen or pointed at. yard.ts puts them in place in this order. */
function marksFor(s: State): string {
  return (
    brokenOn(shipShown(s)).map((b) => `<div class="pin"><div class="mark broken" data-tip="${b.name}">✕</div></div>`).join('') +
    (topicOpen(s)?.dots ?? []).map((d) => `<div class="pin"><div class="mark gun" data-ring="${d.mount}"></div></div>`).join('')
  );
}

/** The foot of the page: her name, or what there is to say of the open label, or of a ship for sale. */
function footFor(s: State): string {
  const { looking, gun } = s.refit!;
  const { me } = s;
  const ship = shipShown(s);
  const card = offered(s);
  const t = topicOpen(s);
  const button = (label: string) => (card ? `<button class="offer" ${does({ do: 'buy' })}${me.gold < card.price! ? ' disabled' : ''}><small>${label}</small>${priceTag(card.price!, me.gold)}</button>` : '');
  if (!t && looking) return `<div class="board"><h3>${kindDef(looking).name}</h3><div class="bars">${barsFor(me.ship, looking).map(bar).join('')}</div>${button('With her own guns and sails')}</div>`;
  if (!t) {
    const left = ship.health.hp / def(ship, 'health').max;
    return `<div class="name-plate">${kindDef(ship.kind).name}<div class="hull-left${left < 0.35 ? ' low' : ''}"><i style="width:${left * 100}%"></i></div></div>`;
  }
  const rows = [...new Set(t.dots.map((d) => d.row))];
  const dots = rows.map((row) => `<span>${row}${t.dots.filter((d) => d.row === row).map((d) => `<button class="dot ${d.look}${d.mount === gun ? ' chosen' : ''}" data-gun="${d.mount}" ${does({ do: 'gun', mount: d.mount })} data-tip="${d.name}">${d.look === 'broken' ? '✕' : ''}</button>`).join('')}</span>`).join('');
  const count = t.card?.commands.length ?? 0;
  const label = gun !== null ? 'Upgrade this one' : !t.dots.length ? 'Upgrade' : count === t.dots.length ? `Upgrade all ${count}` : `Upgrade the other ${count}`;
  // With nothing better to be had, it says so in place of a price.
  const best = !looking && !card && t.key !== 'hull' && t.key !== 'tube' ? '<p>The best there is</p>' : '';
  return `<div class="board"><button class="close" ${does({ do: 'back' })}>✕</button><div><h3>${t.heading}</h3>${t.text ? `<p>${t.text}</p>` : ''}<div class="facts">${t.facts.join('')}</div>${dots ? `<div class="guns">${dots}</div>` : ''}</div>${button(label)}${best}</div>`;
}

/** What each part of the page is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<Element, string>();
function write(page: HTMLElement, part: string, html: string): void {
  const el = page.querySelector(part)!;
  if (shown.get(el) === html) return;
  shown.set(el, html);
  el.innerHTML = html;
}

/** Write the page as the state has it. `pictureOf` gives the address of a picture. */
export function writeRefit(page: HTMLElement, s: State, pictureOf: PictureOf): void {
  const { topic, prize } = s.refit!;
  page.classList.toggle('looking-in', topic !== null);
  write(page, '.tabs', tabsFor(s));
  write(page, '.purse', `${gold(s.me.gold)}<button ${does({ do: 'shut' })}>Set sail</button>`);
  write(page, '.labels', labelsFor(s, pictureOf));
  write(page, '.marks', marksFor(s));
  write(page, '.foot', footFor(s));
  write(page, '.won', prize && s.now - prize.at < PRIZE_MS ? `<!-- ${prize.at} -->${prizeFor(prize.card, pictureOf)}` : '');
}
