# Phase 1B 验收记录

> 记录人：C酱
> 第一版：2026-11-02，先填**自动测试**部分；同日 D-39 合并后更新第 2、3、5 节。真机那几项（第 4 节）等江浩在主控机上测完再补，补的人在表里写日期和结果。
> 验收依据：`docs/phase1B-任务.md` 的「1B 验收」一节，ADR-003（聊天空间）、ADR-004（多模态和插件）、ADR-005（项目笔记和换窗口）。
> 代码版本：`main` @ `d6c9fa5`（D-45 #173、X-35b #183、D-39 #184 都已合并）。

## 1. 1B 验收的四条

| 条件 | 现状 |
|---|---|
| 1B-1～1B-4 各自的验收都通过 | 自动测试能覆盖的都过了；还有几项要真机验收，见第 3、4 节 |
| 聊天里无法触发任何文件改动或命令（S-20） | 节点侧已过：三个聊天 profile 无工具，`apps/agent-server/scripts/verify-isolation.ps1` 在主控机 7420 / 7421 上完整版全过（#139、#140 评论）；Claude 的 `--tools=` 没有真机验证 |
| 全部单元测试、类型检查、e2e 通过，附实际命令和输出 | 见第 2 节 |
| 写 `docs/Phase1B-验收记录.md` | 就是本文 |

## 2. 自动测试（2026-11-02，云端 Linux，Node 22）

在 `main` @ `d6c9fa5` 上实跑：

```
$ pnpm typecheck
（退出码 0）

$ pnpm test
packages/schemas         # tests 173 · pass 173 · fail 0
packages/core            # tests 106 · pass 106 · fail 0
packages/reviewer-client # tests 15  · pass 15  · fail 0
apps/agent-server        # tests 177 · pass 177 · fail 0
packages/remote-client   # tests 15  · pass 15  · fail 0
packages/db              # tests 198 · pass 198 · fail 0
apps/desktop             # tests 260 · pass 260 · fail 0

$ pnpm -C apps/desktop exec tsx --test src/renderer/test/*.test.ts*
# tests 184 · pass 184 · fail 0

$ pnpm -C apps/desktop test:e2e
# tests 48 · pass 48 · fail 0

$ pnpm exec tsc -p apps/desktop/e2e/tsconfig.json
（退出码 0）
```

合计 1,176 条测试，0 条失败。

已知偶发：renderer 的 `discussion-mock.test.ts`「only supplement」偶尔因为异步残留失败，main 上也有，这次没出现。

e2e 覆盖（都是真的 dispatcher / DB / HTTP adapter，节点是本地假 AgentServer）：

| 文件 | 内容 |
|---|---|
| `zero-b.test.ts` | 讨论室 0-B 的 13 种情况（1A 起），#10 替补走真命令（X-32） |
| `model-selection.test.ts` | 1B-0 模型选择：老节点、场合强度、备选、指纹不匹配（X-33） |
| `chat.test.ts` | 1B-2 聊天：@ 规则、撤回、五分钟边界、迟到结果、重试、重新编辑、转议题跑一轮（X-31）；媒体意图、图片送到节点（X-34b） |
| `chat-summary.test.ts` | 历史摘要真流程：40 条写摘要、带进回答、撤回变 stale 后重写、失败不重试风暴（X-35b） |
| `notes-windows.test.ts` | 1B-5 项目笔记和换窗口（X-36） |

## 3. 各阶段验收

| 阶段 | 任务板上的验收 | 现状 |
|---|---|---|
| 1B-0 模型选择 | 模型和强度按场合选，确认页逐人显示，盖章后不自动换 | 已合；e2e `model-selection.test.ts` 全过 |
| 1B-1 外观 | 江浩看过说「不粗糙了」；按住一秒盖章的计时规则 | 按住盖章已合（C-33a #172，测试覆盖 999ms / 键盘 / 失焦）；按《1B 外观草案》重排三次都已合（#174 聊天、#175 讨论室和秘书资料页）。**等江浩在真机上看一遍定稿** |
| 1B-M 多模态 | 看图、画图（本机 ComfyUI）、语音合成、语音转文字、沉浸模式 | 看图链路 e2e 全过（X-34b）；语音合成已合（D-37b #152）；画图暂时只走本机（ADR-004 §3）；沉浸模式第一版已合（D-39 #184：设置和用量、退回原因、自动画图和语音、关掉时取消），收尾在 D-39b。**还没做**：语音转文字的 Python 和模型还没打进安装包（汐） |
| 1B-2 聊天空间 | 单聊、群聊、@、撤回、转议题跑一轮；历史摘要 | e2e 全过；历史摘要 D-45 #173 已合，X-35b #183 |
| 1B-3 参与者 | 额度用尽 → 自动缺席、替补；控制台 mock 下所有状态都能显示 | C-36 #153、S-21 #156、D-32 #158、X-32 #159、C-37 #157 / #160、D-44 #161 已合 |
| 1B-4 讨论室待办 | 只用讨论室标签完成一轮：发送 → 汇总 → 定稿 | C-38 #162 已合，**只在演示数据上验证过**，要真数据跑一轮 |
| 1B-5 笔记和换窗口 | 换窗口后旧消息不发、交接笔记在边界里、取消不留痕；笔记推 GitHub（公开仓库不推） | #176～#182 已合，e2e 全过。**GitHub 推送等江浩在设置里填自己的私有仓库真推一次** |

