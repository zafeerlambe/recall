import { Fact } from "./types";

// Deterministic stand-ins for the model. Replaced at grade time by a real LLM.
//
// extractFacts recognizes a small set of canonical attributes so that
// contradictions are well defined: two facts contradict when they share a
// `key`. Grading messages state facts in these forms.

const PATTERNS: { re: RegExp; key: (m: RegExpMatchArray) => string; value: (m: RegExpMatchArray) => string; text: (m: RegExpMatchArray, value: string) => string }[] = [
  { re: /\bmy name is ([A-Z][\w'-]*)/i, key: () => "name", value: (m) => m[1], text: (_m, v) => `Your name is ${v}.` },
  { re: /\bi (?:live in|moved to|am in|relocated to) ([A-Z][\w '-]*?)(?:\.|,|$| now)/i, key: () => "city", value: (m) => m[1].trim(), text: (_m, v) => `You live in ${v}.` },
  { re: /\bi (?:work at|joined|am at|now work at) ([A-Z][\w '&.-]*?)(?:\.|,|$| now)/i, key: () => "employer", value: (m) => m[1].trim(), text: (_m, v) => `You work at ${v}.` },
  // Echo the user's own word ("dog"/"cat"/"pet") so retrieval has a real token to match.
  { re: /\bmy (dog|cat|pet) is (?:named |called )?([A-Z][\w'-]*)/i, key: () => "pet", value: (m) => m[2], text: (m, v) => `Your ${m[1].toLowerCase()} is named ${v}.` },
  { re: /\bi(?:'m| am) (?:a |an )([a-z][\w '-]*?)(?: by trade| by profession|\.|,|$)/i, key: () => "role", value: (m) => m[1].trim(), text: (_m, v) => `You are a ${v}.` },
  { re: /\bmy favorite ([a-z]+) is ([\w '-]+?)(?:\.|,|$)/i, key: (m) => `favorite_${m[1].toLowerCase()}`, value: (m) => m[2].trim(), text: (m, v) => `Your favorite ${m[1].toLowerCase()} is ${v}.` },
];

export function extractFacts(text: string): Fact[] {
  const facts: Fact[] = [];
  for (const p of PATTERNS) {
    const m = text.match(p.re);
    if (m) {
      const value = p.value(m);
      facts.push({ key: p.key(m), value, text: p.text(m, value) });
    }
  }
  return facts;
}

// Produce a reply grounded ONLY in the memories you pass in. Passing memories
// the user never stated will make the assistant say things it should not.
export function answer(query: string, memories: { text: string }[]): string {
  if (memories.length === 0) return "I don't have anything on that yet.";
  return memories.map((m) => m.text).join(" ");
}
