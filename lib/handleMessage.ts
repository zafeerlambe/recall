import { extractFacts } from "../llm_stub";
import { answer } from "../llm_stub";
import { upsertFacts, retrieveAndAnswer, groundInJustStored } from "./store";

// The embed stub hashes tokens into only 64 buckets. With enough distinct
// vocabulary, two UNRELATED words can land in the same bucket by chance,
// producing a nonzero cosine score indistinguishable in magnitude from a
// genuine single-shared-word match (verified empirically: a real one-word
// overlap like "live" scores ~0.25, and a pure hash collision with no real
// overlap can also score ~0.22 — no threshold separates them safely).
//
// Rather than gamble on a score cutoff, we only run retrieval at all when
// the message actually looks like a question. Every query in the contract
// and README examples is phrased this way ("Where do I live?", "What's my
// dog's name?"), so real queries are unaffected. Casual statements that
// extractFacts didn't recognize (e.g. "I am moving", "its so great in
// india!") skip retrieval entirely instead of risking a collision-grounded
// reply, and get the same honest "nothing on that yet" fallback.
function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.endsWith("?")) return true;
  if (/\b(what|where|who|when|why|how|which|whose)\b/i.test(t)) return true;
  if (/^(is|are|do|does|did|can|could|will|would|should|tell me|remind me)\b/i.test(t)) return true;
  return false;
}

export function handleMessage(userId: string, text: string): { reply: string; used_memory_ids: string[] } {
  const now = Date.now();
  const facts = extractFacts(text);

  if (facts.length > 0) {
    // Statement: store/consolidate, then ground the confirmation in exactly
    // what was just learned (never the rest of the store).
    const touched = upsertFacts(userId, facts, now);
    return groundInJustStored(text, touched);
  }

  if (looksLikeQuestion(text)) {
    // Question: retrieve relevant memories via embed+cosine and ground the
    // reply in exactly those.
    return retrieveAndAnswer(userId, text, now);
  }

  // Neither a recognized fact nor a question — don't attempt retrieval at
  // all. Nothing to ground, so nothing to risk fabricating.
  return { reply: answer(text, []), used_memory_ids: [] };
}
