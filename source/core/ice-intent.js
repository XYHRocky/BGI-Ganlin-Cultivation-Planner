// 冰城 v2.8.2，仅供授权评审，见 ICE-NOTICE.md
/**
 * 路线意图识别（v2.7）
 *
 * 目标：AutoPathing 里新增材料/新增路线时，不改配队规则也能自动知道这条路线要什么。
 * 这里只做纯解析，不碰界面和文件：
 *  1) positions[].action：BGI 的动作本身就写明了角色/元素需求
 *     （nahida_collect、linnea_mining、水/火/雷/风/冰/草/岩采集、combat_script 等）；
 *  2) info.description：作者写的「刚需钟离」「要求队伍（草神-琴团长），琴可换万叶」
 *     「建议带风系/不建议法器角色」等说明；
 * 3) 不认识的 action 只记录、不在这里拦路线，交给 main.js 的失败隔离兜底。
 */
var RouteIntent = (function () {
    // BGI 元素采集动作 → 中文元素
    var ELEMENT_ACTIONS = {
        pyro_collect: "火",
        electro_collect: "雷",
        anemo_collect: "风",
        hydro_collect: "水",
        cryo_collect: "冰",
        dendro_collect: "草",
        geo_collect: "岩"
    };

    // 动作名直接对应一个具体角色
    var ROLE_ACTIONS = {
        nahida_collect: "纳西妲",
        linnea_mining: "莉奈娅"
    };

    // 不需要角色、只是位移/打怪/拾取/钓鱼/挖矿（挖矿用钟离/大剑只是更快，不是硬需求）
    var BENIGN_ACTIONS = {
        combat_script: 1, stop_flying: 1, fight: 1, mining: 1,
        up_down_grab_leaf: 1, pick_around: 1, force_tp: 1,
        use_gadget: 1, log_output: 1, fishing: 1, pick_up_collect: 1, set_time: 1
    };

    var KNOWN_ACTIONS = {};
    (function initKnown() {
        var k;
        for (k in ELEMENT_ACTIONS) if (ELEMENT_ACTIONS.hasOwnProperty(k)) KNOWN_ACTIONS[k] = 1;
        for (k in ROLE_ACTIONS) if (ROLE_ACTIONS.hasOwnProperty(k)) KNOWN_ACTIONS[k] = 1;
        for (k in BENIGN_ACTIONS) if (BENIGN_ACTIONS.hasOwnProperty(k)) KNOWN_ACTIONS[k] = 1;
    })();

    function pushUnique(arr, v) {
        if (v && arr.indexOf(v) < 0) arr.push(v);
    }

    function addSlot(slots, level, chain) {
        var clean = [];
        for (var i = 0; i < chain.length; i++) pushUnique(clean, chain[i]);
        if (!clean.length) return null;
        for (var j = 0; j < slots.length; j++) {
            var s = slots[j];
            if (s.chain.length === clean.length) {
                var same = true;
                for (var k = 0; k < clean.length; k++) {
                    if (s.chain.indexOf(clean[k]) < 0) { same = false; break; }
                }
                if (same) {
                    // 前文先当成软偏好、后文又写明刚需时升级成硬槽
                    if ((level || "soft") === "hard") s.level = "hard";
                    return s;
                }
            }
        }
        var slot = { level: level || "soft", chain: clean };
        slots.push(slot);
        return slot;
    }

    function slotContaining(slots, role) {
        for (var i = slots.length - 1; i >= 0; i--) {
            if (slots[i].chain.indexOf(role) >= 0) return slots[i];
        }
        return null;
    }

    /**
     * 解析路线说明里的角色/元素需求。
     * helpers:
     *   collectRoles(text) -> 角色正式名数组（不过滤「建议/推荐」，但会过滤被否定的角色）
     *   canonicalOf(text)  -> 单个角色名
     */
    function parseDescription(desc, helpers) {
        var out = { hardSlots: [], softRoles: [], avoidCatalyst: false, notes: [] };
        var text = String(desc == null ? "" : desc).replace(/\r/g, "\n").replace(/\u3000/g, " ");
        if (!text.trim()) return out;

        if (/不建议.{0,5}法器|别用.{0,5}法器|不要.{0,5}法器|不带.{0,5}法器|法器.{0,4}(不建议|别带|不要|不用)|不能用.{0,5}法器/.test(text)) {
            out.avoidCatalyst = true;
            out.notes.push("说明不建议法器角色");
        }

        var templates = [];
        var sentences = text.split(/[\n。！？!?；;]+/);
        for (var si = 0; si < sentences.length; si++) {
            var sentence = String(sentences[si] || "").trim();
            if (!sentence) continue;
            // 「要过钟离传说任务」这种是任务说明，不是配队要求
            if (/任务|传说|剧情|成就|副本/.test(sentence) && !/(要求队伍|刚需|必须|必带)/.test(sentence)) continue;

            // 只有「要求队伍/要求角色」这种整句都在说阵容的，才把硬需求扩散到逗号隔开的各段；
// 「必须带万叶，钟离可换盾辅」「刚需钟离，如双风/迪希雅等」只认带硬词的那一段。
            var sentenceHard = /(要求队伍|要求角色)/.test(sentence);
            var sentenceStart = templates.length;
            var sentenceSlots = [];
            var protectedRoles = {};
            var othersReplaceable = false;
            var examplesMode = false;

            // 括号也当分隔符：要求队伍（草神-琴团长，琴可换万叶）拆成三段处理
            var parts = sentence.split(/[，,（）()]+/);
            for (var pi = 0; pi < parts.length; pi++) {
                var part = String(parts[pi] || "").trim();
                if (!part) continue;
                // 「录制队友无任何加速效果，如双风，佳明，迪希雅，罗莎莉亚等」是举例，不是硬需求
                if (/录制队友|^(如|例如|比如|像|包括|以及|队友)/.test(part)) examplesMode = true;
                var roles = [];
                try { roles = helpers && helpers.collectRoles ? helpers.collectRoles(part) : []; } catch (e) { roles = []; }
                if (!roles || !roles.length) {
                    if (/其余.*(任意|随便|随意|替换)|其他.*(任意|随便|随意|替换)|其余可选|其他可选/.test(part)) othersReplaceable = true;
                    continue;
                }

                var clean = [];
                for (var ri = 0; ri < roles.length; ri++) {
                    var c = "";
                    try { c = helpers && helpers.canonicalOf ? helpers.canonicalOf(roles[ri]) : roles[ri]; } catch (e2) { c = roles[ri]; }
                    if (!c) c = roles[ri];
                    pushUnique(clean, c);
                }
                if (!clean.length) continue;

                if (/不可替换|不能换|不可换|不能替换|固定|必带|刚需/.test(part)) {
                    for (var pr = 0; pr < clean.length; pr++) protectedRoles[clean[pr]] = 1;
                }
                if (/其余.*(任意|随便|随意|替换)|其他.*(任意|随便|随意|替换)|其余可选|其他可选/.test(part)) othersReplaceable = true;

                var alt = /(可换|可以换|可替换|替换成|换成|换为)/.test(part)
                    && !/不可替换|不能换|不能替换|不可换/.test(part);
                var isOr = /或|任一|其中一个|\//.test(part);
                var negHard = /(不需要|无需|不用|没有也行|非必须|不强制|可省)/.test(part);
                var selfHardWord = /(刚需|必须|必带|需携带|需要携带|需带|需要带|要求队伍|要求角色|只认|绑定|只能|固定带)/.test(part)
                    || (/(需要|缺|没有)/.test(part) && /(跳过|不行|别跑|不能跑|无法)/.test(part));
                var isHard = (selfHardWord || sentenceHard) && !negHard && !othersReplaceable
                    && !(examplesMode && !selfHardWord);

                if (alt) {
                    // 「琴可换万叶」：不管角色名在句子里谁先谁后，找到已经在计划里的那个角色槽，
                    // 把另一个补成备选；只写「琴可换」没写换谁时，把琴降成软偏好，不硬卡账号。
                    var host = null;
                    var baseRole = "";
                    for (var hi = 0; hi < clean.length; hi++) {
                        var hh = slotContaining(templates, clean[hi]);
                        if (hh) { host = hh; baseRole = clean[hi]; break; }
                    }
                    if (host) {
                        for (var ai = 0; ai < clean.length; ai++) {
                            if (clean[ai] !== baseRole) pushUnique(host.chain, clean[ai]);
                        }
                        if (host.chain.length === 1) host.level = "soft";
                        out.notes.push("说明：" + baseRole + " 可换");
                        continue;
                    }
                    if (clean.length >= 2) {
                        var aslot = addSlot(templates, isHard ? "hard" : "soft", clean);
                        if (aslot) sentenceSlots.push(aslot);
                        out.notes.push("说明：" + clean.join(" 或 "));
                        continue;
                    }
                }

                var level = isHard ? "hard" : "soft";
                if (isOr && clean.length > 1) {
                    var oslot = addSlot(templates, level, clean);
                    if (oslot) sentenceSlots.push(oslot);
                    out.notes.push("说明：" + clean.join(" 或 "));
                } else {
                    for (var ci = 0; ci < clean.length; ci++) {
                        var cslot = addSlot(templates, level, [clean[ci]]);
                        if (cslot) sentenceSlots.push(cslot);
                    }
                }
            }
            // 「草神不可替换，其余任意替换」：只保留保护名单里的硬需求，其余降为软偏好
            if (othersReplaceable) {
                for (var ts = sentenceStart; ts < templates.length; ts++) {
                    var t = templates[ts];
                    if (t.level !== "hard") continue;
                    var protect = false;
                    for (var tc = 0; tc < t.chain.length; tc++) {
                        if (protectedRoles[t.chain[tc]]) { protect = true; break; }
                    }
                    if (!protect) t.level = "soft";
                }
            }
        }

        var softMap = {};
        for (var i = 0; i < templates.length; i++) {
            var t = templates[i];
            if (t.level === "hard") {
                out.hardSlots.push({ chain: t.chain.slice() });
            } else {
                for (var j = 0; j < t.chain.length; j++) softMap[t.chain[j]] = 1;
            }
        }
        // 同时出现在硬需求和软需求里的人只算硬需求
        var hardRoles = {};
        for (var h = 0; h < out.hardSlots.length; h++) {
            for (var hc = 0; hc < out.hardSlots[h].chain.length; hc++) hardRoles[out.hardSlots[h].chain[hc]] = 1;
        }
        for (var nm in softMap) {
            if (softMap.hasOwnProperty(nm) && !hardRoles[nm]) out.softRoles.push(nm);
        }
        return out;
    }

    /**
     * 解析一条路线 JSON 文本。
     * @returns {
     *   scriptRoles: string[],   // 动作/简易策略点名的角色
     *   elements: string[],      // 动作要求的元素中文单字
     *   descHard: [{chain:string[]}],
     *   descSoft: string[],
     *   softRoles: string[],
     *   avoidCatalyst: boolean,
     *   unknownActions: string[],
     *   actionCounts: Object
     * }
     */
    function parseRoute(raw, helpers) {
        var out = {
            scriptRoles: [], elements: [], descHard: [], descSoft: [], softRoles: [],
            avoidCatalyst: false, unknownActions: [], actionCounts: {}, notes: []
        };
        var obj = null;
        try { obj = typeof raw === "string" ? JSON.parse(raw.replace(/^\uFEFF/, "")) : raw; } catch (e) { obj = null; }
        if (!obj) return out;

        var pos = obj.positions || [];
        var actionMap = {};
        for (var i = 0; i < pos.length; i++) {
            var p = pos[i] || {};
            var act = String(p.action || "").trim();
            if (!act) continue;
            actionMap[act] = (actionMap[act] || 0) + 1;

            if (ROLE_ACTIONS[act]) {
                pushUnique(out.scriptRoles, ROLE_ACTIONS[act]);
                continue;
            }
            if (ELEMENT_ACTIONS[act]) {
                pushUnique(out.elements, ELEMENT_ACTIONS[act]);
                continue;
            }
            if (act === "combat_script") {
                var ap = String(p.action_params || "").trim();
                if (!ap) continue;
                var hits = [];
                try { hits = helpers && helpers.collectRoles ? helpers.collectRoles(ap) : []; } catch (eCol) { hits = []; }
                if (hits && hits.length) {
                    for (var hj = 0; hj < hits.length; hj++) {
                        var hnm = "";
                        try { hnm = helpers && helpers.canonicalOf ? helpers.canonicalOf(hits[hj]) : hits[hj]; } catch (eH) { hnm = hits[hj]; }
                        if (hnm) pushUnique(out.scriptRoles, hnm);
                    }
                    continue;
                }
                // 没有 collectRoles 时按分号分段兜底（实际脚本里通常走上面的完整识别）
                var chunks = ap.split(/[;；\n]+/);
                for (var ci2 = 0; ci2 < chunks.length; ci2++) {
                    var head = String(chunks[ci2] || "").trim().split(/\s+/)[0] || "";
                    if (!head || /[()=]/.test(head)) continue;
                    var segs = head.split(/[\/,，、]/);
                    for (var j = 0; j < segs.length; j++) {
                        var seg = String(segs[j] || "").trim();
                        if (!seg) continue;
                        var nm = "";
                        try { nm = helpers && helpers.canonicalOf ? helpers.canonicalOf(seg) : seg; } catch (eC) { nm = seg; }
                        if (nm && /[\u4e00-\u9fa5A-Za-z]/.test(nm)) pushUnique(out.scriptRoles, nm);
                    }
                }
                continue;
            }
            if (BENIGN_ACTIONS[act]) continue;
            // 不认识的新动作：记录下来，由上层一次性提示；不直接当成角色需求
            pushUnique(out.unknownActions, act);
        }
        out.actionCounts = actionMap;

        var info = obj.info || {};
        var desc = String(info.description || "");
        var parsed = parseDescription(desc, helpers || {});
        out.descHard = parsed.hardSlots || [];
        out.descSoft = parsed.softRoles || [];
        out.avoidCatalyst = !!parsed.avoidCatalyst;
        out.notes = parsed.notes || [];

        // 软偏好里去掉说明里的硬需求角色
        var hardSet = {};
        for (var d = 0; d < out.descHard.length; d++) {
            for (var dc = 0; dc < out.descHard[d].chain.length; dc++) hardSet[out.descHard[d].chain[dc]] = 1;
        }
        for (var s = 0; s < out.descSoft.length; s++) {
            if (!hardSet[out.descSoft[s]]) pushUnique(out.softRoles, out.descSoft[s]);
        }
        return out;
    }

    return {
        parseDescription: parseDescription,
        parseRoute: parseRoute,
        ELEMENT_ACTIONS: ELEMENT_ACTIONS,
        ROLE_ACTIONS: ROLE_ACTIONS,
        KNOWN_ACTIONS: KNOWN_ACTIONS,
        BENIGN_ACTIONS: BENIGN_ACTIONS
    };
})();
export { RouteIntent };
