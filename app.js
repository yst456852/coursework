const weatherCache = {};
const mapInstances = {};

// ---------- 通用工具 ----------
function bodyFeel(distance, ascent) { return Math.round(distance + ascent / 100); }
function selectedValue(groupId) {
    const btn = document.querySelector(`#${groupId} .option-btn.active`);
    return btn ? btn.dataset.value : null;
}
function initOptionGroups() {
    document.querySelectorAll(".option-group").forEach(group => {
        group.addEventListener("click", e => {
            const btn = e.target.closest(".option-btn");
            if (!btn) return;
            group.querySelectorAll(".option-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
        });
    });
}
function getTrailById(id) { return TRAILS.find(t => t.id === id) || null; }

// ---------- 天气：Open-Meteo；仅使用 start_date/end_date，不与 forecast_days 混用 ----------
async function getWeather(lat, lon, dateStr) {
    if (!dateStr) return { available: false, reason: "未选择出发日期" };
    const key = `${lat},${lon},${dateStr}`;
    if (weatherCache[key]) return weatherCache[key];

    try {
        const [year, month, day] = dateStr.split("-").map(Number);
        const selected = new Date(year, month - 1, day);
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const dayDiff = Math.round((selected - today) / 86400000);
        if (!Number.isFinite(dayDiff) || dayDiff < 0) {
            return { available: false, reason: "所选日期已过去，无法查询预报" };
        }
        if (dayDiff > 15) {
            return { available: false, reason: "超出天气预报范围（未来 16 天）" };
        }

        const params = new URLSearchParams({
            latitude: String(lat),
            longitude: String(lon),
            daily: [
                "precipitation_probability_max",
                "temperature_2m_max",
                "temperature_2m_min",
                "wind_speed_10m_max",
                "wind_gusts_10m_max",
                "apparent_temperature_max",
                "apparent_temperature_min",
                "sunrise",
                "sunset"
            ].join(","),
            hourly: "visibility",
            wind_speed_unit: "kmh",
            temperature_unit: "celsius",
            timezone: "auto",
            start_date: dateStr,
            end_date: dateStr
        });

        const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
            throw new Error(data.reason || `天气接口请求失败（HTTP ${res.status}）`);
        }

        const d = data.daily || {};
        const dailyIndex = (d.time || []).indexOf(dateStr);
        if (dailyIndex < 0) throw new Error("天气接口没有返回所选日期的数据");
        const pickDay = field => {
            const value = d[field]?.[dailyIndex];
            return Number.isFinite(value) ? value : null;
        };

        const hourly = data.hourly || {};
        const visibilityValues = (hourly.time || []).reduce((values, time, i) => {
            // 只统计所选日期 06:00–18:00 的能见度；缺失值不按 0 处理
            const hour = Number(time.slice(11, 13));
            const value = hourly.visibility?.[i];
            if (time.startsWith(dateStr) && hour >= 6 && hour <= 18 && Number.isFinite(value)) {
                values.push(value);
            }
            return values;
        }, []);

        const result = {
            available: true,
            rain: pickDay("precipitation_probability_max"),
            temp: pickDay("temperature_2m_max"),
            tempMin: pickDay("temperature_2m_min"),
            wind: pickDay("wind_speed_10m_max"),
            gust: pickDay("wind_gusts_10m_max"),
            apparentMax: pickDay("apparent_temperature_max"),
            apparentMin: pickDay("apparent_temperature_min"),
            visibility: visibilityValues.length ? Math.min(...visibilityValues) : null,
            sunrise: pickDay("sunrise"),
            sunset: pickDay("sunset")
        };
        weatherCache[key] = result;
        return result;
    } catch (e) {
        console.warn("天气查询失败", e);
        return { available: false, reason: e.message || "网络请求失败或天气接口暂不可用" };
    }
}

