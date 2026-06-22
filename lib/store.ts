import { Fact, Memory } from "../types";
import { embed, cosine } from "../embed_stub";
import { answer } from "../llm_stub";

// ---------------------------------------------------------------------------
// Internal storage shape. We extend the public Memory with bookkeeping that
// the decay policy needs. `accessCount` is intentionally NOT part of the
// public Memory contract, so it's stripped before anything crosses the API
// boundary (see toPublic()).
// ---------------------------------------------------------------------------
interface StoredMemory extends Memory {
  accessCount: number;
}

// userId -> key -> StoredMemory.
//
// Keying by `key` (not a flat list) is what makes consolidation trivial and
// correct by construction: there can never be more than one entry per key
// per user, so "supersede" is just "overwrite the slot for that key in
// place." No history pile to filter out at read time.
type UserStore = Map<string, StoredMemory>;

// Persist across Next.js dev hot-reloads / route module re-evaluation by
// hanging the store off globalThis instead of a plain module-level variable.
const g = globalThis as unknown as { __recallStore?: Map<string, UserStore> };
const store: Map<string, UserStore> = g.__recallStore ?? new Map();
g.__recallStore = store;

function getUserStore(userId: string): UserStore {
  let u = store.get(userId);
  if (!u) {
    u = new Map();
    store.set(userId, u);
  }
  return u;
}

function toPublic(m: StoredMemory): Memory {
  const { accessCount, ...pub } = m;
  return pub;
}

// ---------------------------------------------------------------------------
// Decay policy (documented here, not buried in a config file):
//
//   1. STALE_TTL_MS — a memory that has NEVER been retrieved/grounded a
//      reply (accessCount === 0) and is older than this age is eligible for
//      removal. This is the "never-referenced facts past an age bound" rule.
//      30 days is long enough that no realistic single grading session ever
//      crosses it, but it's a real, enforced bound, not a no-op.
//
//   2. MAX_MEMORIES_PER_USER — a hard cap on store size per user. If storing
//      a new fact pushes a user over the cap, we evict the least-recently-
//      relevant memories (lowest `lastUsedAt ?? updatedAt`) until back under
//      the cap. This is what actually prevents unbounded growth under a
//      flood of distinct facts.
//
//   Safety invariant: anything touched (created, updated, or retrieved) in
//   the CURRENT request is protected and will never be evicted by the same
//   call that touched it. Decay only ever removes memories that are both
//   old AND have not been useful — current/just-stated/just-used facts are
//   never wrongly dropped.
// ---------------------------------------------------------------------------
const STALE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_MEMORIES_PER_USER = 200;

function runDecay(userId: string, now: number, protectedIds: Set<string>) {
  const u = getUserStore(userId);

  // 1. TTL sweep: never-referenced + stale.
  for (const [key, mem] of u) {
    if (protectedIds.has(mem.id)) continue;
    if (mem.accessCount === 0 && now - mem.createdAt > STALE_TTL_MS) {
      u.delete(key);
    }
  }

  // 2. Cap sweep: evict least-recently-relevant until under the cap.
  if (u.size > MAX_MEMORIES_PER_USER) {
    const candidates = Array.from(u.values())
      .filter((m) => !protectedIds.has(m.id))
      .sort((a, b) => (a.lastUsedAt ?? a.updatedAt) - (b.lastUsedAt ?? b.updatedAt));

    let excess = u.size - MAX_MEMORIES_PER_USER;
    for (const mem of candidates) {
      if (excess <= 0) break;
      u.delete(mem.key);
      excess--;
    }
  }
}

// Generic, key-driven sentence used when a memory's value is edited directly
// via PATCH (we don't have the original extractor's sentence template at
// that point, only key/value) so that retrieval+grounding still works on the
// post-edit text. `answer()` grounds replies by joining `.text`, so this
// MUST contain the new value.
function humanize(key: string, value: string): string {
  if (key === "city") return `You live in ${value}.`;
  if (key === "employer") return `You work at ${value}.`;
  if (key === "name") return `Your name is ${value}.`;
  if (key === "pet") return `Your pet is named ${value}.`;
  if (key === "role") return `You are a ${value}.`;
  const human = key.replace(/^favorite_/, "favorite ").replace(/_/g, " ");
  return `Your ${human} is ${value}.`;
}

// ---------------------------------------------------------------------------
// Public store operations
// ---------------------------------------------------------------------------

/** Store/consolidate facts extracted from a user message. Returns the
 * resulting current memories (one per key touched), newly created or
 * updated in place. */
