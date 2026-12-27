# 怪物材料折算停刷 · 独立补丁归档

这是「角色一键养成增强版」之前的独立补丁系列，与主分支 v0.9.x 完整养成插件不同。只希望给原「背包材料统计系统」增加 3:1 材料折算达标停刷功能的玩家，可选择本归档中的 v0.2.0（历史社区测试版）。无需同时安装完整养成增强版；不要在其生成的依赖目录叠加此补丁。

**验证环境：BetterGI 0.68.0、背包材料统计系统 v2.77。** 未在 0.69 或未来版本验证独立补丁，不保证兼容。安装前检查版本和核心文件哈希；若不兼容不要强装。

| 版本 | 下载 | 说明 | SHA-256 |
|---|---|---|---|
| undefined | [原始 ZIP](https://github.com/XYHRocky/BGI-GenshinCultivationPlanner-Enhanced/raw/material-fold/BGI-MaterialFold-Patch-v0.2.0.zip) | 自动适配新增材料；独立补丁的最后已发布测试版 | `2375183cd6435eeb85115ff91f8ecdd95431f395b6bbf7f2db578bd5bd321135` |
| undefined | [原始 ZIP](https://github.com/XYHRocky/BGI-GenshinCultivationPlanner-Enhanced/raw/material-fold/BGI-MaterialFold-Patch-v0.1.2.zip) | 智能安装器，折算逻辑与 v0.1.1 相同 | `4c6ef60e26937e38ada959f7fa5bbd0459c2137c4395c77fcd0a5d8188efbcae` |
| undefined | [原始 ZIP](https://github.com/XYHRocky/BGI-GenshinCultivationPlanner-Enhanced/raw/material-fold/BGI-MaterialFold-Patch-v0.1.1.zip) | 实机折算停刷，修正材料品质顺序 | `6a9d253aeb843121d0a71f8c74c52c5daaf12051688cdf6f69a1fbfdbcb8e353` |
| undefined | [原始 ZIP](https://github.com/XYHRocky/BGI-GenshinCultivationPlanner-Enhanced/raw/material-fold/BGI-MaterialFold-Patch-v0.1.0.zip) | 最初候选，仅离线验证；历史回溯 | `3e78b22f5dbe1f57ffe47591caef9563aafb95e1d17d02449de2438cec302512` |

## 使用

从 BGI 官方脚本仓库订阅原「背包材料统计系统」，退出 BGI，解压补丁并运行「安装补丁.cmd」，按安装提示操作。建议先在独立测试副本验证；阅读 ZIP 内 README（含卸载、详细测试及限制）。填写低、中、高品质最终库存，例如 `丘丘人=0,18,36`，不要同时启用「合成台平衡」。只计算折算、不实际合成。原生代码更新后若哈希不符，安装器会拒绝继续。

## 来源与边界

原脚本作者：吉吉喵（[JJMdzh](https://github.com/JJMdzh)），基线为 [BGI 官方脚本仓库 b9a2a619](https://github.com/babalae/bettergi-scripts-list/tree/b9a2a61919eeef28bdb1e92c125e7b10252e6837)。本补丁由项目维护者提出需求、AI 辅助实现，非官方发布；只包含新增模块、最小差异与安装卸载工具，不包含完整原插件、地图路线、图片或个人记录。保留原始包署名、说明与权利边界，不额外授予第三方代码或素材的许可。第三方自动化存在账号风险。

[返回角色一键养成增强版主页](https://github.com/XYHRocky/BGI-GenshinCultivationPlanner-Enhanced)
