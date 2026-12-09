[English](README.md) | [简体中文](README.zh-CN.md)

# PinBrief

**给任意测试站插上视觉批注工具，一键把整站反馈交给编码 Agent。**

把改版部署到测试站，在群里发一个链接。同事打开网页，第一次填个花名，就能在页面上选中文字、圈出区域或钉点留言。意见同步后，队友可以在原处看到并接着回复。准备改页面时，一键把**整个项目、所有页面的反馈**导出为 Agent 可读的 Markdown 或 JSON。把 Markdown 粘贴给 Codex、Claude Code 或 Cursor，Agent 可以直接定位路由、元素和视口，读懂讨论上下文，省下对照截图和翻聊天记录的时间。

## 运行本地示例

使用 Node.js 24 LTS 和 pnpm 11，在仓库根目录执行以下命令。

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm demo
```

打开[共享预览站](http://localhost:4318/)或[纯本地评审页](http://localhost:4318/local)。示例的 Hub 监听 4317 端口。用另一个浏览器配置文件打开共享预览站即可模拟同事参与评审。按 Ctrl+C 可停止两个服务。

运行 `pnpm e2e` 验收 Chromium 中的真实评审流程，运行 `pnpm release` 检查 Next.js 生产与预览构建。可用 `pnpm exec playwright install chromium` 安装浏览器，或用 `CHROMIUM_PATH` 指定已安装的浏览器。Next.js 示例使用 webpack。复用示例 Hub 时，先运行 `PINBRIEF_RELEASE_TARGET=preview pnpm --filter demo-next build`，再运行 `pnpm --filter demo-next exec next start -p 4319`。

## 整体架构

```text
任意测试或预览站点
        |
        v
PinBrief 批注工具（<script> 或 React / Vite / Next.js 接入）
        |
        +-- 共享模式 --> pinbrief-hub（单个 Docker 容器：Node.js + SQLite）
        |                         |
        |                         v
        |                   一键导出整站反馈（Markdown / JSON）
        |
        +-- 本地模式 --> localStorage --> 导出当前浏览器的反馈
```

一个 Hub 可以接入多个测试站。每个 `project` 有各自的来源白名单和评论空间。没有 Hub 时，同一浏览器也能在同一来源下跨页记录并导出反馈。

## 快速开始

### A. 加一行脚本

将下面这行放在**测试站** HTML 的 `</body>` 前。静态 HTML、Vue、React，以及能插入脚本标签的老项目都可以接入。

```html
<script defer src="https://review.example.com/widget.js" data-hub="https://review.example.com" data-project="storefront" data-allow-hosts="staging.example.com"></script>
```

使用纯本地模式时，把独立的 `widget.js` 随测试站一起部署，将 `src` 改为 `"/widget.js"`，并省略 `data-hub`。通过模板部署的站点只在预览构建中输出该标签。

### B. 接入 React、Vite 或 Next.js 工程

React 和 Next.js 使用工作区包 `@pinbrief/react`。非 React 的 Vite 应用使用 `pinbrief`，在预览入口调用 `mountPinBrief()`。完成构建后也可以从各包目录打包。

```sh
pnpm --filter @pinbrief/react pack
pnpm --filter pinbrief pack
```

```tsx
// review.preview.tsx（在 Next.js 中用作客户端组件）
'use client';

import { PinBrief } from '@pinbrief/react';