function weatherBarHTML(weather, dateStr = "") {
    if (!dateStr) return `<div class="weather-bar unavailable">🌤 天气暂不可用：未选择出发日期</div>`;
    if (!weather || weather.available !== true) {
        const reason = weather?.reason || "天气查询失败或暂不可用";
        return `<div class="weather-bar unavailable">🌤 天气暂不可用（${reason}）</div>`;
    }
    const show = (v, suffix = "") => v == null ? "暂无" : `${Math.round(v * 10) / 10}${suffix}`;
    const visibility = weather.visibility == null ? "暂无" : weather.visibility >= 1000 ? `${(weather.visibility / 1000).toFixed(1)}km` : `${Math.round(weather.visibility)}m`;
    let cls = "weather-bar", icon = "🌤";
    if ((weather.rain ?? 0) >= 50 || (weather.wind ?? 0) >= 40 || (weather.gust ?? 0) >= 60) { cls += " rainy"; icon = "🌧"; }
    else if ((weather.temp ?? 0) >= 30) { cls += " hot"; icon = "🔥"; }
    return `<div class="${cls}">${icon} ${dateStr} 天气：温度 ${show(weather.tempMin)}–${show(weather.temp, "°C")} · 降雨 ${show(weather.rain, "%")} · 风速 ${show(weather.wind, "km/h")} · 阵风 ${show(weather.gust, "km/h")} · 体感 ${show(weather.apparentMin)}–${show(weather.apparentMax, "°C")} · 最低能见度 ${visibility}</div>`;
}

// ---------- 地图：coords 为三维时仍只读取经纬度 ----------
function renderMap(containerId, coords, landmarks = []) {
    const el = document.getElementById(containerId);
    if (!el || !coords || !coords.length || typeof L === "undefined") return;
    if (mapInstances[containerId]) { mapInstances[containerId].remove(); delete mapInstances[containerId]; }
    const latlngs = coords.map(point => [point[1], point[0]]);
    const map = L.map(containerId, { zoomControl: true, attributionControl: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18 }).addTo(map);
    const line = L.polyline(latlngs, { color: "#2d6a4f", weight: 4 }).addTo(map);
    L.marker(latlngs[0]).addTo(map).bindPopup("起点");
    L.marker(latlngs[latlngs.length - 1]).addTo(map).bindPopup("终点");
    (landmarks || []).forEach(point => {
        if (Number.isFinite(point.lat) && Number.isFinite(point.lon)) {
            L.circleMarker([point.lat, point.lon], { radius: 5, color: "#b36b00", fillOpacity: 0.9 }).addTo(map).bindPopup(point.name);
        }
    });
    map.fitBounds(line.getBounds(), { padding: [20, 20] });
    mapInstances[containerId] = map;
}

