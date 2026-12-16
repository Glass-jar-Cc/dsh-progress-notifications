# 进度通知 / Progress notifications

Windows-only progress sounds for DeepSeek Harness (DSH). It plays a Windows built-in sound only when something actually needs you — a pending approval, a pending question or plan review, or a main-conversation turn that completed — and keeps a notification center of what happened.

Windows 专用进度提示音：只在真正需要你处理或主对话完成时响起（待审批、待回答/待计划评审、主对话完成），并把通知汇总在侧边栏的「通知」页。

## 安装 / Install

- **插件市场**：插件 → 插件市场 → 搜索「进度通知」或 `dsh-progress-notifications` → 安装。
- **GitHub / 手动**：插件 → 添加插件，粘贴 `https://github.com/Glass-jar-Cc/dsh-progress-notifications`；或下载 Releases 里的 `dsh-progress-notifications-2.0.0.tgz` 作为本地包添加。
- **命令行**：`dsh plugin add https://github.com/Glass-jar-Cc/dsh-progress-notifications`（或 Release 的 `.tgz` 地址）。

要求：Windows 10/11（使用系统 `C:\Windows\Media` 的 WAV 与 PowerShell 的 `PlaySound`）、DSH `^0.3.0-rc.2`。无需 API Key，不联网，不收集遥测。

## 什么时候响 / When it rings

| 事件 | 判定 |
|---|---|
| 待审批 | 客户端 `pendingInteractions` 里实际出现 `approval` |
| 待回答 / 计划评审 | 客户端 `pendingInteractions` 里实际出现 `question` 或 `plan-review`（都归入提问提示音） |
| 主对话完成 | `session/event` 的 `turn/end`，`reason.kind === 'completed'`，非子代理，且没有排队消息或仍在自动续跑的 armed goal |

不响：子代理/团队/workflow 子任务完成、后台命令或终端任务完成、定时任务投递本身、自动续跑中间轮、中止/出错、工具或模型步骤完成、启动/登录/保存设置/安装插件/连接恢复等。

- **跨窗口去重**：客户端首次连上时也会上报当前存在的待处理项（刷新或重连后可补响）；Host 以 `sessionId + kind + key` 做 30 分钟内存去重，第二个页面或 F5 不会重复响。Host 重启后去重表清空。因开关、安静时段或仅后台跳过而未起播的提示会释放去重键，后续重连仍可补响。
- **聚合并发**：事件按 350 毫秒窗口聚合；同类每组最多响一声；审批/提问优先，同一窗口内还有审批/提问时完成音不响。每个实际播放的聚合组都会完整播放。
- **总开关与分类开关**：`enabled` 关闭时自动提示全部静音，试听仍可用；每类声音可分别关闭。被静音的事件仍进入通知页。
- **安静时段**：按 Host 本地时间判断，支持跨午夜（如 22:00–08:00）；只抑制自动提示音，不影响试听。开始与结束相同视为关闭。
- **仅后台响铃**：开启后，DSH 窗口位于前台时跳过自动提示音；试听不受影响。前台判定使用前台进程路径或窗口标题中的 DeepSeek Harness。
- **强提醒**：每类声音可单独开启并有 10–600 秒时长。第一次一定完整播放；之后每次完整播放后间隔 1 秒重复，直到时长用完。只有 DSH 在前台、当前显示会话工作页（不是插件/插件市场/通知等全局面板，也不是设置等模态对话框）并检测到新的键盘/鼠标活动时，才永久停止后续重复。新的触发或试听会等首声完整后接管队列。没有手动“停止当前提醒”按钮。

## 设置页 / Settings

**设置 → 进度通知设置**（插件页里也有同一份配置）：

- **通用**：自动提示总开关、仅后台响铃、安静时段开关与起止时间。
- **三张声音卡片**：启用开关、音效下拉与搜索框、试听、强提醒开关、强提醒时长。
- 搜索同时匹配文件名与中英文标签；已保存但本机不存在的声音会标「此电脑上不可用」，试听会明确报错。自动播放遇到缺失音效仍回退到 `Windows Notify System Generic.wav`。
- 只读配置下仍可试听，只有修改控件被禁用。
- 自动保存只提交发生变化的字段；时长输入有 400 毫秒防抖与 10–600 整数校验；保存失败会回滚。
- 「恢复默认」写回全部字段。

### 配置字段 / Config fields

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 自动提示总开关；试听不受影响 |
| `onlyWhenUnfocused` | `false` | 仅当 DSH 不在前台时自动响铃 |
| `quietHoursEnabled` / `quietHoursStart` / `quietHoursEnd` | `false` / `22:00` / `08:00` | Host 本地时间安静时段 |
| `approvalSoundEnabled` / `questionSoundEnabled` / `doneSoundEnabled` | `true` | 各分类自动提示开关 |
| `approvalWindowsSound` / `questionWindowsSound` / `doneWindowsSound` | `Windows Unlock.wav` / `Windows Ringout.wav` / `tada.wav` | Windows Media 文件名 |
| `approvalStrongReminder` / `questionStrongReminder` / `doneStrongReminder` | `true` / `true` / `false` | 各分类强提醒 |
| `approvalReminderDurationSeconds` / `questionReminderDurationSeconds` / `doneReminderDurationSeconds` | `60` | 每类强提醒时长，10–600 秒 |
| `workerIdleSeconds` | `180` | 无任务后音频 worker 的空闲回收秒数（仅配置，无 UI） |

