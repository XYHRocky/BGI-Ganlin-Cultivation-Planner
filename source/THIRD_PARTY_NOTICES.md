# 第三方软件与数据说明

本项目的开发期数据生成工具使用了 [genshin-db](https://github.com/theBowja/genshin-db)。生成后的静态规则数据随脚本发布，运行时不依赖该 npm 包。

## genshin-db

MIT License

Copyright (c) 2020 theBowja

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

《原神》及相关名称、图像与游戏数据的权利归其各自权利人所有。本项目为非官方社区脚本，与米哈游、HoYoverse 无隶属或背书关系。

## 提升指南识别

`guide-reader/`的导航、OCR解析与定位模板源自LeiShi1313对本项目的[贡献PR #1](https://github.com/yunxi001/GenshinCultivationPlanner/pull/1)，原工作来自[bettergi-growth-planner](https://github.com/LeiShi1313/bettergi-growth-planner)。来源注释予以保留；本版复用导航与角色定位能力读取圣遗物推荐，不开放批量培养目标入口。

## 本地依赖与修改说明
本社区增强版由 X.Y.H RockyTeL GCT 在原 GPL-3.0 角色一键养成基础上借助 AI 修改（2026-12-25）。原项目：https://github.com/yunxi001/GenshinCultivationPlanner 。背包材料统计作者吉吉喵，来源：https://github.com/babalae/bettergi-scripts-list/tree/main/repo/js/背包材料统计 。本发行包不包含其原扫描器源码、识别图片、CD数据或怪物材料家族数据；安装时由本地已获得的相应原始文件生成，仅限本机使用。生成产物不要未经授权再分发。

达妮卡首领备用依赖：DarkFlameMaster（https://github.com/1004452714/AutoBoss）的「批量讨伐角色养成材料BOSS」v0.8.5。安装器从 BGI 社区仓库或本机读取并逐文件校验，生成本地依赖目录，公开发行包不包含其 JS 源码、路线和识别素材；除本地资源路径改写以外复用原版逻辑。请勿未经授权重新分发生成产物。

官方 BGI 模型资源：BetterGI.Assets.Model 1.0.42（https://www.nuget.org/packages/BetterGI.Assets.Model/1.0.42），一键安装时按需从官方来源下载完整模型包，并校验官方整包 SHA512 及全部45项模型文件，备份既有模型目录后整体更新。发行压缩包不附带模型资源。

长期每日计划的可选委托依赖为 DarkFlameMaster 的 [AutoCommissionNova v1.0.5](https://github.com/babalae/bettergi-scripts-list/tree/main/repo/js/AutoCommissionNova)，由玩家在 BGI 单独订阅并运行。本包不含该脚本源码、配置、图片或路线。备用秘境名称及对应套装核对自 BGI 0.69.0 官方 GameTask/AutoTrackPath/Assets/tp.json，不附带原资源。

## 可选自动每日委托依赖
DarkFlameMaster 的 AutoCommissionNova 1.0.5：官方脚本仓库固定提交 1f86b63cb13ea9a08d7393d9fdda3c817130742c（https://github.com/babalae/bettergi-scripts-list ）。安装器仅在缺失时从官方仓库下载并核验，不再分发其原代码和识别素材；保留上游作者、文档与许可说明。
