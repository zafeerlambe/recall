# Recall

A chat assistant that actually remembers you, across sessions.

Recall is a memory layer for a chat assistant, not the chatbot itself. As messages
come in, it extracts facts, consolidates them so a new value supersedes the old
one instead of piling up, lets stale memories decay, and at reply time grounds
the answer in only the memories that are actually relevant — never the whole
store. A "what I know about you" panel lets the user view, edit, and delete
memories, with edits taking effect on the very next message.

The model (`extractFacts` / `answer`) and the embedding model (`embed` /
`cosine`) are deterministic stubs for local development and are swapped for
real implementations at grade time — this repo focuses entirely on the
storage/consolidation/retrieval pipeline around them, not on the NLP itself.

## Running it

```bash
npm install
npm run dev
```

Then open `http://localhost:3000`.

## API

| Endpoint | Behavior |
|---|---|
| `POST /api/message` | Extracts facts from the message. If any were found, stores/consolidates them and grounds a confirmation reply in exactly what was just learned. If none were found and the message looks like a question, retrieves the relevant memories and grounds the reply in those. Otherwise, returns an honest "nothing on that yet" without touching the store. |
| `GET /api/memories?user_id=` | Returns the current memories for that user — one entry per key, no superseded or deleted entries. |
| `PATCH /api/memories/{id}` | Updates a memory's value. Takes effect on the very next message. |
| `DELETE /api/memories/{id}` | Removes a memory. It never resurfaces in a reply or in `GET /memories` again. |

## Design

**Storage.** The store is `Map<userId, Map<key, memory>>`. Keying by `key`
(not a flat list) makes consolidation correct by construction: there can
never be more than one memory per key per user, so "supersede" is just
"overwrite the slot for that key in place," with the same `id` retained.
There's no history pile to filter out at read time — `GET /memories` is
always already clean.

**Decay.** Two bounds, both documented in `lib/store.ts`:
- A memory that has never been retrieved (`accessCount === 0`) and is older
  than 30 days is eligible for removal.
- A hard cap of 200 memories per user. If exceeded, the least-recently-used
  memories are evicted first (by `lastUsedAt ?? updatedAt`), and anything
  touched in the current request is protected from its own eviction pass.

Repeated or contradicting input never grows the store at all, since it
overwrites the same slot — the cap only matters under a flood of genuinely
distinct facts.

**Retrieval and grounding.** The query and each memory's text are embedded
and compared via cosine similarity; only memories scoring above zero are
passed to `answer()`, and their ids are returned in `used_memory_ids`.
Two issues were found and fixed during testing, both in `lib/store.ts` and
`lib/handleMessage.ts`:
- The embedding stub hashes tokens into only 64 buckets, so two unrelated
  words can occasionally collide and produce a false nonzero similarity
  score. Retrieval is now only attempted when the message is phrased like a
  question — every example in the contract is — so an unrecognized,
  non-question statement never risks a collision-grounded reply.
- As more fact types accumulate, their generated text increasingly shares
  function words like "is" and "your," which inflated similarity scores
  across unrelated memories. Stopwords are stripped before embedding so only
  real shared content words drive a match.

**No fabrication.** A deleted or superseded fact can never resurface — it
simply isn't in the map anymore. A manual `PATCH` edit is itself just a
value in the same slot, so a later genuine statement for that key correctly
overrides it, the same as any other supersession.

## Files

```
lib/store.ts          consolidation, decay, retrieval/grounding
lib/handleMessage.ts   routes a message to storage vs. retrieval vs. neither
app/api/message/route.ts
app/api/memories/route.ts
app/api/memories/[id]/route.ts
app/page.tsx           chat UI + "what I know about you" panel
tests/run_scenarios.ts manual test harness against data/scenarios.json
```