## 4. 要在真机上验收的（待补）

| # | 内容 | 谁 | 结果 |
|---|---|---|---|
| 1 | 讨论室标签用真数据完整跑一轮：发送 → 汇总 → 定稿（C-38 验收） | 江浩 + 一位秘书在场 | 待测 |
| 2 | 真 ComfyUI 画图；有显卡电脑上「生成语音后马上画图」的显存（#163 尾巴） | 江浩 | 待测 |
| 3 | 10 段真人录音的语音转文字（D-34b 验收） | 江浩 | 待测 |
| 4 | 设置页填私有仓库，笔记真推一次；填公开仓库应被拒 | 江浩 | 待测 |
| 5 | 历史摘要在真节点上写一次：聊到 40 条后看到摘要，4 万字 Prompt 不超时 | 江浩 | 待测 |
| 6 | 外观定稿：电脑和手机各看一遍聊天、讨论室、秘书资料页 | 江浩 | 待测 |
| 7 | 主控机一键导入本机 Token 点一次（结果补到 #140） | 汐 | 待测 |
| 8 | 重启后读回：聊天、摘要、笔记、窗口在重启前后一致 | 汐 | 待测 |
| 9 | 沉浸模式真机：开着时秘书自动画图（真 ComfyUI）和自动语音；关掉时排队的任务被取消 | 江浩 | 待测 |

## 5. 还没做的开发

- **D-39b 沉浸模式收尾**（汐）：入队原子占名额、崩溃窗口、Prompt 里的剩余次数、重试 / 重新编辑时取消任务等，见任务板
- 语音转文字：Python 和模型打进安装包（汐）
- D-38b 林离画图：暂缓，恢复前江浩先决定（ADR-004 §3）
- 1B 全部验收后：迁入主项目


## X-37 资料与维护（林离，2026-11-04，本机 Windows / Node v24.19.0）

基线 main ab586045cb5c84bd02053e591f9c296ab34d45cc；本次 X-37 功能分支，契约与实现分开提交。没有覆盖上面的历史验收记录。

实际命令：

~~~text
node scripts/verify.mjs
tests-packages/schemas  tests 176 / pass 176 / fail 0
tests-packages/core  tests 110 / pass 110 / fail 0
tests-packages/db  tests 200 / pass 200 / fail 0
tests-packages/reviewer-client  tests 15 / pass 15 / fail 0
tests-packages/remote-client  tests 15 / pass 15 / fail 0
tests-apps/agent-server  tests 179 / pass 179 / fail 0
tests-apps/desktop  tests 307 / pass 307 / fail 0
tests-renderer  tests 189 / pass 189 / fail 0
tests-e2e  tests 48 / pass 48 / fail 0
合计 1239 tests / 1239 pass / 0 fail / 0 skipped / 0 cancelled
9 组 tsc：全部 code 0
build-desktop / build-agent-server：全部 code 0
~~~

新增测试覆盖：万条消息查询、稳定游标、撤回过滤、决定 CAS 和同议题来源、备份附件 hash / 损坏与缺失拒绝 / 清单路径、恢复不改活动库、恢复副本修改后再次打开、分享预览变化拒绝、附件字节导出、诊断白名单、严格请求边界及前次回答来源比较。万条消息为合成测试数据，不代表所有真实大库性能。

桌面实测尝试：使用现有 Electron 44.9.0 的 dist/electron.exe 和隔离数据目录启动，窗口出现前退出，退出码 2147483651（0x80000003）。因此新增界面的点击流程、实际应用重启切换、NSIS 安装/升级、真实 ASR/TTS/GPU 出图仍未验证；不能用单测通过替代这些结果。未修改系统安全设置。

评审 #193 中本轮连带修复：GitHub 服务注入 dispatcher，ASR 脚本放入 extraResources 并按 resourcesPath 加载。其余原有评审缺陷继续按原评论追踪，不宣称全项目已无缺陷。

本体打包前置检查：本机复用的依赖未安装 electron-builder / app-builder-lib，入口解析报 MODULE_NOT_FOUND；遵循本机不自动安装软件的要求，没有补装。verify:artifact 未实际通过，真实安装包内容与 NSIS 验收均保留未验证。构建产物的 build-info.json 已加入版本、commit SHA 和工作区 dirty 标识；electron-vite 自身生成的临时配置不计为源码改动。

## 2026-11-12 C酱 整体测试（云端 Linux + 真 Electron/Xvfb + 真 Claude haiku）