// ---------- 列表页逻辑 ----------
function initIndexPage() {
    initOptionGroups();
    const groupMap = {
        fitness: "fitnessGroup", time: "timeGroup", company: "companyGroup",
        experience: "experienceGroup", climb: "climbGroup", wild: "wildGroup"
    };
    const readPreferences = () => Object.fromEntries(Object.entries(groupMap).map(([key, id]) => [key, selectedValue(id)]));
    const restorePreferences = prefs => {
        if (!prefs) return;
        Object.entries(groupMap).forEach(([key, id]) => {
            const group = document.getElementById(id);
            const value = prefs[key];
            if (!group || !value) return;
            group.querySelectorAll(".option-btn").forEach(btn => btn.classList.toggle("active", btn.dataset.value === value));
        });
    };
    const area = document.getElementById("resultArea");
    function cardHTML(trail, weather, recommendation, date) {
        const feel = bodyFeel(trail.distance, trail.ascent);
        const mapId = `card-map-${trail.id}`;
        return `<div class="card trail-card">
            ${weatherBarHTML(weather, date)}
            <div class="trail-name">${trail.name}</div>
            <div class="trail-meta">${trail.distance}km · 爬升 ${trail.ascent}m · 预计 ${trail.hours}h · 体感约 ${feel}km 平路</div>
            <div><span class="score-pill">匹配度 ${recommendation ? recommendation.score + "/100" : "待评估"}</span>${trail.terrain.map(x => `<span class="tag">${x}</span>`).join("")}</div>
            <div class="map-preview" id="${mapId}"></div>
            <div class="trail-translate">${trail.translate}</div>
            <div class="trail-quit">最容易劝退的点：${trail.quitPoint}</div>
            ${recommendation ? recommendationHTML(recommendation) : ""}
            <a class="primary" style="display:block;text-align:center;text-decoration:none;" href="detail.html?trail=${trail.id}">查看详情</a>
        </div>`;
    }
    function renderList(items, weathers = {}, recommendations = {}, date = "") {
        area.innerHTML = items.map(t => cardHTML(t, weathers[t.id], recommendations[t.id], date)).join("");
        items.forEach(t => setTimeout(() => renderMap(`card-map-${t.id}`, t.coords, t.landmarks || []), 50));
    }
    function makeSnapshot(result) {
        return {
            recommended: result.recommended.map(x => ({ id: x.trail.id, score: x.score, reasons: x.reasons, cautions: x.cautions })),
            rejected: result.rejected.map(x => ({ id: x.trail.id, name: x.trail.name, cautions: x.cautions }))
        };
    }
    async function showSnapshot(snapshot, date) {
        const recs = (snapshot.recommended || []).map(x => ({ ...x, trail: getTrailById(x.id) })).filter(x => x.trail);
        const rejected = (snapshot.rejected || []).map(x => ({ ...x, trail: getTrailById(x.id) })).filter(x => x.trail);
        if (!recs.length) {
            area.innerHTML = `<div class="card"><strong>暂时没有符合全部条件的路线。</strong><p>你可以放宽体力、时间或同行人员条件。下面列出未通过筛选的原因：</p>${rejected.map(x => `<div class="rejected-item"><strong>${x.trail.name}</strong><ul>${x.cautions.map(c => `<li>${c}</li>`).join("")}</ul></div>`).join("")}</div>`;
            return;
        }
        const weathers = {};
        await Promise.all(recs.map(async x => {
            weathers[x.trail.id] = date ? await getWeather(x.trail.startLat, x.trail.startLon, date) : { available: false, reason: "未选择出发日期" };
        }));
        const recommendationMap = Object.fromEntries(recs.map(x => [x.trail.id, x]));
        renderList(recs.map(x => x.trail), weathers, recommendationMap, date);
        area.insertAdjacentHTML("afterbegin", `<div class="card result-intro"><strong>为你找到 ${recs.length} 条优先推荐路线</strong><p>先按体力、时间和同行人员进行硬性筛选，再根据爬升、野路偏好等打分。匹配度是本工具的规则评分，不是安全保证。</p></div>`);
        if (rejected.length) {
            area.innerHTML += `<div class="card"><div class="section-title">其他路线为什么没有推荐？</div>${rejected.map(x => `<div class="rejected-item"><strong>${x.trail.name}</strong><ul>${x.cautions.map(c => `<li>${c}</li>`).join("")}</ul></div>`).join("")}</div>`;
        }
    }

    // Restore the exact last submitted choices and result ordering/reasons when returning from detail.
    try {
        restorePreferences(JSON.parse(localStorage.getItem("hiking_preferences") || "null"));
        const saved = JSON.parse(localStorage.getItem("hiking_last_result") || "null");
        const date = localStorage.getItem("hiking_date") || "";
        if (saved) showSnapshot(saved, date);
    } catch (e) { console.warn("恢复上次选线状态失败", e); }

    document.getElementById("searchInput").addEventListener("input", e => {
        const kw = e.target.value.trim();
        if (!kw) { area.innerHTML = ""; return; }
        const matched = TRAILS.filter(t => t.name.includes(kw));
        if (!matched.length) { area.innerHTML = `<div class="card">没搜到这条线，试试其他关键词。</div>`; return; }
        const date = localStorage.getItem("hiking_date") || "";
        const weathers = {};
        matched.forEach(t => { weathers[t.id] = { available: false, reason: date ? "正在查询或暂不可用" : "未选择出发日期" }; });
        renderList(matched, weathers, {}, date);
    });

    document.getElementById("matchBtn").addEventListener("click", async () => {
        const preferences = readPreferences();
        const date = document.getElementById("date").value;
        localStorage.setItem("hiking_preferences", JSON.stringify(preferences));
        if (date) localStorage.setItem("hiking_date", date); else localStorage.removeItem("hiking_date");
        const result = recommendTrails(preferences);
        const snapshot = makeSnapshot(result);
        localStorage.setItem("hiking_last_result", JSON.stringify(snapshot));
        await showSnapshot(snapshot, date);
    });
}