## 通知页与角标 / Notification center

- **工作区筛选**：全部工作区、各工作区、未分组。
- 每组按会话 `updatedAt` 倒序，并显示最近活动（刚刚 / N 分钟前 / N 小时前 / N 天前）。
- 待审批、待回答、待计划评审、已完成未读分组展示；点击项打开对应会话。
- **全部标为已读**：全部工作区时按钮为「全部标为已读」，选定工作区时显示「将当前 N 项未读完成标为已读」；调用内置 `uiSession.sessionStatus.mark(id, false)`，只处理当前视图的未读完成项，待处理项不能标为已读。
- 侧栏通知行显示待处理 + 已完成未读总数角标，为 0 时隐藏，超过 99 显示 `99+`；折叠栏显示 8px 圆点。
- 角标数量只统计当前连接的客户端可见的待处理项与已完成未读项。

## 数据与权限 / Data and access

- 只播放本机 `C:\Windows\Media` 里已有的 WAV，不下载或附带音频文件。
- 不在本机之外发起网络请求；没有账号、API Key、遥测或外部服务器。
- Host 会在系统临时目录写一个小的 `dsh-approval-sound-*.state.json` 状态文件，供音频 worker 判断是否当前位于会话工作页；插件卸载/停止时删除。
- 通过 DSH 同源认证注册 `/api/approval-sound.*` 路由，路径与实现见下面的「HTTP 路由」。
- 配置保存在 DSH profile 中，由 DSH 的配置表单管理。

## 已知限制 / Known limitations

- 仅 Windows：其它平台不播放声音，但设置与通知页仍可打开。
- 强提醒只按上述规则自动停止，没有手动停止按钮。
- 待处理项以客户端当前可见的最高优先级一条为准（DSH 的 `pendingInteractions` 每会话只暴露一条）；同一会话同时排队多个审批/提问时，声音与通知页只针对当前可见项。
- 去重键优先使用 `callId`；没有 `callId` 时退回页面本地的 `approval:N` / `question:...`，刷新后无法保证跨窗口去重。

## 开发与测试 / Development

```powershell
node --test --test-isolation=none test/client.test.mjs
node --test --test-isolation=none test/host.test.mjs
node --test --test-isolation=none test/worker-smoke.test.mjs
```

请分别启动三个测试进程（`npm test` 也按顺序执行）：`test/host.test.mjs` 会在本进程内替换 `child_process.spawn` 做静音模拟；若多个文件共用同一个 `--test-isolation=none` 进程，真实 worker 测试会误用 mock。`test/worker-smoke.test.mjs` 用临时目录里的静音 WAV 启动真实 PowerShell worker；非 Windows 或缺少 PowerShell 时跳过。

### HTTP 路由

插件使用 `connection.fetch.register()` 在 `/api` 下注册精确路由：

- `GET /api/approval-sound.sounds` → `{ sounds, defaults }`
- `POST /api/approval-sound.command`
  - `{ type: 'preview', kind, windowsSound }` → 200 `{ ok: true }`；缺文件 → 400 `{ ok: false, error: 'sound-unavailable' }`
  - `{ type: 'prompt', kind, sessionId?, key? }` → `{ ok: true, accepted, duplicate, ... }`；相同 `sessionId+kind+key` 30 分钟内重复上报返回 `duplicate: true`
- `POST /api/approval-sound.page` → `{ workPage: boolean }`；客户端报告当前主视图是否为工作页，Host 写入 worker 读取的状态文件。

### 音频 worker

按需启动、保持就绪的 PowerShell worker，通过 `PlaySound` 顺序播放。Host 负责事件、聚合、策略和队列，worker 只执行一条任务。stdout 是 JSON 行事件：`ready` / `first` / `done` / `skipped` / `error`。

- 任务为制表符分隔；`skipWhenFocused` 供「仅后台响铃」的自动任务使用。worker 发现 DSH 在前台且该位为 1 时返回 `skipped`，Host 将其视作该任务完成。
- 任务行末携带 `stateFile`（base64 的临时状态文件路径）；强提醒在检测到键鼠活动且 DSH 在前台时读取其中的 `workPageActive`，只有为 `true` 才停止后续重复。
- 空闲超过 `workerIdleSeconds` 后 Host 结束 worker；下一次声音再按需启动，连续任务复用热 worker。
- 抢占、强提醒终止或异常退出都有有界超时；worker 未退出不会永久卡住队列。

## 兼容性 / Compatibility

- 开发的运行环境：DeepSeek Harness 0.3.0-rc.3，Windows。
- `package.json` 声明 `engines.dsh: ^0.3.0-rc.2`，并通过 `dsh.bundle` 与 `cordis.patch.yml` 安装；浏览器半边通过 `dsh.client` 注入。
- 依赖 `@deepseek-ai/schemastery` 做配置 schema。

## 许可证 / License

[MIT](LICENSE)
