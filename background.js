// ทำงานตลอดเวลาที่เปิดห้อง (ไม่ต้องเปิด popover)
// - รับผลทอยจากทุกคน → เก็บประวัติ + แจ้งเตือนบนจอ
// - ถ้าเครื่องนี้เป็น GM และตั้ง Webhook ไว้ → ส่งผลเข้า Discord
import OBR from "https://esm.sh/@owlbear-rodeo/sdk@3";
import {
  CH_ROLL,
  LS_WEBHOOK,
  LS_SEND_HIDDEN,
  loadLog,
  saveLog,
  getSetting,
  postToDiscord,
  isDiscordWebhook,
} from "./dice.js";

OBR.onReady(async () => {
  let role = await OBR.player.getRole();
  const myId = await OBR.player.getId();
  OBR.player.onChange((p) => (role = p.role));

  OBR.broadcast.onMessage(CH_ROLL, async (event) => {
    const r = event.data;
    if (!r || typeof r !== "object") return;

    // ทอยลับ: เห็นเฉพาะ GM กับคนทอย
    const canSee = !r.hidden || role === "GM" || r.playerId === myId;
    if (canSee) {
      const log = loadLog();
      if (!log.some((x) => x.id === r.id)) {
        log.push(r);
        saveLog(log);
      }
      const crit = r.crit === "hit" ? " 💥" : r.crit === "fail" ? " 💀" : "";
      OBR.notification.show(
        `🎲 ${r.name}${r.label ? " · " + r.label : ""}: ${r.expr} = ${r.total}${crit}${
          r.hidden ? " (ลับ)" : ""
        }`,
        r.crit === "hit" ? "SUCCESS" : r.crit === "fail" ? "ERROR" : "DEFAULT"
      );
    }

    // ส่ง Discord จากเครื่อง GM เท่านั้น (URL ไม่ต้องแชร์ให้ผู้เล่น)
    if (role !== "GM") return;
    const url = getSetting(LS_WEBHOOK);
    if (!url || !isDiscordWebhook(url)) return;
    if (r.hidden && getSetting(LS_SEND_HIDDEN) !== "1") return;
    try {
      await postToDiscord(url, r);
    } catch (e) {
      OBR.notification.show(`ส่ง Discord ไม่สำเร็จ: ${e.message}`, "WARNING");
    }
  });
});
