import OBR from "https://esm.sh/@owlbear-rodeo/sdk@3";
import {
  CH_ROLL,
  CH_CLEAR,
  LS_LOG,
  LS_WEBHOOK,
  LS_SEND_HIDDEN,
  roll,
  breakdown,
  loadLog,
  saveLog,
  getSetting,
  setSetting,
  isDiscordWebhook,
  postToDiscord,
} from "./dice.js";

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let me = { id: "", name: "ผู้เล่น", color: "#bb99ff", role: "PLAYER" };

// ---------- แสดงประวัติ ----------
function renderLog() {
  const log = loadLog();
  const ol = $("log");
  if (!log.length) {
    ol.innerHTML = `<li class="empty">ยังไม่มีใครทอย</li>`;
    return;
  }
  ol.innerHTML = log
    .map((r) => {
      const time = new Date(r.time).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
      const crit = r.crit === "hit" ? " 💥" : r.crit === "fail" ? " 💀" : "";
      return `<li class="${r.crit ?? ""}" style="--who:${escapeHtml(r.color || "")}">
        <div class="top"><span>${escapeHtml(r.name)}${r.hidden ? " 🔒" : ""}</span><span>${time}</span></div>
        <div class="main">
          <div>
            <div>${escapeHtml(r.label || r.expr)}</div>
            <div class="detail">${breakdown(r.parts, true)}</div>
          </div>
          <div class="total">${Number(r.total)}${crit}</div>
        </div>
      </li>`;
    })
    .join("");
}

// ---------- ทอย ----------
async function doRoll(expr) {
  $("error").textContent = "";
  let result;
  try {
    result = roll(expr);
  } catch (e) {
    $("error").textContent = e.message;
    return;
  }
  const payload = {
    id: crypto.randomUUID(),
    playerId: me.id,
    name: me.name,
    color: me.color,
    label: $("label").value.trim().slice(0, 60),
    hidden: $("hidden").checked,
    time: Date.now(),
    ...result,
  };
  if (JSON.stringify(payload).length > 15000) {
    $("error").textContent = "ผลทอยใหญ่เกินไป ลองลดจำนวนลูกเต๋า";
    return;
  }
  // ส่งให้ทุกคน (รวมตัวเอง) — background ของแต่ละเครื่องจะบันทึก/แจ้งเตือน/ส่ง Discord
  await OBR.broadcast.sendMessage(CH_ROLL, payload, { destination: "ALL" });
}

function quickExpr(sides) {
  const mod = parseInt($("mod").value, 10) || 0;
  const adv = document.querySelector('input[name="adv"]:checked').value;
  let dice = `1d${sides}`;
  if (sides === 20 && adv === "adv") dice = "2d20kh1";
  if (sides === 20 && adv === "dis") dice = "2d20kl1";
  return mod ? `${dice}${mod > 0 ? "+" : ""}${mod}` : dice;
}

// ---------- ตั้งค่า GM ----------
function applyRole() {
  const isGM = me.role === "GM";
  $("gm-settings").hidden = !isGM;
  $("clear").hidden = !isGM;
}

function setupGM() {
  applyRole();
  $("webhook").value = getSetting(LS_WEBHOOK);
  $("send-hidden").checked = getSetting(LS_SEND_HIDDEN) === "1";

  $("save-hook").onclick = () => {
    const url = $("webhook").value.trim();
    if (url && !isDiscordWebhook(url)) {
      $("hook-status").textContent = "❌ ลิงก์นี้ไม่ใช่ Discord Webhook";
      return;
    }
    setSetting(LS_WEBHOOK, url);
    setSetting(LS_SEND_HIDDEN, $("send-hidden").checked ? "1" : "0");
    $("hook-status").textContent = url ? "✅ บันทึกแล้ว" : "ปิดการส่ง Discord แล้ว";
  };

  $("test-hook").onclick = async () => {
    const url = $("webhook").value.trim();
    if (!isDiscordWebhook(url)) {
      $("hook-status").textContent = "❌ ใส่ Webhook URL ก่อน";
      return;
    }
    $("hook-status").textContent = "กำลังส่ง…";
    try {
      await postToDiscord(url, {
        name: me.name,
        label: "ทดสอบการเชื่อมต่อ",
        hidden: false,
        time: Date.now(),
        ...roll("1d20"),
      });
      $("hook-status").textContent = "✅ ส่งสำเร็จ ลองดูในห้อง Discord";
    } catch (e) {
      $("hook-status").textContent = `❌ ${e.message}`;
    }
  };
}

// ---------- เริ่ม ----------
document.querySelectorAll("#quick button").forEach((b) =>
  b.addEventListener("click", () => doRoll(quickExpr(Number(b.dataset.d))))
);
$("expr-form").addEventListener("submit", (e) => {
  e.preventDefault();
  doRoll($("expr").value);
});
// ล้างประวัติ: เฉพาะ GM และล้างให้ทุกคนในห้อง
$("clear").addEventListener("click", async () => {
  if (me.role !== "GM" || !OBR.isAvailable) return;
  await OBR.broadcast.sendMessage(CH_CLEAR, { time: Date.now() }, { destination: "ALL" });
});
window.addEventListener("storage", (e) => {
  if (e.key === LS_LOG) renderLog();
});
renderLog();

if (!OBR.isAvailable) {
  $("not-obr").hidden = false;
} else {
  OBR.onReady(async () => {
    const [id, name, color, role, theme] = await Promise.all([
      OBR.player.getId(),
      OBR.player.getName(),
      OBR.player.getColor(),
      OBR.player.getRole(),
      OBR.theme.getTheme(),
    ]);
    me = { id, name: name || "ผู้เล่น", color, role };
    document.documentElement.dataset.mode = theme.mode;
    OBR.theme.onChange((t) => (document.documentElement.dataset.mode = t.mode));
    OBR.player.onChange((p) => {
      me = { ...me, name: p.name || me.name, color: p.color, role: p.role };
      applyRole();
    });
    setupGM();
  });
}
