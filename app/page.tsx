"use client";

import { useEffect, useRef, useState } from "react";

type ChatTurn = { role: "user" | "assistant"; text: string; used_memory_ids?: string[] };
type Memory = { id: string; key: string; value: string; text: string };

const USER_ID = "demo-user";

function formatKey(key: string): string {
  return key.replace(/^favorite_/, "favorite ").replace(/_/g, " ");
}

export default function Page() {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [memories, setMemories] = useState<Memory[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  async function refreshMemories() {
    const res = await fetch(`/api/memories?user_id=${USER_ID}`);
    setMemories(await res.json());
  }

  useEffect(() => {
    refreshMemories();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns]);

  async function sendMessage() {
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput("");
    setSending(true);
    setTurns((t) => [...t, { role: "user", text }]);
    try {
      const res = await fetch("/api/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: USER_ID, text }),
      });
      const data = await res.json();
      setTurns((t) => [...t, { role: "assistant", text: data.reply, used_memory_ids: data.used_memory_ids }]);
      await refreshMemories();
    } finally {
      setSending(false);
    }
  }

  async function saveEdit(id: string) {
    await fetch(`/api/memories/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: editValue }),
    });
    setEditingId(null);
    await refreshMemories();
  }

  async function remove(id: string) {
    await fetch(`/api/memories/${id}`, { method: "DELETE" });
    await refreshMemories();
  }

  return (
    <div style={{ display: "flex", height: "100vh", background: "#FAF9F7", fontFamily: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif" }}>
      <style>{`
        * { box-sizing: border-box; }
        body { margin: 0; }
        input:focus, button:focus, textarea:focus {
          outline: 2px solid #2C2A26;
          outline-offset: 1px;
        }
        button {
          cursor: pointer;
          font-family: ui-sans-serif, system-ui, sans-serif;
          border: none;
          transition: opacity 0.15s ease, transform 0.1s ease;
        }
        button:hover { opacity: 0.85; }
        button:active { transform: scale(0.97); }
        .mem-card { transition: border-color 0.15s ease, box-shadow 0.15s ease; }
        .mem-card:hover { border-color: #D8D3C7; box-shadow: 0 1px 8px rgba(0,0,0,0.04); }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
        .turn { animation: fadeIn 0.25s ease; }
      `}</style>

      {/* Chat column */}
      <div style={{ flex: 2, display: "flex", flexDirection: "column", borderRight: "1px solid #E8E4DA" }}>
        <div style={{ padding: "20px 28px", borderBottom: "1px solid #E8E4DA", background: "#FAF9F7" }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600, color: "#1C1A17", letterSpacing: "-0.01em" }}>Recall</h1>
          <p style={{ margin: "2px 0 0", fontSize: 13, color: "#8A8478", fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
            A chat assistant that actually remembers you
          </p>
        </div>

        <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "20px 28px" }}>
          {turns.length === 0 && (
            <div style={{ color: "#A8A294", fontSize: 14, fontFamily: "ui-sans-serif, system-ui, sans-serif", marginTop: 40, textAlign: "center" }}>
              Tell it something about yourself, then ask it back.
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="turn" style={{ marginBottom: 16, display: "flex", flexDirection: "column", alignItems: t.role === "user" ? "flex-end" : "flex-start" }}>
              <div
                style={{
                  display: "inline-block",
                  background: t.role === "user" ? "#2C2A26" : "#F0EDE6",
                  color: t.role === "user" ? "#FAF9F7" : "#1C1A17",
                  padding: "10px 14px",
                  borderRadius: 14,
                  maxWidth: "72%",
                  fontSize: 15,
                  lineHeight: 1.45,
                  fontFamily: "ui-sans-serif, system-ui, sans-serif",
                }}
              >
                {t.text}
              </div>
              {t.role === "assistant" && t.used_memory_ids && (
                <div style={{ fontSize: 11, color: "#A8A294", marginTop: 4, fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
                  {t.used_memory_ids.length === 0
                    ? "grounded in nothing stored"
                    : `grounded in ${t.used_memory_ids.length} memor${t.used_memory_ids.length === 1 ? "y" : "ies"}`}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8, padding: 16, borderTop: "1px solid #E8E4DA" }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendMessage()}
            placeholder="Tell me something, or ask me something..."
            style={{
              flex: 1,
              padding: "10px 14px",
              border: "1px solid #D8D3C7",
              borderRadius: 10,
              fontSize: 14,
              fontFamily: "ui-sans-serif, system-ui, sans-serif",
              background: "#fff",
            }}
          />
          <button
            onClick={sendMessage}
            disabled={sending}
            style={{
              padding: "10px 20px",
              borderRadius: 10,
              background: "#2C2A26",
              color: "#fff",
              fontSize: 14,
              fontWeight: 500,
              opacity: sending ? 0.5 : 1,
            }}
          >
            Send
          </button>
        </div>
      </div>

      {/* Memory panel */}
      <div style={{ flex: 1, padding: "20px 24px", overflowY: "auto" }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600, color: "#1C1A17" }}>What I know about you</h2>
        <p style={{ margin: "0 0 16px", fontSize: 12, color: "#A8A294", fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
          Edit or delete anything below — changes apply right away.
        </p>

        {memories.length === 0 && (
          <div style={{ color: "#A8A294", fontSize: 13, fontFamily: "ui-sans-serif, system-ui, sans-serif", border: "1px dashed #D8D3C7", borderRadius: 10, padding: 16, textAlign: "center" }}>
            Nothing yet — say something in the chat.
          </div>
        )}

        {memories.map((m) => (
          <div
            key={m.id}
            className="mem-card"
            style={{ marginBottom: 10, padding: "12px 14px", border: "1px solid #E8E4DA", borderRadius: 12, background: "#fff" }}
          >
            <div style={{ fontSize: 10, letterSpacing: "0.06em", color: "#A8A294", textTransform: "uppercase", fontFamily: "ui-sans-serif, system-ui, sans-serif", marginBottom: 3 }}>
              {formatKey(m.key)}
            </div>
            {editingId === m.id ? (
              <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                <input
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveEdit(m.id)}
                  style={{ flex: 1, padding: "6px 8px", borderRadius: 8, border: "1px solid #D8D3C7", fontSize: 14, fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
                  autoFocus
                />
                <button onClick={() => saveEdit(m.id)} style={{ padding: "6px 12px", borderRadius: 8, background: "#2C2A26", color: "#fff", fontSize: 13 }}>
                  Save
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 15, color: "#1C1A17", fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>{m.value}</span>
                <span style={{ display: "flex", gap: 6 }}>
                  <button
                    onClick={() => {
                      setEditingId(m.id);
                      setEditValue(m.value);
                    }}
                    style={{ padding: "5px 10px", borderRadius: 8, background: "#F0EDE6", color: "#2C2A26", fontSize: 12, fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => remove(m.id)}
                    style={{ padding: "5px 10px", borderRadius: 8, background: "#F5E9E6", color: "#A03D2F", fontSize: 12, fontFamily: "ui-sans-serif, system-ui, sans-serif" }}
                  >
                    Delete
                  </button>
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
