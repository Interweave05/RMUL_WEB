# 第三方内容

下表内容不在本项目的 AGPL-3.0 许可证范围内，按各自的许可证使用。本项目自己的部分见 [LICENSE](LICENSE)。

| 内容 | 用在哪里 | 许可证 |
| --- | --- | --- |
| [rm_description](https://github.com/rm-controls/rm_description)，提交 `a4b31828`，Copyright (c) 2021 Qiayuan Liao | 机器人外形网格。经本地仿真项目导出到 `tools/source/meshes.npz`，再由 `tools/blender/` 重建材质和细节，输出 `public/assets/robot*.glb` | BSD 3-Clause，全文见 `tools/source/LICENSE-rm_description` |
| three.js | 渲染 | MIT |
| postprocessing | 泛光、抗锯齿、色调映射 | Zlib |
| n8ao | 环境光遮蔽 | CC0 1.0 |
| ws | WebSocket 服务 | MIT |
| ZCOOL QingKe HuangYou、League Gothic、Barlow Semi Condensed（经 Fontsource） | 界面和大屏字体 | SIL OFL 1.1 |

网页菜单的“致谢”里列出了来源，许可证全文随网页分发，地址是 `/licenses.txt`，由 `npm run licenses` 从各依赖的原文生成。

赛场模型、贴图、灯光烘焙和全部音效由本项目的脚本生成。

规则数值来自《RoboMaster 机甲大师高校联盟赛比赛规则手册》。本项目与大疆创新、RoboMaster 组委会无关，仓库里不含手册原文、插图或标志。
