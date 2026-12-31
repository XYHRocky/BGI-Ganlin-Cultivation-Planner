# 采集配队来源和转交边界

本模块在冰城原作者同意公开整合后发布。冰城提供的《背包统计和采集（自动配队测试）》v2.8.2 ZIP 的 SHA-256 为 D3051DB7BF7F9C64719E4160F3DAADA028C035F1418AC3BEBFC7DCB1A3A6CAE2。维护者确认冰城同意本次源码复用与公开发布整合版；单独上游素材的权利仍归各自权利人。未打包原 main.js、人物图片、模型、玩家配置及历史记录。

- lib/route_intent.js 直接保留解析器并导出为模块 core/ice-intent.js，额外安全校验在 core/smart-gather.js。
- lib/party_auto.js 的流程、槽位坐标、名单 OCR 与最少改动思路重构为纯约束求解和有限界面适配。data/characters.json 的别名、data/material_roles.json 的采集要求结合现有角色表整理成 core/gather-data.js。未使用原有跨运行持有文件或自动换怪物队逻辑。
- 仅接受独立可核实的硬条件。无法明确判断时停止。原版路线声明和按键次数均不计入收益。上游其他项目和许可见 THIRD_PARTY_NOTICES.md。

## 冰城原 README 的鸣谢


这脚本能跑起来，沾了不少现成脚本和路线作者的光：

- 感谢 [吉吉喵](https://github.com/JJMdzh) 的《背包材料统计》——弹窗素材、月卡连点、开局执行清单的格式都是照着他的做法来的。
- 感谢 [mno](https://github.com/Bedrockx) 的《采集cd管理》——CD 管理和路线记录思路参考了它，v2.8.0 的食材加工流程和模板也是照着它做的。
- 感谢 [Ayaka-Main](https://github.com/Patrick-Ze) 的《带CD管理和目标设定的自动采集》（CD-Aware-AutoGather）——联机房主识别、目标数量表的分层继承是照这个思路做的。
- 感谢 起个名字好难的喵、秋云 的《回神像切换指定队伍(换队)加速版》——换队和回神像这部分少走了很多弯路。
- 感谢 [BetterGI](https://github.com/huiyadanli) 和各位贡献者，脚本底层全靠它。
- 最后谢谢路线库里写路线的各位：@彩虹QQ人、@彩虹丘丘人、@蜜柑魚、@MissDan、@Annijang、@汐、@白白喵、@Tool_tingsu、@愚溪、@海豹穹穹队、@灰林鸮、@忆雪晴、@mno、@起个名字好难的喵、@秋云……名单肯定不全，漏掉的作者也一并谢谢了。没有这些路线，脚本再能换队也没地方跑。

有漏掉的名字欢迎在仓库里提醒我补上。