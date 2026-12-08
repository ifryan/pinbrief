[English](README.md) | [简体中文](README.zh-CN.md)

# PinBrief

**给任意测试站插上视觉批注工具，一键把整站反馈交给编码 Agent。**

把改版部署到测试站，在群里发一个链接。同事打开网页，第一次填个花名，就能在页面上选中文字、圈出区域或钉点留言。意见同步后，队友可以在原处看到并接着回复。准备改页面时，一键把**整个项目、所有页面的反馈**导出为 Agent 可读的 Markdown 或 JSON。把 Markdown 粘贴给 Codex、Claude Code 或 Cursor，Agent 可以直接定位路由、元素和视口，读懂讨论上下文，省下对照截图和翻聊天记录的时间。

PinBrief 目前处于规划阶段。下文的 npm 包、Docker 镜像和使用接口均为 V1 的计划交付内容。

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

React 和 Next.js 安装 `@pinbrief/react`。非 React 的 Vite 应用可以安装 `pinbrief`，在预览入口调用 `mountPinBrief()`。

```sh
pnpm add @pinbrief/react
# 非 React 应用：pnpm add pinbrief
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
docker run -d --name pinbrief-hub \
  -p 127.0.0.1:4317:4317 \
  -v pinbrief-data:/data \
  -v "$PWD/projects.json:/config/projects.json:ro" \
  ghcr.io/ifryan/pinbrief-hub:1.0.0
```

在 `review.example.com` 通过 HTTPS 反向代理到 `4317` 端口，升级容器时继续使用同一个 SQLite 数据卷。所有测试站共用这个 Hub 地址，通过各自的 `project` 区分反馈空间。

## Agent 可读的导出

在评论面板选择**导出给 Agent**，即可**复制 Markdown**、**下载 Markdown**或**下载 JSON**。可以导出全部讨论，也可以只导出未解决项。共享模式从 Hub 读取整个项目内所有页面上已同步的反馈，包括这台设备从未打开过的路由。

```markdown
# PinBrief 反馈 — storefront
- 范围：共享 · 全部路由 · 仅未解决 · 2026-12-01

## /checkout
### pb-014 · 钉点 · 待处理
- 反馈人：Maya · 视口：390 × 844 CSS px · DPR 3
- CSS 选择器：`[data-testid="place-order"]`
- 位置：相对于选中元素 x=0.92、y=0.48（0–1）
- 复现链接：<https://staging.example.com/checkout#an=pb-014>

> Maya：移动端展开订单摘要后，固定在底部的摘要遮住了「提交订单」按钮的右侧。展开时也要让按钮完整可见。
>
> Leo：购物车有两件商品时，宽 390 px 可以复现。宽 430 px 时按钮完整可见。

## /pricing
### pb-021 · 文字高亮 · 处理中
- 反馈人：Leo · 视口：1440 × 900 CSS px · DPR 1
- CSS 选择器：`#team-plan p.billing-note`
- 原文锚点：选中 `按月计费` · 前文 `团队方案。` · 后文 `，可随时取消。`
- 复现链接：<https://staging.example.com/pricing#an=pb-021>

> Leo：切换到按年付费后，套餐说明还写着「按月计费」。请随计费周期更新这行文字。
>
> Maya：确认。价格已正确切换为年付金额。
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

PinBrief 使用 [MIT License](LICENSE)。计划采用同样以 MIT 许可发布的 [`@reviewjs/annotate`](https://github.com/reviewjs/annotate) 作为批注引擎。感谢 annotate.js 的贡献者。上游版权声明和许可证全文见[第三方声明](THIRD_PARTY_NOTICES.md)。