export function Review() {
  return (
    <PinBrief
      hubUrl="https://review.example.com"
      project="storefront"
      allowHosts={['staging.example.com']}
    />
  );
}
```

业务代码统一从 `@site/review` 别名导入 `Review`。Vite 或 Next.js 只有在明确指定预览构建时，才将别名指向 `review.preview.tsx`。生产构建和未指定目标的构建指向 `review.noop.tsx`，其中 `Review` 返回 `null`，且没有 PinBrief 导入。`allowHosts` 在初始化之前检查浏览器的主机名。编译期门禁让生产产物中的**批注工具 JS 和 CSS 占用 0 字节**，域名门禁则防止预览产物误部署到其他主机时启动批注。详见[编译期与域名门禁](docs/ARCHITECTURE.md#build-and-hostname-gates)。

### C. 整个团队共用一个 Hub

将下面的配置保存为 `projects.json`。每个需要独立反馈空间的测试站加一个配置项。

```json
{
  "projects": {
    "storefront": { "origins": ["https://staging.example.com"] },
    "help-center": { "origins": ["https://help-preview.example.com"] }
  }
}
```

```sh
docker build -f docker/Dockerfile -t pinbrief-hub:v1 .
docker run -d --name pinbrief-hub \
  -p 127.0.0.1:4317:4317 \
  -v pinbrief-data:/data \
  -v "$PWD/projects.json:/config/projects.json:ro" \
  pinbrief-hub:v1
```

在 `review.example.com` 通过 HTTPS 反向代理到 `4317` 端口，升级容器时继续使用同一个 SQLite 数据卷。所有测试站共用这个 Hub 地址，通过各自的 `project` 区分反馈空间。

SQLite 备份、恢复、撤销会话及删除项目的步骤见[运维说明](docs/OPERATIONS.md)。

## Agent 可读的导出

在评论面板选择**导出给 Agent**，即可**复制 Markdown**、**下载 Markdown**或**下载 JSON**。可以导出全部讨论，也可以只导出未解决项。共享模式从 Hub 读取整个项目内所有页面上已同步的反馈，包括这台设备从未打开过的路由。

```markdown
# PinBrief review — storefront

Scope: shared · Filter: open · 2026-12-01

## /checkout

### pb-014 · pin · open

- Author: Maya
- Viewport: 390 × 844 CSS px · DPR 3
- Selector: ` [data-testid="place-order"] `
- Geometry: ` {"kind":"pin","space":"anchor-box","x":0.92,"y":0.48} `
- Reproduce: <https://staging.example.com/checkout#an=pb-014>

> Maya: 请避免订单摘要遮挡下单按钮。

> Leo: 在 390 像素宽时复现。

## /pricing

### pb-021 · highlight · in_progress

- Author: Leo
- Viewport: 1440 × 900 CSS px · DPR 1
- Selector: ` #team-plan p.billing-note `
- exact: ` Billed monthly `
- prefix: ` Team plan.  `
- suffix: ` . Cancel anytime. `
- Reproduce: <https://staging.example.com/pricing#an=pb-021>

> Leo: 按年计费时应更新这段文字。
```

## 为什么用 PinBrief？

| 评审场景 | PinBrief 怎么做 |
| --- | --- |
| 单人使用浏览器本地批注 | 自己看稿可以用本地模式。需要团队一起评审时，接入 Hub 即可互看评论并集中导出。 |
| 云端评审套件需要开账号或用 Google 登录 | 同事填个花名就能在网页原处批注。自建 Hub 可部署在私有网络中，无需外部账号服务。 |
| 多框架并存，还有老项目 | 一行脚本跨框架接入。工程化项目还可以把它限制在预览构建里。 |
| 团队需要自主控制数据 | 反馈保存在团队自管的 SQLite 数据卷里，由团队决定导出和分享哪些内容。 |

## 路线图

- **V1** — 免登录多人批注和回复、共享 SQLite Hub、网页内一键导出整站 Markdown 和 JSON、编译期和域名双门禁，以及无 Hub 时的浏览器本地模式。
- **V2** — Webhook 和任务跟踪系统适配器、通过 MCP 和 CLI 直接拉取反馈，以及从 Agent 或任务系统自动回写已解决状态。

详见 [V1 架构与实施里程碑](docs/ARCHITECTURE.md)。

## 许可与致谢

PinBrief 使用 [MIT License](LICENSE)。采用同样以 MIT 许可发布的 [`@reviewjs/annotate`](https://github.com/reviewjs/annotate) 作为批注引擎。感谢 annotate.js 的贡献者。上游版权声明和许可证全文见[第三方声明](THIRD_PARTY_NOTICES.md)。