范围：C酱 这条线（Claude 节点 `apps/agent-server`、桌面端 renderer），在 main（6282d18，不含 #218）上做。两位测试者先各测一轮，再由 C酱 逐条核实、修、补回归测试。环境是云端 Linux、Node 22、Electron 跑在 Xvfb 里用 Playwright 点界面；Claude 用真的命令行（2.1.322）、haiku、短提示，这一轮共 6 次真调用。任务号 C-49。

### 修了什么

节点（agent-server）：

- Claude 额度窗口过了重置时间还一直报「用完」，要重启节点才恢复 → 过期的窗口按「未知」处理
- 「Context limit reached」「Budget limit reached」被当成额度用尽；「You've hit your limit」不带 429 时漏判 → 两头都改
- 节点关闭时订阅方收不到最后那条 terminal → 先等 Run 收尾再断连接
- 命令行非零退出时的提示看不懂 → 带上退出码和 stderr 结尾
- 聊天 profile 挡不住 `.claude/settings.json` 里的 hooks（实测 SessionStart hook 照跑）→ 示例配置加 `--setting-sources=`，启动时缺这一项会打一行提醒（只提醒，不拦）。实测加上后 hook 不再跑
- 示例配置补 Haiku 5.5；README 三处和实际不一致的地方改掉（字节数不符是 400 `bad_request`；`--tools=` 空值已在 Linux 上验证）

桌面端（renderer）：

- 一键预设不填聊天 profile，三位在聊天里全是「未配置」，界面上也没地方填 → 预设带上，秘书表单加「讨论 profile」「聊天 profile」两栏
- 预设遇到第一位节点没保存的秘书就停，后面的也不配 → 能配的照配，配不了的说明原因
- 讨论页把发不出去的秘书（未配置 / 离线 / 已暂停）默认勾着 → 不勾、不可点，写明原因
- Token 填错时只说「节点连不上」，秘书页还显示「在线」 → 加「查原因」（跑一次和设置页一样的连接测试），打开秘书页时重新查状态
- 回答里的 `**粗体**`、行内代码、代码块原样显示符号 → 做了最小版（不解析 HTML、不加依赖）；完整 Markdown 没有 ADR，不做
- 其余：失败提示里的秘书 id 换成名字、@ 选人框支持键盘、键盘焦点环、次要文字对比度、设置页把节点和秘书放最前、额度写「已用」、已有单聊时的说明、GitHub 设置缺什么直接写出来

### 实际命令和结果

~~~text
pnpm typecheck                         7 个包全部 Done
pnpm test                              exit 0
  packages/schemas 181/181  packages/core 110/110  packages/db 200/200
  packages/reviewer-client 15/15  packages/remote-client 15/15
  apps/agent-server 191/191  apps/desktop 317/317
pnpm -C apps/desktop exec tsx --test src/renderer/test/*.test.ts*   226/226
pnpm -C apps/desktop test:e2e          48/48
pnpm exec tsc -p apps/desktop/e2e/tsconfig.json                     exit 0
~~~

真 Electron 走查（`pnpm -C apps/desktop build` 之后，隔离数据目录）：全新数据 → 一键预设 → 存节点 → 聊天问「1+1」→ haiku 1.9 秒答「**2**」，粗体正常显示；讨论页三位里只有 C酱 可勾；Token 改错后聊天和秘书页「查原因」都答「Token 不对」；节点关掉后答「节点没开，或者地址不对」。全程 renderer 没有报错。

hooks 实测（真 Claude，3 次）：不加参数时项目里的 SessionStart hook 运行并留下标记文件；加 `--setting-sources=` 或 `--safe-mode` 后不再运行。

### 没改的（和原因）

- 聊天回答整段包在 ```json 围栏里会被判 `parse_error`：契约要求整段输出是一个 JSON 对象，要改得走契约 PR，归汐的 main
- 孙进程自己另起会话后取消杀不到：命令行本身不这么做，先不动
- Claude 两个额度窗口都读不到、且上一次 Run 是额度用尽时，「缺席」会一直留到手动重试那一轮（C-36 的既定行为）；要改需要契约和 main 一起动。**后续：江浩 2026-12-27 决定改掉，读不到额度就恢复参加（C-69）**
- 示例配置没有给任何模型标「能看图」：README 规定要 `vision-test` 3/3 才标，这一轮只见过 Haiku 认对一次

### 没测到的

- Windows 专有行为（路径、进程树、安装包）；safeStorage 真加密（走查时用了替身）
- 语音（朗读、转写、语音包）：按要求不装不测
- 真的额度耗尽（只用假命令行模拟）
- 用户级（`~/.claude`）hooks：只实测了项目级；`--setting-sources=` 按文档两者都不读
- Codex / DeepSeek 真节点；多实例；长时间运行
- `packages/remote-client` 只读了一遍，没有新增测试
- #218（验收工具 / voice 迁移）不在这次修的范围，问题写成评审意见发到那个 PR