// ---------- 详情页逻辑 ----------
async function initDetailPage() {
    const trailId = new URLSearchParams(location.search).get("trail");
    const root = document.getElementById("detailRoot");
    if (!trailId) { root.innerHTML = `<div class="card">没有指定线路。请返回选线页选择一条线路。</div>`; return; }
    const trail = getTrailById(trailId);
    if (!trail) { root.innerHTML = `<div class="card">找不到这条线路（id: ${trailId}）。</div>`; return; }
    const date = localStorage.getItem("hiking_date") || "";
    const weather = date ? await getWeather(trail.startLat, trail.startLon, date) : { available: false, reason: "未选择出发日期" };
    const feel = bodyFeel(trail.distance, trail.ascent);
    const gelCount = Math.max(1, Math.ceil(trail.hours));
    const waterL = trail.hours <= 3 ? 1 : trail.hours <= 5 ? 1.5 : 2;
    root.innerHTML = `
    <div class="card">
      ${weatherBarHTML(weather, date)}
      <div class="trail-name">${trail.name}</div>
      <div class="trail-meta">${trail.distance}km · 累计爬升 ${trail.ascent}m · 预计 ${trail.hours}h · 体感约 ${feel}km 平路</div>
      <div>${trail.terrain.map(x => `<span class="tag">${x}</span>`).join("")}</div>
      <div class="section-title">完整路径</div><div class="map-preview" id="detail-map"></div>
      <div class="trail-translate">${trail.translate}</div><div class="trail-quit">最容易劝退的点：${trail.quitPoint}</div>
    </div>
    ${difficultyHTML(trail)}
    ${riskHTML(trail, weather)}
    <div class="card">
      <div class="section-title">穿搭</div><div id="layerSlot"></div>
      <div class="section-title">补给</div><div id="supplySlot"></div>
      <div class="section-title">装备与安全</div><div id="gearSlot"></div>
    </div>
    <div class="card">
      <div class="section-title">负重感知（勾选你打算带的）</div>
      <div id="packList">${packItem("水 1L", 1)}${packItem("水 2L", 2)}${packItem("能量胶/食物", 0.4)}${packItem("外套", 0.5)}${packItem("登山杖", 0.5)}${packItem("充电宝", 0.2)}</div>
      <div class="weight-bar" id="weightBar">当前负重约 0 kg</div>
    </div>
    <div class="card"><div class="section-title">分享给同行的人</div><button class="copy-btn" id="copyBtn">复制清单文本</button></div>`;
    renderMap("detail-map", trail.coords, trail.landmarks || []);
    document.querySelectorAll("#packList input").forEach(cb => cb.addEventListener("change", updateWeight));
    fillContent(trail, weather, gelCount, waterL);
    // document.getElementById("copyBtn").addEventListener("click", () => {
    //     const weatherAvailable = weather && weather.available === true;
    //     const weatherLine = weatherAvailable
    //         ? `天气（${date}）：最低/最高温 ${weather.tempMin ?? "暂无"}/${weather.temp ?? "暂无"}°C，降雨概率 ${weather.rain ?? "暂无"}%，最大风速 ${weather.wind ?? "暂无"}km/h，阵风 ${weather.gust ?? "暂无"}km/h，体感温度 ${weather.apparentMin ?? "暂无"}/${weather.apparentMax ?? "暂无"}°C，最低能见度 ${weather.visibility == null ? "暂无" : Math.round(weather.visibility) + "m"}。`
    //         : `天气：暂不可用（${weather?.reason || "未选择出发日期"}），建议出发前再次查询。`;
    //     const riskItems = assessTrailRisks(trail, weatherAvailable ? weather : null);
    //     const riskLine = riskItems.length
    //         ? `路线风险提醒：${riskItems.map(r => `${r.title}：${r.detail}`).join("；")}`
    //         : "路线风险提醒：当前路线资料未触发已知风险项，仍需结合现场情况判断。";
    //     const weatherRiskLine = weatherAvailable ? "" : "天气风险提醒：天气数据暂不可用，无法根据预报判断降雨、大风、低温和能见度风险。\n";
    //     const startLine = trail.startName ? `起点：${trail.startName}\\n` : "";
    //     const endLine = trail.endName ? `终点：${trail.endName}\\n` : "";
    //     const clothingLine = generateClothingAdvice(trail, weather).map((item, index) => `${index + 1}. ${item}`).join("\\n");
    //     const text = `【${trail.name}】\\n距离 ${trail.distance}km · 累计爬升 ${trail.ascent}m · 预计 ${trail.hours}h · 体感约 ${feel}km 平路\\n${startLine}${endLine}${weatherLine}\\n${riskLine}\\n${weatherRiskLine}最容易劝退的点：${trail.quitPoint}\\n穿搭建议：\\n${clothingLine}\\n补给：能量胶/能量棒约 ${gelCount} 包，饮水约 ${waterL}L。\\n${trail.terrain.includes("信号盲区") ? "注意：有信号盲区，出发前下载离线轨迹，并告知一位不在场的人你的路线和预计返回时间。\\n" : ""}${trail.terrain.includes("中途无补给") ? "注意：中途无补给点，水和食物按全程带够。\\n" : ""}网页查看路径：${location.origin}${location.pathname.replace("detail.html", "detail.html")}?trail=${trail.id}`;
    //     navigator.clipboard.writeText(text).then(() => { document.getElementById("copyBtn").textContent = "已复制"; }).catch(() => alert("复制失败，请检查浏览器剪贴板权限。"));
    // });


    document.getElementById("copyBtn").addEventListener("click", async () => {
        const weatherLine = weather
            ? `天气：出发日降雨概率 ${weather.rain}%，最高温 ${weather.temp}°C。`
            : "天气：未选出发日期，建议出发前查一次预报。";

        // 每一项代表一行，最后统一生成真正的换行符
        const lines = [
            `【${trail.name}】`,
            `距离 ${trail.distance}km · 累计爬升 ${trail.ascent}m · 预计 ${trail.hours}h · 体感约 ${feel}km 平路`,
            trail.startName ? `起点：${trail.startName}` : "",
            trail.endName ? `终点：${trail.endName}` : "",
            weatherLine,
            `最容易劝退的点：${trail.quitPoint}`,
            "穿搭建议：",
            "1. 内层优先穿排汗速干衣，避免纯棉衣物。",
            "2. 根据天气携带薄抓绒或轻量保暖外套。",
            "3. 有降雨可能时，携带轻便雨衣或防水外层。",
            "4. 有无遮挡路段时，带遮阳帽和防晒霜。",
            "5. 有野径或陡坡路段时，穿抓地力较好的徒步鞋。",
            `补给：能量胶/能量棒约 ${gelCount} 包，饮水约 ${waterL}L。`,
            trail.terrain.includes("信号盲区")
                ? "注意：有信号盲区，出发前下载离线轨迹，并告知他人路线和预计返回时间。"
                : "",
            trail.terrain.includes("中途无补给")
                ? "注意：中途无补给点，水和食物按全程带够。"
                : "",
            `网页查看路径：${location.origin}${location.pathname}?trail=${trail.id}`
        ];

        // 去掉空行，并用真正的换行符连接
        const text = lines.filter(Boolean).join("\n");

        try {
            await navigator.clipboard.writeText(text);
            document.getElementById("copyBtn").textContent = "已复制";
        } catch (error) {
            // 兼容剪贴板 API 不可用的情况
            const textarea = document.createElement("textarea");
            textarea.value = text;
            textarea.style.position = "fixed";
            textarea.style.opacity = "0";
            document.body.appendChild(textarea);
            textarea.select();

            const success = document.execCommand("copy");
            textarea.remove();

            document.getElementById("copyBtn").textContent =
                success ? "已复制" : "复制失败，请手动复制";
        }
    });

}

