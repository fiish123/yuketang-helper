# 长江雨课堂 · 课堂助手

监听课堂 WebSocket，自动抓取题面图、调用视觉模型解题并延迟提交；同时提供弹幕高峰跟发、随机点名提醒和本地 WebUI。

## 功能

- 自动取题 → 视觉模型解题 → 延迟提交（可关闭自动提交），单题含重试总时长上限 120 秒
- 本地 WebUI：题卡、题面图、手动提交、AI 解题/强制重试，以及事件、提交、解题、弹幕、点名记录
- 弹幕高峰跟发：窗口内弹幕暴增时跟发重复最多的一条，每个高峰只发一次
- 点名监控：识别教师端随机点名（WS `callpaused` + `RANDOM_PICK`），点中自己时红色横幅 + 双音 + 桌面通知；只提醒，不自动应答、不签到
- 课堂结束自动停机（`LESSON_END`，含 60 秒兜底 checkin）；切换课堂可选清空当前课堂历史
- 设置：API Key、自定义 OpenAI 兼容端点/模型名、推理强度、测试 API

## 快速安装

要求 **Node.js >= 24**、**pnpm 12**。支持 Windows 10/11、Linux、macOS。

### Windows（PowerShell，使用 winget）

```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id pnpm.pnpm
```

重开终端后确认版本并安装、启动：

```powershell
node -v      # 需 >= 24
pnpm -v      # 需 12.x
pnpm install
pnpm start   # 或双击 start.bat
```

### Linux / macOS

```bash
node -v      # 需 >= 24
# 未安装 pnpm 时：corepack enable && corepack prepare pnpm@12.14.0 --activate
pnpm install
pnpm start
```

不需要自动打开浏览器：Linux/macOS 用 `OPEN=0 pnpm start`，PowerShell 用 `$env:OPEN=0; pnpm start`。按 `Ctrl+C` 停止。可选把 `.env.example` 复制为 `.env`，也可以不建，启动后在 WebUI 里配置。

## 首次使用

1. 打开 <http://127.0.0.1:8799/>，未登录时弹出二维码，用微信或雨课堂 APP 扫码。
2. 点右上角「设置」：
   - 填 AI API Key（也可用环境变量 `DEEPSEEK_API_KEY`）。
   - 接入其他服务时展开「高级设置」：填 API 端点（服务根地址，自动补 `/chat/completions`）、模型名、推理强度 `low/medium/high`（留空默认：DeepSeek 官方 `high`，其他端点由服务商决定）。点「测试 API」验证。
   - 点「刷新列表」选择正在上课的课堂，再点「切换到该课堂」。
   - 桌面通知：首次点击页面会自动请求浏览器通知权限；被拒绝后需在地址栏站点设置里重新允许并刷新。
3. watcher 每 3 秒检查所选课堂，选中后自动连接；新题出现后自动解题并提交。失败可手动「AI 解题」或勾选后提交。
4. 切换课堂时若已有历史，会弹窗选择清空/保留/取消；设置里也可手动清空。
5. 课堂结束后停止轮询与重连，WebUI 显示「课堂已结束」；选择新课堂后恢复。

### 重置 / 清空

- 清空当前课堂历史：设置 → 历史数据 → 清空本课堂历史（保留登录、API Key、课堂选择）。
- 完全重置：删除 `state/`（登录 cookie、设置、记录、日志）；再删 `.env` 可连环境变量一起清掉。
  - Windows：`Remove-Item -Recurse -Force state`
  - Linux/macOS：`rm -rf state`

## 常用命令

```bash
pnpm start     # 一键启动 WebUI + watcher
pnpm server    # 只启动 WebUI/API
pnpm watcher   # 只启动课堂监听
pnpm login     # 命令行扫码登录，二维码写到 state/login_qr.png
pnpm typecheck
pnpm test
```

WebUI 只监听 `127.0.0.1`，默认端口 `8799`。

## 环境变量

常用项（其余见 `.env.example`）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8799` | 本地端口 |
| `OPEN` | `1` | 启动是否自动开浏览器，`0` 关闭 |
| `LESSON_ID` | 空 | 课堂 id；空则在 WebUI 选择 |
| `DEEPSEEK_API_KEY` | 空 | 解题 Key（WebUI 设置优先） |
| `DS_API_BASE` | `https://api.deepseek.com` | OpenAI 兼容端点，自动补 `/chat/completions` |
| `DS_MODEL` | `deepseek-flash` | 模型名 |
| `DS_EFFORT` | 空 | `low/medium/high`；空=DeepSeek 官方 `high`，其他端点不发送 |
| `AUTO` / `AUTO_SOLVE` | `1` | `0` 分别=不自动提交 / 不自动解题 |
| `MIN_DELAY_MS` | `40000` | 推送后最小提交间隔 |
| `SOLVE_DEADLINE_MS` | `120000` | 单题含重试总时长上限 |
| `DANMU` / `DANMU_SEND` | `1` | 弹幕监控 / 是否自动跟发 |
| `ROLLCALL` | `1` | 点名监控开关 |
| `END_CHECK_MS` | `60000` | 定时 checkin 探测下课间隔 |

## 说明

- 题面只在 slide 图片里（presentation 接口的 `problem.body` 为空），因此解题用视觉模型；填空/主观题目前停在待处理。
- 提交前会重新 checkin 换取 30 秒 Bearer；答题结束后提交接口返回 403，已有逻辑会停止重试。
- `state/` 保存 cookie、设置、题图、记录和日志，首次启动自动创建。
- 本项目仅用于个人学习辅助，请遵守课堂与学校规定。
