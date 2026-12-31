# 甘霖养成规划助手 | Ganlin Cultivation Planner

**角色你来选，材料自动刷！**

基于 BetterGI 的社区智能养成规划工具（原角色一键养成增强版）。

## 下载与使用

- **[下载 RC2.5 联网安装包（推荐）](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/releases/download/v1.0.0-rc2.5/Ganlin-Cultivation-Planner-v1.0.0-rc2.5-online.zip)**
- [完整内置 Node 备用包](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/releases/download/v1.0.0-rc2.5/Ganlin-Cultivation-Planner-v1.0.0-rc2.5.zip)
- [1.0 发布说明与 SHA-256](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/releases/tag/v1.0.0-rc2.5)
- [完整使用说明](使用说明.md) · [AI 配置指南](source/settings/AI-guide.md) · [功能验收](发布候选验收.md) · [安装专项验收](安装体验验收.md)
- [历史 v0.9.6 及更早版本](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/tree/installers) · [独立材料折算补丁](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/tree/material-fold)

**完整解压 → 双击「一键安装.cmd」→ 等甘霖自动打开。** 正常情况下无需确认安装位置、输入命令或点完成，自动创建桌面快捷方式。仅在目录不明确、BGI 正在运行或安装失败时按弹窗处理。推荐 OCR V6。测试候选版支持 BGI 0.68/0.69，首次建议仅生成计划/零预算，原生战斗策略由玩家配置。

## 四大功能

| 模式 | 功能 |
| --- | --- |
| 角色养成 | 角色、等级、天赋与武器目标；自动盘点、计算缺口 |
| 材料库存 | 指定材料及数量，经验书、摩拉与地脉花地区选择 |
| 刷圣遗物 | 按套装选择，同一秘境自动合并 |
| 每日养成 | 一键接入已有 BGI 一条龙，智能树脂与养成、智能补委托、智能材料采集 |

全新独立桌面配置、按需缺失路线检测、智能采集配队、AI 四模式辅助配置。项目负责规划材料及刷取，不自动升级角色。

![深色界面](说明图片/深色界面.png)

**反馈 QQ 群：1128338336** · [Issues](https://github.com/XYHRocky/BGI-Ganlin-Cultivation-Planner/issues)

1.0 RC2.3 为公开测试候选版；提供联网版与内置 Node 备用版、增加依赖多源和离线入口。RC2.2 已修复 RC2.1 改名后桌面入口仍要求旧 R4 描述的问题。升级时保留原配置，Windows 隔离安装、快捷方式及真实配置窗口已复验通过。RC1 的 504 项离线回归及部分实机验证为历史记录；本次不重复游戏测试。完整每日与部分额外树脂场景仍待验证。

感谢 yunxi、吉吉喵、冰城、DarkFlameMaster、LeiShi1313 和 BetterGI 社区开发者及路线作者。非 BGI 官方项目，相关许可与署名见 [第三方说明](source/THIRD_PARTY_NOTICES.md)；请自行评估游戏自动化风险。

<details>
<summary>配置与树脂使用边界</summary>

交流与反馈 QQ 群：1128338336。

先读[一键下载与完整使用说明](使用说明.md) · [本地与聊天 AI 指南](source/settings/AI-guide.md) · [改动和验收边界](变更说明.md)

Windows 公开测试候选 RC2.3。双击一键安装，自动建立桌面快捷方式；AI 完全可选。原调度器主组仍叫「角色一键养成增强版」。确认启动只提供手动交接。首次请设预算 0 并仅生成计划。

请保留 source 内全部作者署名、许可证、THIRD_PARTY_NOTICES.md、ICE-NOTICE.md 和冰城改动说明。图标为用户提供的非官方甘雨同人形象。脚本工程的许可证不等于其他素材的再分发许可。


当前1.0新版配置中原粹每日上限默认200，按10点调节；浓缩与脆弱独立授权，默认关闭，脆弱可设置每日最多个数（默认2），不占用原粹每日额度。预算0不代表已经授权的额外道具被关闭，完全不消耗须同时关闭两种道具。已有浓缩优先，脆弱仅在普通树脂不足时使用。首领仅在明确授权且核实库存与不足时单枚补充；不购买、不合成、不使用须臾或原石。旧共享预算配置保持原有授权，须重新保存新版配置才迁移。

材料库存新增「大英雄的经验」和「摩拉」。添加任一目标后，可在材料目标内选择地区（默认蒙德）；备用经验花/摩拉花也使用该模式的同一地区。仅按实际确认的库存缺口刷取，达标即停。地脉花通过已验证的原生分项参数或独立兼容流程领取；路线、战斗、库存或两帧奖励画面未确认时停止，不自动购买且不误用其他树脂。实测0.69蒙德经验花的路线、战斗、拾取和20点原粹领奖分段通过；其它地区及地脉花额外道具领取尚未逐一实机核实。


</details>

RC2.5 提供两种安装包：推荐联网版（*-online.zip），自动检测已安装的 Node.js 22+，缺失时从多个镜像下载并按官方 SHA256 校验。若下载失败，从 QQ 反馈群 1128338336 获取官方 Node.js 22.24.0 Windows 安装程序（通常选 x64，Windows ARM64 则选 ARM64），安装完成后重新双击一键安装.cmd。也可改用包含 x64/ARM64 Node 的完整备用包（Ganlin-Cultivation-Planner-v1.0.0-rc2.5.zip）。其他缺失 BGI 依赖仍可能需要联网。不要下载 GitHub 自动生成的 Source code 源码 ZIP。

RC2.4 安装器热修：修复 curl 下载进度误判为 PowerShell 致命错误；将下载诊断与真正的退出状态区分，放宽慢速网络超时。游戏运行代码与 RC2.3 相同，已有用户无需迁移配置。

RC2.5：下载专项复查。优先本机已有资源及逐项验证缓存；错误网页、半截压缩包或哈希不符都会自动切换来源；整仓获取不可用则按固定版本逐项下载缺失依赖，不重下已验证文件。离线文件损坏会尝试可用网络源，安装窗口显示已等待时间。仍需要可访问官方资源或提供经过校验的备用文件；不关闭安全软件，不跳过校验。