// 穿搭建议统一由此函数生成；详情页展示与复制分享共用同一份内容
function generateClothingAdvice(trail, weather) {
    const advice = [];
    const hasWeather = weather?.available === true;
    const tempMin = hasWeather ? weather.tempMin : null;
    const tempMax = hasWeather ? weather.temp : null;
    const feelsMin = hasWeather ? weather.apparentMin : null;
    const wind = hasWeather ? weather.wind : null;
    const gust = hasWeather ? weather.gust : null;
    const rain = hasWeather ? weather.rain : null;
    const exposed = trail.terrain.includes("部分路段无遮挡") || trail.terrain.includes("全程暴晒");
    const steepWild = trail.terrain.includes("野径坡度较陡");
    const wild = trail.wildPath === true || trail.terrain.includes("包含野路");
    const slippery = trail.terrain.includes("雨后石板路湿滑") || trail.terrain.includes("雨后湿滑");

    advice.push("内层优先穿排汗速干衣，避免纯棉衣物；出汗后棉质衣物不易干，遇风容易着凉。");
    if (tempMin != null && tempMin <= 5 || feelsMin != null && feelsMin <= 5) {
        advice.push("预报低温或体感接近/低于 5°C，增加保暖中层和防风外层，注意头部与手部保暖。");
    } else if (tempMin != null && tempMin <= 12 || feelsMin != null && feelsMin <= 12) {
        advice.push("早晚或山顶可能偏凉，带可穿脱的薄抓绒或轻量保暖外套。");
    } else if (tempMax != null && tempMax >= 28) {
        advice.push("天气偏热，选择轻薄透气衣物，做好防晒并及时补水。");
    } else {
        advice.push("带一件轻量外套，方便休息或山顶起风时加穿。");
    }

    if (wind != null && wind >= 25 || gust != null && gust >= 40) {
        advice.push("预报风力较大，外层选择防风款；山脊和暴露路段注意防风，避免穿宽松易被风掀起的衣物。");
    }
    if (rain != null && rain >= 35) {
        advice.push(`降雨概率约 ${rain}%，携带轻便雨衣或防水外层；不建议只带雨伞应对山路天气。`);
    }
    if (exposed) advice.push("路线有无遮挡路段，带遮阳帽、防晒霜和太阳镜。");
    if (wild || steepWild || slippery) {
        advice.push("路线包含野径或陡坡/湿滑路段，穿鞋底纹路清晰、抓地力较好的徒步鞋；雨后谨慎下坡。");
    } else {
        advice.push("选择合脚、防滑的运动鞋或徒步鞋，出发前确认鞋底状态。");
    }
    if (trail.hours >= 5) advice.push("徒步时间较长，建议穿已磨合的鞋袜，携带备用袜子以应对潮湿和摩擦。");
    if (!hasWeather) advice.push("当前天气预报不可用，以上穿搭按路线特点给出；出发前请重新查看天气并调整。");
    return advice;
}

