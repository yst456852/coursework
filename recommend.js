// 路线推荐：先硬性排除，再按偏好评分；不依赖 AI。
function recommendTrails(preferences) {
    const limits = {
        low: { distance: 7, ascent: 300, hours: 4 },
        mid: { distance: 14, ascent: 750, hours: 7 },
        high: { distance: 20, ascent: 1300, hours: 9 },
        exp: { distance: 30, ascent: 2000, hours: 12 }
    };
    const base = limits[preferences.fitness] || limits.mid;
    const timeLimit = preferences.time === "half" ? 4 : preferences.time === "most" ? 6 : 12;
    const hardLimits = { distance: base.distance, ascent: base.ascent, hours: Math.min(base.hours, timeLimit) };

    const evaluated = TRAILS.map(trail => {
        const reasons = [], cautions = [];
        let excluded = false;
        const reject = reason => { excluded = true; cautions.push(reason); };

        if (trail.distance > hardLimits.distance) reject(`距离 ${trail.distance}km，超过当前体力水平建议范围（${hardLimits.distance}km）`);
        if (trail.ascent > hardLimits.ascent) reject(`累计爬升 ${trail.ascent}m，超过当前建议范围（${hardLimits.ascent}m）`);
        if (trail.hours > hardLimits.hours) reject(`预计耗时 ${trail.hours}h，超过可用时间范围（${hardLimits.hours}h）`);
        if (preferences.experience === "no" && trail.hours >= 8) reject("路线时间较长，不建议没有徒步经验时首次挑战");
        if (preferences.company === "child" && (trail.wildPath === true || trail.distance > 8 || trail.ascent > 350 || trail.terrain.includes("部分路段需手脚并用"))) reject("带儿童同行时，这条路线的距离、爬升或路况偏难");
        if (preferences.company === "elder" && (trail.wildPath === true || trail.distance > 10 || trail.ascent > 400 || trail.terrain.includes("台阶较多"))) reject("带长辈同行时，这条路线的台阶、距离或爬升负担偏大");
        if (preferences.company === "alone" && preferences.fitness === "low" && trail.terrain.includes("信号盲区")) reject("体力基础较弱且独自出行，不建议选择存在信号盲区的路线");
        if (preferences.wild === "no" && trail.wildPath === true) reject("你选择不接受野路，这条路线包含野径/非标准步道信息");

        let score = 50;
        const distanceRatio = trail.distance / Math.max(1, hardLimits.distance);
        const ascentRatio = trail.ascent / Math.max(1, hardLimits.ascent);
        score += Math.max(-12, 10 - Math.abs(0.72 - distanceRatio) * 18);
        score += Math.max(-12, 10 - Math.abs(0.68 - ascentRatio) * 18);
        if (preferences.experience === "yes" && trail.hours >= 5) { score += 5; reasons.push("你的徒步经验有助于应对较长行程"); }
        if (preferences.experience === "no" && trail.hours <= 5 && trail.ascent <= 650) { score += 8; reasons.push("路线时长和爬升相对适合作为入门尝试"); }
        if (preferences.climb === "like") {
            score += Math.min(12, trail.ascent / 100);
            reasons.push(`累计爬升 ${trail.ascent}m，符合你喜欢爬升的偏好`);
        } else if (preferences.climb === "avoid") {
            score -= Math.min(18, trail.ascent / 80);
            if (trail.ascent <= 350) reasons.push("累计爬升相对较少");
            else cautions.push("你倾向避开大爬升，这条路线爬升量偏高");
        }
        if (preferences.wild === "yes" && trail.wildPath === true) { score += 8; reasons.push("路线包含野径，符合你接受野路的偏好"); }
        if (trail.wildPath == null) cautions.push("路线资料尚未确认是否包含野路，不能据此保证全程为成熟步道");
        if (trail.terrain.includes("有补水点")) { score += 3; reasons.push("路线资料标注有补水点"); }
        if (trail.terrain.includes("中途无补给")) cautions.push("路线资料标注中途无补给，需要自备饮水和食物");
        if (trail.terrain.includes("信号盲区")) cautions.push("路线资料标注存在信号盲区，建议提前下载离线轨迹");
        if (trail.terrain.includes("台阶较多")) cautions.push("台阶较多，下坡时注意控制速度和膝盖负担");
        if (!reasons.length) reasons.push("距离、爬升和预计耗时与当前条件基本匹配");
        return { trail, score: Math.max(0, Math.min(100, Math.round(score))), excluded, reasons, cautions };
    });

    const eligible = evaluated.filter(x => !x.excluded).sort((a, b) => b.score - a.score);
    const rejected = evaluated.filter(x => x.excluded);
    return { recommended: eligible.slice(0, 3), alternatives: eligible.slice(3), rejected, all: evaluated };
}

function recommendationHTML(result) {
    const why = result.reasons.map(x => `<li>${x}</li>`).join("");
    const caution = result.cautions.length ? `<div class="recommend-cautions"><strong>出发前留意</strong><ul>${result.cautions.map(x => `<li>${x}</li>`).join("")}</ul></div>` : "";
    return `<div class="recommend-reasons"><strong>推荐理由</strong><ul>${why}</ul></div>${caution}`;
}
