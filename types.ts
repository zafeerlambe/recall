export interface Fact {
  // Canonical attribute name, e.g. "name", "city", "employer", "pet",
  // "favorite_color". A new fact with the same key supersedes the old value.
  key: string;
  value: string;
  // The natural-language form, for grounding replies.
  text: string;
}

export interface Memory {
  id: string;
  userId: string;
  key: string;
  value: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  // Optional bookkeeping you may use for decay (e.g. last time it was retrieved).
  lastUsedAt?: number;
}

export interface Message {
  role: "user" | "assistant";
  text: string;
}
