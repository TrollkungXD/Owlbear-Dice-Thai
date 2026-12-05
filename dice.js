// ตัวทอยเต๋า + ค่าคงที่ที่ใช้ร่วมกันระหว่าง popover และ background
export const NS = "com.gmvt.thai-dice";
export const CH_ROLL = `${NS}/roll`;
export const CH_CLEAR = `${NS}/clear`;
export const LS_LOG = `${NS}/log`;
export const LS_WEBHOOK = `${NS}/webhook`;
export const LS_SEND_HIDDEN = `${NS}/send-hidden`;
export const MAX_LOG = 50;

// สุ่มแบบไม่เอนเอียง (crypto + rejection sampling)
function rand(sides) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  let x;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return (x % sides) + 1;
}

/**
 * รองรับสูตร: 1d20+5, 2d6+1d4-1, 4d6kh3, 2d20kl1, d%, 3
 * kh = เก็บค่าสูงสุด, kl = เก็บค่าต่ำสุด
 */
export function roll(expr) {
  const s = String(expr).replace(/\s+/g, "").toLowerCase();
  if (!s) throw new Error("ใส่สูตรก่อน เช่น 1d20+5");
  const re = /([+-]?)(?:(\d*)d(\d+|%)(?:(kh|kl|k)(\d+))?|(\d+))/y;
  const parts = [];
  let pos = 0;
  let total = 0;
  let diceCount = 0;

  while (pos < s.length) {
    re.lastIndex = pos;
    const m = re.exec(s);
    if (!m || (pos > 0 && !m[1])) {
      throw new Error(`อ่านสูตรไม่ออกตรง "${s.slice(pos)}"`);
    }
    pos = re.lastIndex;
    const sign = m[1] === "-" ? -1 : 1;

    if (m[6] !== undefined) {
      const value = Number(m[6]);
      if (value > 100000) throw new Error("ตัวเลขใหญ่เกินไป");
      parts.push({ type: "flat", sign, value });
      total += sign * value;
      continue;
    }

    const n = m[2] === "" ? 1 : Number(m[2]);
    const sides = m[3] === "%" ? 100 : Number(m[3]);
    if (n < 1 || n > 100) throw new Error("จำนวนลูกเต๋าต้องอยู่ระหว่าง 1–100");
    if (sides < 2 || sides > 1000) throw new Error("จำนวนหน้าต้องอยู่ระหว่าง 2–1000");
    diceCount += n;
    if (diceCount > 200) throw new Error("ทอยรวมได้ไม่เกิน 200 ลูกต่อครั้ง");

    const rolls = Array.from({ length: n }, () => rand(sides));
    let kept = rolls.map(() => true);
    let keep = null;
    if (m[4]) {
      const k = Number(m[5]);
      if (k < 1 || k > n) throw new Error(`เก็บได้ 1–${n} ลูก`);
      const low = m[4] === "kl";
      keep = `${low ? "kl" : "kh"}${k}`;
      const order = rolls
        .map((v, i) => [v, i])
        .sort((a, b) => (low ? a[0] - b[0] : b[0] - a[0]));
      kept = rolls.map(() => false);
      order.slice(0, k).forEach(([, i]) => (kept[i] = true));
    }
    const sum = rolls.reduce((a, v, i) => a + (kept[i] ? v : 0), 0);
    parts.push({ type: "dice", sign, n, sides, keep, rolls, kept, sum });
    total += sign * sum;
  }

  if (diceCount === 0) throw new Error("ต้องมีลูกเต๋าอย่างน้อย 1 ลูก เช่น 1d20");
  return { expr: s, parts, total, crit: detectCrit(parts) };
}

// คริติคอล: เมื่อสูตรมี d20 กลุ่มเดียว แล้วลูกที่เก็บไว้ได้ 20 หรือ 1
function detectCrit(parts) {
  const d20 = parts.filter((p) => p.type === "dice" && p.sides === 20);
  if (d20.length !== 1) return null;
  const p = d20[0];
  const keptVals = p.rolls.filter((_, i) => p.kept[i]);
  if (keptVals.length !== 1) return null;
  if (keptVals[0] === 20) return "hit";
  if (keptVals[0] === 1) return "fail";
  return null;
}

// แปลงรายละเอียดเป็นข้อความ (html = true ใช้ <s>, ไม่งั้นใช้ ~~ ของ Discord)
export function breakdown(parts, html = false) {
  const esc = (t) => String(t);
  return parts
    .map((p, idx) => {
      const op = p.sign < 0 ? "− " : idx > 0 ? "+ " : "";
      if (p.type === "flat") return `${op}${p.value}`;
      const dice = p.rolls
        .map((v, i) => {
          if (p.kept[i]) return esc(v);
          return html ? `<s>${v}</s>` : `~~${v}~~`;
        })
        .join(", ");
      return `${op}${p.n}d${p.sides}${p.keep ?? ""} [${dice}]`;
    })
    .join(" ");
}

export function loadLog() {
  try {
    return JSON.parse(localStorage.getItem(LS_LOG) || "[]");
  } catch {
    return [];
  }
}

export function saveLog(log) {
  try {
    localStorage.setItem(LS_LOG, JSON.stringify(log.slice(-MAX_LOG)));
  } catch {
    /* ignore */
  }
}

export function getSetting(key, fallback = "") {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function isDiscordWebhook(url) {
  return /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+\/?$/.test(
    url.trim()
  );
}

export async function postToDiscord(url, r) {
  const crit =
    r.crit === "hit" ? " — 💥 คริติคอล!" : r.crit === "fail" ? " — 💀 พลาดหมดรูป" : "";
  const color = r.crit === "hit" ? 0x2ecc71 : r.crit === "fail" ? 0xe74c3c : 0x8e7cc3;
  const body = {
    username: "Owlbear ทอยเต๋า",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        author: { name: r.name },
        title: `${r.label ? r.label + " · " : ""}${r.expr} = ${r.total}${crit}`,
        description: breakdown(r.parts, false),
        color,
        footer: r.hidden ? { text: "🔒 ทอยลับ (GM)" } : undefined,
        timestamp: new Date(r.time).toISOString(),
      },
    ],
  };
  const res = await fetch(url.trim(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Discord ตอบกลับ ${res.status}`);
}
