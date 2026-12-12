# 依赖与调研来源

浏览器与 Bun 共用 TypeScript 战斗规则，浏览器负责画面、界面和音效。

| 技术 | 使用方式 | 一手资料 |
| --- | --- | --- |
| Bun 1.3.14 | bun install、bun test、bun run；已使用该运行时验证 | [官方发布说明](https://bun.sh/blog/bun-v1.3.14) |
| Vite | 本地服务、热更新、生产构建 | [官方指南](https://vite.dev/guide/) |
| Canvas 2D | 分层绘制场景、图集和预警，用当前变换的逆矩阵计算鼠标瞄准点 | [drawImage](https://developer.mozilla.org/docs/Web/API/CanvasRenderingContext2D/drawImage)、[getTransform](https://developer.mozilla.org/docs/Web/API/CanvasRenderingContext2D/getTransform) |
| React | 菜单、HUD、奖励卡片和结算 | [官方文档](https://react.dev/) |
| Tailwind CSS | Vite 插件与 CSS 工具类 | [Vite 集成](https://tailwindcss.com/docs/installation/using-vite) |
| Jotai | jotai/vanilla 的 createStore()，Provider 共用 store，派生 Atom | [Store API](https://jotai.org/docs/core/store) |
| ZzFX | 预生成音效采样，通过原生 AudioContext 缓存、播放与压缩 | [项目说明与源码](https://github.com/KilledByAPixel/ZzFX) |

## 美术素材

场景、骑士、守望者、三把兵器、龙首与祝福图标由 [GPT Image 2](https://developers.openai.com/api/docs/guides/image-generation) 生成原图。角色经过透明背景处理、分帧裁切和脚底位置校准，游戏使用 `src/art/` 中的 WebP。龙首图集包含三种张口姿势，`src/view/skills.ts` 按瞄准角度定位嘴部，用战技的生效帧、射程和墙体位置绘制火焰。冰脊、血印、刀光、翻滚与处决镜头同样由战斗状态驱动。

## 界面状态

Jotai 提供 React 树外的 get/set/sub。事件适配器推送 HUD 状态，组件订阅所需的 Atom。派生属性调用战斗核心的同一公式。

## 浏览器工具

[Tabbit](https://github.com/Tabbit-Browser/Tabbit-Devtools-Skill) 的安装版 CLI 已用于实际页面求值、键盘鼠标操作、截图和游戏步进。连续命令复用 `dungeon-weaver` task 和已获取页面；只在工作结束时 finish。安装版命令以本机 skill 为准，流程见[调试文档](debugging.md)。

[ego lite](https://github.com/citrolabs/ego-lite) 保留为需要人机接管试玩时的工具选择。当前仅核对官方说明，尚未验证本项目的接入。日常调试使用已经跑通的 Tabbit。

`scripts/tabbit-check.js` 也可在提供 Playwright `page` 和 `expect` 的 Chromium 会话中运行。测试场景和实机截图见[验证记录](verification.md)。