function fillContent(trail, weather, gelCount, waterL) {
    const clothing = generateClothingAdvice(trail, weather);
    document.getElementById("layerSlot").innerHTML = clothing.map(item => `<div class="check-item">${item}</div>`).join("");

    const supplies = [
        `<div class="check-item">能量胶/能量棒约 ${gelCount} 包（按每小时约 1 包作粗略准备量；根据个人习惯和实际强度调整）。</div>`,
        `<div class="check-item">饮水约 ${waterL}L。${weather?.available === true && weather.temp != null && weather.temp >= 28 ? `当天预报最高温约 ${weather.temp}°C，注意补水并根据出汗量调整。` : ""}</div>`
    ];
    document.getElementById("supplySlot").innerHTML = supplies.join("");

    const gear = [];
    if (trail.terrain.includes("部分路段需手脚并用") || trail.terrain.includes("野径坡度较陡") || trail.terrain.includes("台阶较多") || trail.wildPath === true) {
        gear.push(`<div class="check-item">路线有台阶、野径或陡坡路段，可按个人习惯携带登山杖；下坡放慢速度，避免膝部承受过大冲击。</div>`);
    }
    if (trail.terrain.includes("信号盲区")) gear.push(`<div class="check-item warn">有信号盲区，出发前下载离线轨迹，并告知一位不在场的人你的路线和预计返回时间。</div>`);
    if (trail.terrain.includes("中途无补给")) gear.push(`<div class="check-item">中途无补给点，水和食物按全程带够，不要依赖途中购买。</div>`);
    document.getElementById("gearSlot").innerHTML = gear.join("") || "<div class='check-item'>暂无路线资料标注的特殊装备要求。</div>";
}
function packItem(label, kg) { return `<label class="check-item" style="font-weight:400;"><input type="checkbox" data-kg="${kg}"> ${label}（约 ${kg}kg）</label>`; }
function updateWeight() {
    let total = 0;
    document.querySelectorAll("#packList input:checked").forEach(cb => { total += parseFloat(cb.dataset.kg); });
    document.getElementById("weightBar").textContent = `当前负重约 ${total.toFixed(1)} kg`;
}

(function boot() {
    const dateInput = document.getElementById("date");
    if (dateInput) {
        dateInput.value = localStorage.getItem("hiking_date") || "";
        dateInput.addEventListener("change", () => {
            if (dateInput.value) localStorage.setItem("hiking_date", dateInput.value);
            else localStorage.removeItem("hiking_date");
        });
    }
    const page = document.body.dataset.page;
    if (page === "index") initIndexPage();
    else if (page === "detail") initDetailPage();
})();
