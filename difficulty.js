// 基于三维 GPS 轨迹估算海拔剖面、坡度与连续爬升段。
function haversineMeters(a, b) {
    const rad = Math.PI / 180, R = 6371000;
    const p1 = a[1] * rad, p2 = b[1] * rad;
    const dp = (b[1] - a[1]) * rad, dl = (b[0] - a[0]) * rad;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}
function medianSmooth(values, windowSize = 9) {
    const r = Math.floor(windowSize / 2);
    return values.map((_, i) => {
        const slice = values.slice(Math.max(0, i - r), Math.min(values.length, i + r + 1)).sort((a, b) => a - b);
        return slice[Math.floor(slice.length / 2)];
    });
}
function analyzeTrailDifficulty(trail) {
    const coords = trail.coords || [];
    if (coords.length < 3 || coords.some(p => p.length < 3 || !Number.isFinite(p[2]))) {
        return { available: false, fitness: "暂不可分析", technical: "资料不足", ascentEstimate: null, descentEstimate: null, profile: [] };
    }
    const elevations = medianSmooth(coords.map(p => p[2]));
    let distance = 0, ascent = 0, descent = 0, uphillRun = 0, downhillRun = 0, longestUphill = 0, longestDownhill = 0;
    const cumulative = [0];
    const profile = [{ distance: 0, elevation: elevations[0] }];
    let nextSample = 100;
    for (let i = 1; i < coords.length; i++) {
        const segment = haversineMeters(coords[i - 1], coords[i]);
        if (!Number.isFinite(segment) || segment <= 0) continue;
        distance += segment;
        cumulative.push(distance);
        const dh = elevations[i] - elevations[i - 1];
        if (dh > 0.5) { ascent += dh; uphillRun += segment; longestDownhill = Math.max(longestDownhill, downhillRun); downhillRun = 0; }
        else if (dh < -0.5) { descent += -dh; downhillRun += segment; longestUphill = Math.max(longestUphill, uphillRun); uphillRun = 0; }
        else { longestUphill = Math.max(longestUphill, uphillRun); longestDownhill = Math.max(longestDownhill, downhillRun); uphillRun = 0; downhillRun = 0; }
        if (distance >= nextSample) { profile.push({ distance: Math.round(distance), elevation: elevations[i] }); nextSample += 100; }
    }
    longestUphill = Math.max(longestUphill, uphillRun);
    longestDownhill = Math.max(longestDownhill, downhillRun);
    const slopeValues = [];
    for (let i = 0; i < coords.length; i++) {
        let j = i + 1;
        while (j < coords.length && cumulative[j] - cumulative[i] < 100) j++;
        if (j < coords.length) {
            const run = cumulative[j] - cumulative[i];
            if (run >= 80) slopeValues.push(Math.abs(elevations[j] - elevations[i]) / run * 100);
        }
    }
    slopeValues.sort((a, b) => a - b);
    const slopeP95 = slopeValues.length ? slopeValues[Math.floor((slopeValues.length - 1) * 0.95)] : 0;
    const fitnessScore = trail.distance * 0.8 + trail.ascent / 100 + trail.hours * 0.7;
    const fitness = fitnessScore < 13 ? "较轻" : fitnessScore < 23 ? "中等" : fitnessScore < 34 ? "较高" : "高强度";
    const steepWild = trail.terrain.some(x => x.includes("野径坡度较陡") || x.includes("手脚并用"));
    const technical = steepWild ? "较高（含野径/陡坡）" : trail.wildPath === true ? "中等偏高（包含野路）" : trail.terrain.includes("台阶较多") ? "中等（台阶较多）" : "较低（按已录入路况判断）";
    return {
        available: true, fitness, technical,
        ascentEstimate: Math.round(ascent), descentEstimate: Math.round(descent),
        maxGrade: Math.round(slopeP95 * 10) / 10,
        longestUphill: Math.round(longestUphill),
        longestDownhill: Math.round(longestDownhill),
        minElevation: Math.round(Math.min(...elevations)), maxElevation: Math.round(Math.max(...elevations)),
        profile
    };
}
function elevationProfileHTML(analysis) {
    if (!analysis.available || analysis.profile.length < 2) return `<p class="muted">暂无可用海拔轨迹，暂时无法绘制剖面。</p>`;
    const pts = analysis.profile;
    const min = Math.min(...pts.map(p => p.elevation)), max = Math.max(...pts.map(p => p.elevation));
    const span = Math.max(1, max - min), w = 640, h = 170, pad = 12;
    const poly = pts.map((p, i) => `${pad + i / (pts.length - 1) * (w - pad * 2)},${h - pad - (p.elevation - min) / span * (h - pad * 2)}`).join(" ");
    return `<div class="elevation-chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="海拔剖面图"><polyline points="${poly}" fill="none" stroke="#2d6a4f" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg><div class="chart-axis"><span>${min}m</span><span>沿途距离（约每 100m 采样）</span><span>${max}m</span></div></div>`;
}
function difficultyHTML(trail) {
    const a = analyzeTrailDifficulty(trail);
    if (!a.available) return `<div class="card"><div class="section-title">路线难度解释</div><p>当前路线没有完整三维海拔数据。</p></div>`;
    return `<div class="card"><div class="section-title">路线难度解释</div><div class="difficulty-grid"><div><span>体力难度</span><strong>${a.fitness}</strong></div><div><span>技术难度</span><strong>${a.technical}</strong></div></div><p class="small-note">体力难度综合距离、累计爬升和预计耗时；技术难度根据已录入的台阶、野径等路况标签判断。</p>${elevationProfileHTML(a)}<div class="stats-line">轨迹平滑估算爬升 ${a.ascentEstimate}m · 下降 ${a.descentEstimate}m · 海拔 ${a.minElevation}–${a.maxElevation}m</div><div class="stats-line">最长连续上升段约 ${a.longestUphill}m · 最长连续下降段约 ${a.longestDownhill}m · 局部坡度参考值（100m窗口95分位）约 ${a.maxGrade}%</div><p class="small-note">GPS 海拔存在测量噪声，以上是平滑轨迹估算值；累计爬升展示仍以路线资料记录值为准，坡度为轨迹窗口估算参考值，不等同于现场每一处的真实坡度。</p></div>`;
}
