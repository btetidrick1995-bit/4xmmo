import { createHash } from 'node:crypto';
import pg from 'pg';
import type { ItemId } from '../src/sim/items.ts';
import type { Entity } from '../src/sim/entities.ts';

// What outlives a server restart, and where it is kept. The game runs from
// memory; this is read when the server starts and when someone signs in, and
// written every few seconds and when someone leaves.

type Items = Partial<Record<ItemId, number>>;

/** A player as they were when last seen. */
export interface SavedShip {
  cls: string;
  x: number;
  y: number;
  heading: number;
  hp: number;
  hold: Items;
  mooring: { harbor: number; berth: number } | null;
  /** The gun on each of her mounts, by id, in the order of her kind's mounts, with null for a mount that is empty. A save from before guns could be changed has none, and she then carries what her kind does as standard. */
  guns?: (string | null)[];
  /** The cloth of her sails and her rudder, each by its id. A save from before parts could be changed has none, and she then has what her kind does as standard. */
  parts?: { cloth?: string; rudder?: string };
}

export interface SavedPlayer {
  kills: number;
  /** Every ship they own. Never empty. */
  ships: SavedShip[];
  /** Which of `ships` they are aboard, or were last aboard. */
  current: number;
  /** Their body: where it is, how it fares and what it carries. Aboard, it is on the ship `current` names. */
  person: { x: number; y: number; heading: number; hp: number; pack: Items; place: SavedPlace };
}

/** Where a saved body is. One in the water is saved as ashore, and found to be swimming when the world next steps. */
export type SavedPlace = { at: 'helm' } | { at: 'deck'; x: number; y: number } | { at: 'ashore' };

/**
 * A saved player as it was read from the store, if it is in the form above. One in a form
 * that is no longer written is taken as no save at all, and that player starts afresh.
 */
export function readPlayer(state: unknown): SavedPlayer | null {
  const s = state as Partial<SavedPlayer> | null;
  return s && Array.isArray(s.ships) && s.ships.length > 0 && s.person?.place ? (s as SavedPlayer) : null;
}

/** The parts of the world that players have changed. */
export interface SavedWorld {
  nextId: number;
  /** Everything built or planned, as entities. */
  buildings: Entity[];
}

/** A saved world as it was read from the store, if it is in the form above. One in a form that is no longer written is taken as no save at all. */
function readWorld(data: unknown): SavedWorld | null {
  const w = data as Partial<SavedWorld> | null;
  return w && Array.isArray(w.buildings) && typeof w.nextId === 'number' ? (w as SavedWorld) : null;
}

export interface Account {
  id: number;
  name: string;
  state: SavedPlayer | null;
}

export interface Store {
  init(): Promise<void>;
  /** Find the account this secret belongs to, or open one. */
  account(token: string, name: string): Promise<Account>;
  savePlayer(id: number, state: SavedPlayer): Promise<void>;
  loadWorld(): Promise<SavedWorld | null>;
  saveWorld(world: SavedWorld): Promise<void>;
  close(): Promise<void>;
}

/** Only a fingerprint of the secret is kept, so the database alone cannot sign anyone in. */
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

/** Forgets everything when the process ends. For tests. */
export class MemoryStore implements Store {
  private accounts = new Map<string, { id: number; name: string; state: unknown }>();
  private world: unknown = null;
  async init(): Promise<void> {}
  async account(token: string, name: string): Promise<Account> {
    const key = fingerprint(token);
    let a = this.accounts.get(key);
    if (!a) this.accounts.set(key, (a = { id: this.accounts.size + 1, name, state: null }));
    return { ...a, state: readPlayer(a.state) };
  }
  /** Kept as whatever it was given, so a check can hand it a player in a form that is no longer read. */
  async savePlayer(id: number, state: unknown): Promise<void> {
    for (const a of this.accounts.values()) if (a.id === id) a.state = structuredClone(state);
  }
  async loadWorld(): Promise<SavedWorld | null> {
    return readWorld(this.world);
  }
  /** Kept as whatever it was given, so a check can hand it a world in a form that is no longer read. */
  async saveWorld(world: unknown): Promise<void> {
    this.world = structuredClone(world);
  }
  async close(): Promise<void> {}
}

export class PostgresStore implements Store {
  private pool: pg.Pool;
  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 4 });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id          SERIAL PRIMARY KEY,
        token_hash  TEXT NOT NULL UNIQUE,
        name        TEXT NOT NULL,
        state       JSONB,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        seen_at     TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS world (
        key         TEXT PRIMARY KEY,
        data        JSONB NOT NULL,
        saved_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );`);
  }

  async account(token: string, name: string): Promise<Account> {
    // One statement, so two sign-ins with the same new secret cannot open two accounts.
    const r = await this.pool.query(
      `INSERT INTO accounts (token_hash, name) VALUES ($1, $2)
       ON CONFLICT (token_hash) DO UPDATE SET seen_at = now()
       RETURNING id, name, state`,
      [fingerprint(token), name],
    );
    return { id: r.rows[0].id, name: r.rows[0].name, state: readPlayer(r.rows[0].state) };
  }

  async savePlayer(id: number, state: SavedPlayer): Promise<void> {
    await this.pool.query('UPDATE accounts SET state = $2, seen_at = now() WHERE id = $1', [id, JSON.stringify(state)]);
  }

  async loadWorld(): Promise<SavedWorld | null> {
    const r = await this.pool.query("SELECT data FROM world WHERE key = 'main'");
    return readWorld(r.rows[0]?.data);
  }

  async saveWorld(world: SavedWorld): Promise<void> {
    await this.pool.query(
      `INSERT INTO world (key, data) VALUES ('main', $1)
       ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, saved_at = now()`,
      [JSON.stringify(world)],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