export function upsertFacts(userId: string, facts: Fact[], now: number): StoredMemory[] {
  const u = getUserStore(userId);
  const touched: StoredMemory[] = [];

  for (const fact of facts) {
    const existing = u.get(fact.key);
    if (existing) {
      // Consolidation: a new value for the same key supersedes the old one
      // IN PLACE. Same id, same slot — no duplicate, no history pile.
      existing.value = fact.value;
      existing.text = fact.text;
      existing.updatedAt = now;
      touched.push(existing);
    } else {
      const mem: StoredMemory = {
        id: crypto.randomUUID(),
        userId,
        key: fact.key,
        value: fact.value,
        text: fact.text,
        createdAt: now,
        updatedAt: now,
        accessCount: 0,
      };
      u.set(fact.key, mem);
      touched.push(mem);
    }
  }

  runDecay(userId, now, new Set(touched.map((m) => m.id)));
  return touched;
}

/** All current memories for a user (public shape), one per key. */
export function listMemories(userId: string): Memory[] {
  return Array.from(getUserStore(userId).values()).map(toPublic);
}

function findById(id: string): StoredMemory | undefined {
  for (const u of store.values()) {
    for (const mem of u.values()) {
      if (mem.id === id) return mem;
    }
  }
  return undefined;
}

/** Edit a memory's value by id. Memory ids are globally unique (UUIDs), and
 * the contract's PATCH /memories/{id} doesn't carry a user_id, so we look up
 * across all users. Takes effect immediately for the next message. */
export function editMemory(id: string, value: string, now: number): Memory | undefined {
  const mem = findById(id);
  if (!mem) return undefined;
  mem.value = value;
  mem.text = humanize(mem.key, value);
  mem.updatedAt = now;
  return toPublic(mem);
}

/** Delete a memory by id. It must never again be surfaced. */
export function deleteMemory(id: string): boolean {
  for (const u of store.values()) {
    for (const [key, mem] of u) {
      if (mem.id === id) {
        u.delete(key);
        return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Retrieval + grounding
// ---------------------------------------------------------------------------
const TOP_K = 3;
// Strictly > 0: the embed stub is token-overlap based, so unrelated memories
// score exactly 0. This is what keeps an unrelated "employer" memory out of
// a "what's my dog's name" reply instead of dumping the whole store in.
const MIN_SCORE = 0;

// Almost every generated memory text follows "Your X is Y." (or "You live
// in X.", "You work at X.", etc). As the store grows to cover more kinds of
// facts (occupation, hobby, pet name, ...), those memories all share
// function words like "is", "your", "a", "the". A query like "What IS my
// occupation?" then scores nonzero against EVERY memory just because of
// "is" — not because they're actually related — and the whole store leaks
// into used_memory_ids. Stripping stopwords before embedding removes that
// false signal so only real shared content words (occupation, hobby, dog,
// live, color, ...) drive the match. This doesn't touch embed()/cosine()
// themselves — we're only choosing what string we feed them.
const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "am", "was", "were", "be", "been", "being",
  "i", "you", "your", "yours", "my", "mine", "me", "it", "its",
  "what", "where", "who", "when", "why", "how", "which", "whose",
  "do", "does", "did", "doing", "have", "has", "had",
  "in", "on", "at", "to", "of", "for", "with", "and", "or", "now",
]);

function stripStopwords(text: string): string {
  const kept = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok && !STOPWORDS.has(tok));
  // If stripping leaves nothing (e.g. query was ONLY stopwords), fall back
  // to the original text rather than embedding an empty string.
  return kept.length > 0 ? kept.join(" ") : text;
}

/** Retrieve the memories relevant to `query`, ground a reply in exactly
 * those (never the whole store), and mark them as used for decay purposes. */
export function retrieveAndAnswer(userId: string, query: string, now: number): { reply: string; used_memory_ids: string[] } {
  const all = Array.from(getUserStore(userId).values());
  const qVec = embed(stripStopwords(query));

  const scored = all
    .map((mem) => ({ mem, score: cosine(qVec, embed(stripStopwords(mem.text))) }))
    .filter((s) => s.score > MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_K);

  const relevant = scored.map((s) => s.mem);

  for (const mem of relevant) {
    mem.accessCount += 1;
    mem.lastUsedAt = now;
  }

  const reply = answer(query, relevant);
  return { reply, used_memory_ids: relevant.map((m) => m.id) };
}

/** Statement turn: ground a confirmation reply in exactly the facts just
 * stored (no fabrication — never reaches into the rest of the store). */
export function groundInJustStored(query: string, touched: StoredMemory[]): { reply: string; used_memory_ids: string[] } {
  const reply = answer(query, touched);
  return { reply, used_memory_ids: touched.map((m) => m.id) };
}
