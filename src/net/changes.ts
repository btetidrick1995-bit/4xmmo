import type { Component, Entity } from '../sim/entities.ts';
import type { Game, GameEvent, Player } from '../sim/game.ts';
import { counting, FIELDS, mayKnow, playersOf, resting, rounded, stands } from './wire.ts';
import type { Snapshot, Update, WirePlayer } from './wire.ts';

// Sending only what has changed. The server keeps one ledger of what every entity last looked
// like, and when each part of it last changed. For each client it keeps only when that client was
// last told of each entity, so what to send is whatever has changed since. The client keeps the
// whole picture and lays each message over it. Messages arrive in order or not at all (it is one
// WebSocket), so nothing has to be acknowledged or sent twice.

type Field = Component | 'kind' | 'owner';

/** One entity in the ledger. */
interface Row {
  entity: Entity;
  /** Each field as it is sent, and the number of the snapshot it last changed at. 'null' is a field it no longer has. */
  fields: Map<Field, { text: string; changed: number }>;
  /** The latest of those. */
  changed: number;
}

/** When a client was last told of each entity, by id, and what it was last told of the players. */
export interface Told {
  entities: Map<number, number>;
  players: string;
}

export const toldNothing = (): Told => ({ entities: new Map(), players: '' });

/** What the server last saw of everything, kept once for all its clients. */
export class Ledger {
  private rows = new Map<number, Row>();
  private players = '';
  /** Counts the snapshots. */
  private now = 0;

  /** Look the whole world over, and note what has changed since the last time. Done once for each snapshot, however many clients there are. */
  look(game: Game): void {
    this.now++;
    const here = new Set<number>();
    for (const e of game.entities) {
      if (e.removed) continue;
      here.add(e.id);
      let row = this.rows.get(e.id);
      if (!row) this.rows.set(e.id, (row = { entity: e, fields: new Map(), changed: 0 }));
      row.entity = e;
      const owner = row.fields.get('owner')?.text;
      for (const k of FIELDS) this.note(row, k, k === 'kind' || k === 'owner' ? e[k] : resting(e, k, game.time));
      // Whoever it belongs to now may be told things that the last owner was told and they were not.
      if (owner !== row.fields.get('owner')?.text) for (const f of row.fields.values()) f.changed = this.now;
    }
    for (const id of this.rows.keys()) if (!here.has(id)) this.rows.delete(id);
    this.players = rounded(playersOf(game));
  }

  private note(row: Row, k: Field, value: unknown): void {
    const was = row.fields.get(k);
    if (value === undefined && !was) return;
    const text = value === undefined ? 'null' : rounded(value);
    if (was?.text === text) return;
    row.fields.set(k, { text, changed: this.now });
    row.changed = this.now;
  }

  /** The message that brings one client up to date, as text, and a note in `told` that it has been. */
  tell(game: Game, who: Player, told: Told, tick: number, ack: number, events: GameEvent[]): string {
    const changed: string[] = [];
    for (const [id, row] of this.rows) {
      const last = told.entities.get(id);
      if (last !== undefined && row.changed <= last) continue;
      let text = '';
      for (const [k, f] of row.fields) {
        if (last === undefined ? f.text === 'null' : f.changed <= last) continue;
        if (k !== 'kind' && k !== 'owner' && !mayKnow(row.entity, k, who)) continue;
        text += `,"${k}":${f.text}`;
      }
      told.entities.set(id, this.now);
      if (text) changed.push(`{"id":${id}${text}}`);
    }
    const gone: number[] = [];
    for (const id of told.entities.keys()) {
      if (this.rows.has(id)) continue;
      gone.push(id);
      told.entities.delete(id);
    }
    const players = this.players === told.players ? '' : `,"players":${this.players}`;
    told.players = this.players;
    return `{"t":"snap","tick":${tick},"time":${rounded(game.time)},"you":${who.id},"ack":${ack}${players},"changed":[${changed.join()}],"gone":[${gone.join()}],"events":${rounded(events)}}`;
  }
}

/** A client's picture of the world, built up from what it has been told. */
export class Picture {
  private entities = new Map<number, Entity>();
  private players: WirePlayer[] = [];
  private standing: Entity[] = [];
  private moving: Entity[] = [];

  /** Lay a message over the picture. What comes back is the whole of it, and is not changed by the messages after it. */
  add(update: Update): Snapshot {
    let anyStanding = false;
    const touch = (e: Entity) => { if (stands(e)) anyStanding = true; };
    for (const change of update.changed) {
      const was = this.entities.get(change.id);
      const next = { ...was, ...change } as Entity & Record<string, unknown>;
      for (const k of Object.keys(change)) if (next[k] === null) delete next[k];
      this.entities.set(change.id, next);
      touch(next);
    }
    for (const id of update.gone) {
      const was = this.entities.get(id);
      if (was) touch(was);
      this.entities.delete(id);
    }
    if (update.players) this.players = update.players;
    if (update.changed.length || update.gone.length) {
      // Oldest first, as the server has them, whatever order they were heard of in.
      const all = [...this.entities.values()].sort((a, b) => a.id - b.id);
      this.moving = all.filter((e) => !stands(e));
      // The same list as before unless something in it has changed, so that whoever works things out from it can tell.
      if (anyStanding) this.standing = all.filter(stands).map((e) => counting(e, update.time));
    }
    const { tick, time, you, ack, events } = update;
    return { tick, time, you, ack, events, players: this.players, standing: this.standing, entities: this.moving.map((e) => counting(e, time)) };
  }
}
