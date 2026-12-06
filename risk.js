// 途中风险判断：仅依据路线已录入标签和天气 API 返回字段，不推测未提供的信息。
function assessTrailRisks(trail, weather) {
    const risks = [];
    const add = (level, title, detail) => risks.push({ level, title, detail });
    if (trail.terrain.includes("信号盲区")) add("high", "信号盲区", "路线资料标注存在信号盲区。提前下载离线轨迹，告知同行者路线和预计返回时间。 ");
    if (trail.terrain.includes("中途无补给")) add("medium", "中途无补给", "路线资料标注中途无补给点，饮水和食物需要按全程准备。");
    if (trail.terrain.includes("野径坡度较陡")) add("medium", "野径坡度较陡", "路线资料标记了野径坡度较陡；雨后可能更湿滑，建议穿抓地力较好的鞋并谨慎下坡。");
    else if (trail.wildPath === true) add("medium", "包含野路", "路线资料标记包含野路；路面状况可能不如成熟步道稳定，雨后尤其要注意湿滑，建议穿抓地力较好的鞋。");
    else if (trail.wildPath == null) add("low", "野路信息未核实", "当前路线资料没有明确记录是否包含野路，不能保证全程都是成熟步道。");
    if (trail.terrain.includes("台阶较多")) add("medium", "台阶与下坡负担", "台阶较多，下坡时放慢速度；膝盖不适者应谨慎评估。");
    if (!weather || weather.available !== true) return risks;
    if (weather.rain >= 60) add("high", "降雨风险较高", `出发日最高降雨概率约 ${weather.rain}%，野径、石阶和下坡可能湿滑。`);
    else if (weather.rain >= 35) add("medium", "有降雨可能", `出发日最高降雨概率约 ${weather.rain}%，建议关注临近预报。`);
    if (weather.wind >= 40 || weather.gust >= 60) add("high", "大风", `预报最大风速约 ${weather.wind ?? "暂无"}km/h，阵风约 ${weather.gust ?? "暂无"}km/h，山脊和暴露路段需谨慎。`);
    else if (weather.wind >= 25 || weather.gust >= 40) add("medium", "风力偏大", `预报最大风速约 ${weather.wind ?? "暂无"}km/h，阵风约 ${weather.gust ?? "暂无"}km/h，注意山顶体感和保暖。`);
    if (weather.apparentMin != null && weather.apparentMin <= 5) add("high", "体感低温", `预报最低体感温度约 ${weather.apparentMin}°C，注意防风保暖。`);
    if (weather.temp >= 32) add("high", "高温", `预报最高温约 ${weather.temp}°C，注意防晒、补水并避免正午暴晒。`);
    else if (weather.temp >= 29) add("medium", "天气偏热", `预报最高温约 ${weather.temp}°C，注意补水和防晒。`);
    if (weather.visibility != null && weather.visibility < 1000) add("high", "能见度较低", `逐小时预报最低能见度约 ${weather.visibility}m，注意辨认路线和临崖地形。`);
    else if (weather.visibility != null && weather.visibility < 3000) add("medium", "能见度一般", `逐小时预报最低能见度约 ${weather.visibility}m，山脊和岔路处需谨慎。`);
    if (weather.sunset) {
        const sunsetText = weather.sunset.slice(11, 16);
        const [sh, sm] = sunsetText.split(":").map(Number);
        if (Number.isFinite(sh) && Number.isFinite(sm)) {
            const estimatedFinish = 8 * 60 + trail.hours * 60; // 暂按 08:00 出发估算
            const sunsetMinutes = sh * 60 + sm;
            if (estimatedFinish > sunsetMinutes) add("high", "预计可能晚于日落", `按早上 08:00 出发、预计徒步 ${trail.hours} 小时估算，可能在日落（${sunsetText}）后仍未结束。请提前规划返程，必要时缩短路线。`);
            else if (estimatedFinish > sunsetMinutes - 60) add("medium", "日落时间较紧", `按早上 08:00 出发估算，预计结束时间接近日落（${sunsetText}）。建议提前出发并预留缓冲。`);
        }
    }
    return risks;
}
function riskHTML(trail, weather) {
    const risks = assessTrailRisks(trail, weather);
    const weatherUnavailable = !weather || weather.available !== true;
    const weatherNote = weatherUnavailable
        ? `<p class="small-note">天气数据暂不可用，无法评估出发日降雨、大风、低温和能见度风险。${weather?.reason ? `原因：${weather.reason}。` : ""}请出发前再次查询。</p>`
        : `<p class="small-note">天气来自路线起点附近的预报，不等同于整条路线各海拔位置的实况；出发前请再次核对官方天气和现场情况。</p>`;
    if (!risks.length) return `<div class="card"><div class="section-title">途中风险提醒</div><p>当前路线资料未触发已知路线风险项。天气数据或路线标签不完整时，不代表路线没有风险。</p>${weatherNote}</div>`;
    const rank = { high: 0, medium: 1, low: 2 };
    risks.sort((a, b) => rank[a.level] - rank[b.level]);
    return `<div class="card"><div class="section-title">途中风险提醒</div>${risks.map(r => `<div class="risk-item ${r.level}"><strong>${r.level === "high" ? "高关注" : r.level === "medium" ? "注意" : "提示"} · ${r.title}</strong><p>${r.detail}</p></div>`).join("")}${weatherNote}</div>`;
}
