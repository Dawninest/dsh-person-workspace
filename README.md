# 个人工作台

**`dsh-person-workspace`** 是一个 DeepSeek Harness 插件。你定里程碑、确认关键决策和验收成果，AI 在里程碑内拆分任务、推进开发，并把需要你处理的事项集中到「全部待办」。项目、需求和缺陷通过 GitHub 仓库、Issues 与 Milestones 管理。

当前版本面向个人 GitHub 项目，自动交付范围是可直接在浏览器运行的静态 Web 应用。下图使用演示项目。

![在项目会话里总结视觉方向，并在右侧预览 UI 方案](docs/screenshots/ui-design.png)

## 安装

使用 macOS 上的 **DeepSeek Harness 0.4.0-rc.1**。需要 Git、[GitHub CLI](https://cli.github.com/) 和 Node.js 22.19 或更新版本（推荐 Node.js 24）。运行开发和独立验收还需要 [OpenSpec CLI](https://github.com/Fission-AI/OpenSpec) 1.7 与 Google Chrome。使用 `ph` 执行需确认的操作时，还需要 Swift 命令行工具。

```sh
git clone https://github.com/Dawninest/dsh-person-workspace.git
cd dsh-person-workspace
npm ci
npm run install:desktop
```

重启 DeepSeek Harness，在左侧点击 **个人工作台**。安装脚本会构建插件并用 DSH 自带命令安装；更新时拉取代码后重复 `npm ci` 和 `npm run install:desktop`。通过旧版安装脚本安装的 `dsh-pro` 会迁移到新名称，仓库绑定、对话和历史工作树继续使用原有数据。插件也可在 DSH 的插件管理中卸载。

## 从需求聊到交付

### 1. 连接你的 GitHub 仓库

先运行 `gh auth login --hostname github.com`。首次连接必须提供启用了 Issues 的 GitHub 仓库，并通过读写权限检查。可以选择一个空目录让工作台直接克隆，也可以选择已有的同源 Git 仓库；目录路径可手动修改。

连接后，用左上角仓库名切项目或打开「全部待办」。右上角「当前项目」集中放置 GitHub 同步、工作看板、需求与缺陷、版本、独立验收、提交记录和项目知识。

![在顶部切换项目、查看全部待办和打开当前项目菜单](docs/screenshots/project-menus.png)

<details>
<summary>查看连接仓库页面</summary>

![连接 GitHub 仓库时填写地址并选择本地目录](docs/screenshots/connect.png)

</details>

### 2. 在项目会话里聊需求

需求讨论复用 DSH 的会话界面和流式输出。模型在输入框选定后，当前项目的对话、设计、开发和审查使用同一套选择。讨论需要查资料时自动搜索，可展开查看来源。每轮结束后，工作台会根据项目进度提示下一步。

- 说「总结前面讨论的需求」，从会话生成有标题、说明和验收条件的本地草稿。
- 说「修改需求草稿：金额固定显示两位小数」，可以继续在会话里调整，右侧同步展示草稿。
- 核对后说「确认并创建 GitHub Issue，排入 v1.0.0」，才登记 Issue 并设置目标版本。提交可用 GitHub 原生编号引用，例如 `feat: 实现账单金额计算 (#32)`。

![从需求对话整理草稿，并在右侧查看验收条件](docs/screenshots/requirements.png)

### 3. 先对齐原型，再决定视觉

把需求纳入里程碑后，AI 先产出一张低保真静态草图，用于确认排布和功能入口。点「查看原型」会在右侧打开预览，可以边看边讨论；说「按这版原型进入 UI 设计」才会推进。

![在会话旁并排查看低保真原型](docs/screenshots/prototype.png)

视觉方向聊定后，可以说「总结前面讨论的 UI 设计」生成配色、字体、组件状态和静态视觉样张。若已经明确选定方向，可说「总结前面讨论的 UI 设计，并推进下一步」。仍有关键决定时，工作台会在会话里指出需要你确认的内容。

可以对照上方的[会话与 UI 方案示例](docs/screenshots/ui-design.png)。

### 4. 看进度、查产物、局部纠错

工作看板按照 **需求 → 原型 → UI 设计 → 开发 → 独立测试 → 验收 → 定版** 展示进度。点任一阶段就能在右侧查看相应产物，也可以查看各开发任务的文件范围、依赖、会话和提交。

可并行的任务使用独立会话与 Git 工作树。某个决定需要改正时，针对任务重试或走局部纠错；工作台会说明会影响哪些后续任务。需求范围整体变化时，则创建里程碑新修订。

![在工作看板查看里程碑进度、任务状态与原型产物](docs/screenshots/board-artifacts.png)

### 5. 独立测试，再由你验收

开发和测试使用不同的上下文。测试设计依据需求、里程碑目标和验收条件，独立执行浏览器用例，并保留测试结果与截图。用例和代码审查通过后，你可以预览候选版本、验收并定版。定版会在本地合入默认分支和打标签，远端推送或部署由你执行。

![在工作看板查看独立测试用例、结果和证据截图](docs/screenshots/test-report.png)

## 在其他 Agent 平台接手

启动里程碑时可以选择 DSH、Codex CLI 或「外部 Skill 领取」。外部 Agent 可使用同一套 Git 工作树与任务记录，通过本机 `ph` 获取上下文、领取任务并回传。Skill 位于 [`skills/dsh-person-workspace`](skills/dsh-person-workspace/SKILL.md)。

```sh
ph list
ph status --project owner/repo --json
ph next --project owner/repo
```

领取、回传、手动接力、模型和本地数据说明见[工作流手册](docs/workflow.md)。

## 开发与验证

```sh
npm ci
npm run check
npm run test:desktop
```

`npm run check` 构建并运行流程测试，覆盖并行派工、OpenSpec、浏览器验收、版本定版和局部纠错。测试使用临时 Git 仓库及替身模型和 GitHub 响应，不访问真实业务仓库。`test:desktop` 使用本机 DSH 验证桌面宿主、接口加载和鉴权。

许可证：[Apache 2.0](LICENSE)。
