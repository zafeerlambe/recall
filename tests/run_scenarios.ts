import scenarios from "../data/scenarios.json";
import { handleMessage } from "../lib/handleMessage";
import { listMemories, editMemory } from "../lib/store";

let pass = 0, fail = 0;

function check(cond: boolean, label: string) {
  if (cond) { pass++; console.log(`  ✓ ${label}`); }
  else { fail++; console.log(`  ✗ FAIL: ${label}`); }
}

for (const sc of scenarios as any[]) {
  console.log(`\nScenario: ${sc.name}`);
  let lastReply = "";
  let lastUsedIds: string[] = [];

  for (const msg of sc.messages) {
    const res = handleMessage(msg.user_id, msg.text);
    lastReply = res.reply;
    lastUsedIds = res.used_memory_ids;
  }

  const userId = sc.messages[0].user_id;
  const mems = listMemories(userId);
  const byKey: Record<string, string> = {};
  for (const m of mems) byKey[m.key] = m.value;

  for (const [k, v] of Object.entries(sc.expected_current_memories)) {
    check(byKey[k] === v, `current memory ${k} = ${v} (got ${byKey[k]})`);
  }
  check(mems.length === Object.keys(sc.expected_current_memories).length, `no extra/stale memories (count = ${mems.length})`);

  if (sc.expected_absent_values) {
    for (const absent of sc.expected_absent_values) {
      const found = mems.some((m) => m.value === absent);
      check(!found, `"${absent}" is not present anywhere in current memories`);
    }
  }

  check(lastReply.includes(sc.expected_last_reply_contains), `last reply contains "${sc.expected_last_reply_contains}" (reply: "${lastReply}")`);

  if (sc.name.includes("pet")) {
    const petMem = mems.find((m) => m.key === "pet")!;
    const employerMem = mems.find((m) => m.key === "employer")!;
    check(lastUsedIds.includes(petMem.id), "used_memory_ids includes pet memory");
    check(!lastUsedIds.includes(employerMem.id), "used_memory_ids excludes employer memory");
  }

  if (sc.name.includes("edit takes effect")) {
    const colorMem = mems.find((m) => m.key === "favorite_color")!;
    editMemory(colorMem.id, "crimson", Date.now());
    const res2 = handleMessage(userId, "What's my favorite color?");
    check(res2.reply.includes("crimson"), `post-PATCH reply says crimson (reply: "${res2.reply}")`);
    check(!res2.reply.includes("teal"), `post-PATCH reply does NOT say teal (reply: "${res2.reply}")`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
