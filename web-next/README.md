# 三句开店 · 前端重构版（web-next）

旧前端 `web/` 是零构建的 6 个页面、约 2300 行原生 JS/CSS/HTML；这里用 React 19 + TypeScript + Vite + Tailwind v4 重写，**接口、登录态、安全头全部复用 `server.py`，一行后端逻辑都没改**。

重构版和旧版可以同时开着：

| | 入口 | 前端 | 端口 |
|---|---|---|---|
| 旧版（已交付，冻结） | `启动三句开店.cmd` → `server.py` | `web/` | 8830 |
| 重构版 | `启动重构版.cmd` → `serve_next.py` | `web-next/dist/` | 8840 |

---

## 一、怎么跑

**直接双击**（不需要装 Node，`dist/` 已随工程提交）：

- `启动重构版.cmd` —— 本机访问 `http://127.0.0.1:8840/`
- `启动重构版（手机可访问）.cmd` —— 同一 Wi-Fi 的手机也能扫码访问

命令行等价写法（在项目根目录）：

```powershell
python -B -X utf8 serve_next.py            # 端口 8840
python -B -X utf8 serve_next.py --lan      # 手机可访问
python -B -X utf8 serve_next.py --open     # 启动后打开浏览器
python -B -X utf8 serve_next.py --no-ai    # 不调云端模型，只用规则
```

`serve_next.py` 的做法：`import server` 后继承 `server.Handler`，只把「页面」和「静态资源」换成 `web-next/dist`，其余（接口、Cookie 登录态、CSP 等安全头、限流）原样继承。

## 二、改了代码怎么重新构建

需要 Node 20.19+ 或 22.12+（开发时用的是 22.23）。

```powershell
cd web-next
npm install          # 首次
npm run build        # tsc --noEmit 类型检查 + vite build，产物在 dist/
npm run typecheck    # 只做类型检查
```

改完记得把 `dist/` 一起提交（启动器直接用它）；`node_modules/` 已被 `web-next/.gitignore` 排除。

本地开发时可以用 `npm run dev`（Vite 在 8841），`/api` 和 `/img` 会代理到旧版服务 8830；此时店铺页没有服务端注入的数据，React 会自动回退到接口取数。

## 三、测试

```powershell
cd web-next
node tests/smoke.mjs      # 或 npm run smoke
```

脚本自己用 `tests/serve_isolated.py` 起一个**临时数据目录**的服务（不碰真实 `data/`），用本机 Chrome 走完整流程：说三句话 → 核对 → 红线拦截与一键删除 → 上线 → 我的小店 → 装修（含深色）→ 顾客店铺页（提问、留货、集章、订阅）→ 溯源 → 草稿预览 → 市集 → 管理台 → 404，共 **46 项断言**，同时检查控制台零错误、页面无横向溢出、二维码尺寸、店招不换行。

- 需要本机装有 Chrome（脚本用 `channel: 'chrome'`）。
- 截图默认存到 `%TEMP%\santou-next-shots`，可用 `SHOTS=目录` 改。
- 联调全部在临时数据目录 + `--no-ai` 下完成。

### 介绍视频

```powershell
npm run demo      # 真实 Chrome 走一遍全流程并录屏，输出 docs/demo-next.mp4
```

1920×1080、带光标和字幕、无声，约 110 秒；需要本机装有 Chrome 和 ffmpeg。脚本同样用临时数据目录，不碰真实数据。改流程后重录一遍即可。

## 四、架构：五个关键动作

### 1. 一份 schema，三处渲染

`src/lib/schemas.ts` 用 Zod 定义店铺、商品、营业时间、版面、溯源等全部结构，类型由 schema 推出来。同一份数据在三个地方渲染：

- 开店台的**表单编辑器**（`src/studio/editors.tsx`）
- 开店台右侧的**手机预览**（`src/shop/PhonePreview.tsx` → `ShopRenderer`）
- 顾客看到的**店铺页**（`src/shop/ShopApp.tsx` → `ShopRenderer` → `src/shop/blocks/*`）

旧版这三处是三套字符串拼接，改一处字段要改三遍。接口返回先过 schema 校验，字段缺失或类型不对会在开发时就暴露，而不是渲染出一半页面。

### 2. 开店流程状态机

`src/studio/state.tsx` 用 `useReducer` 把「步骤（说三句话 / 核对 / 上线）、视图（开店 / 我的小店 / 装修）、草稿、脏标记、保存状态」收进一份状态，按钮能不能点、计时走不走、保存提示显示什么，都从这份状态推出来。

旧版靠零散的 `hidden` 类切换和 700ms 防抖后的 `postMessage('reload')` 让预览 iframe 整页重载；现在预览是同一棵 React 树里的一个组件，草稿一改立刻重渲染。

### 3. 原话核对 + 实时红线，是核心交互而不是校验提示

- `src/lib/redline.ts`：把后端 `redline.py` 的绝对化用语规则逐字移植到前端（口径与 `extract.review()` 一致：店名、介绍、商品名/描述/优惠、须知、问答答案）。打字时即时标红，「删掉这处」只删命中词所在的分句。
- `src/studio/EvidencePanel.tsx` + `src/studio/RedlinePanel.tsx`：三句原话常驻，商品行下面显示它对应的那一句；点商品行里的「原话」，对应的那一句会亮起来。
- 有红线时「确认上线」不可用；没勾「内容都是我说的」也不可用。

### 4. 设计系统语义化

`src/styles/app.css` 用 Tailwind v4 的 `@theme inline` 把语义 token（`surface` / `card` / `ink` / `line` / `t` / `t-btn` / `radius` 等）接到工具类上：

- 深浅色只切 `<html data-theme>`，组件里不写任何 `dark:` 颜色补丁。
- 六套店铺色板靠 `[data-palette]` 属性覆盖同一组 token，装修页换一个颜色，整棵树跟着变。
- 字体、圆角也走 token，装修页切「手写 / 村线 / 圆角 / 方正」时同样只换变量。

### 5. 店铺页：服务端补标题 / OG / JSON-LD / 数据注入

`serve_next.py` 在返回店铺页 HTML 时做四件事，React 不需要等接口：

- `<title>`、description、Open Graph、Twitter Card（微信转发有卡片）。
- `application/ld+json`：`Store` + `makesOffer`，搜索引擎能读。
- `<script type="application/json" id="santou-shop">`：把 `public_view(shop)` 注入页面，React 直接读，省一次请求。
- `<noscript>`：纯文字兜底（店名、介绍、出摊时间、商品与价格、问答）。

`?preview=1` 的草稿预览没有注入数据，React 回退到 `/api/shop/{id}`。

CSP 仍是 `script-src 'self'`：构建产物没有内联脚本；`application/json` 和 `application/ld+json` 数据块不算可执行脚本，Chrome 实测不拦。

## 五、目录导览

```
web-next/
├─ index.html / shop.html / market.html / admin.html / trace.html / 404.html   六个入口
├─ public/        theme-init.js（首屏前定深浅色，避免闪白）、favicon.svg
├─ src/
│  ├─ main-*.tsx  各入口
│  ├─ lib/        api.ts（带 schema 校验的请求层）、schemas.ts、redline.ts、
│  │              theme.tsx、toast.tsx、providers.tsx（React Query + 错误边界）、
│  │              qr.ts、poster.ts（摊主码海报）、speech.ts（语音输入）、format.ts
│  ├─ components/ ui/（button、input、misc）、LoginBox.tsx
│  ├─ studio/     state.tsx（状态机）、SayStep / CheckStep / DoneStep、editors.tsx、
│  │              RedlinePanel、EvidencePanel、MineView、DecorView、TopBar、Steps
│  ├─ shop/       ShopRenderer + blocks/（hero facts products ask share said text booking stamp）
│  ├─ market/ admin/ trace/ notfound/
│  └─ styles/app.css
├─ tests/         smoke.mjs（46 项端到端）、record_demo.mjs（录介绍视频）、serve_isolated.py（临时数据目录启动器）
└─ dist/          构建产物（提交进仓库，启动器直接用）
```

源码约 5300 行（TS/TSX/CSS，50 个文件）。主 chunk 约 277 KB（React + React Query 等公共部分），其余按页面拆开。

## 六、与旧版的关系

- `server.py`、`web/`、已交付的源码包**一个字都没动**。
- 重构版默认 8840，旧版仍是 8830；两个服务读同一份 `data/`，可以并存对照。
- 是否让重构版顶替旧版当默认入口，由你决定：改端口或把 `server.py` 的页面指向 `dist/` 都可以，但建议在评审结束后再动，交付物保持冻结。

## 七、已知取舍与未验证项

**取舍**

- 没有做店铺页正文的 React SSR：改为服务端注入 OG / JSON-LD / 数据 + `noscript` 兜底。理由是避免 Python 和 TSX 各写一套渲染器后慢慢漂移（这正是旧版三处渲染不一致的根源）。代价是不执行 JS 的爬虫只能读到兜底文字。
- 主 chunk 没有再拆；店铺页和市集页共享的区块渲染器已经单独成块。

**还没在浏览器里走过的路径**（代码写了、类型和构建都过，但没有端到端验证）

- AI 配图 `/api/shop/{id}/art`、实拍上传 `/photo`
- 语音输入（`speech.ts`）
- 资料导入 `/api/import`（Word / Excel / PPT / PDF / 图片 / zip）

**验证范围**：冒烟测试在临时数据目录 + `--no-ai` 下完成；另用真实数据目录做过只读检查（各页面 200、店铺页 OG / JSON-LD / 注入数据 / noscript 齐全、静态资源正常），没有在真实数据上做过写操作。

## 八、参考过的开源项目

- [vercel-labs/json-render](https://github.com/vercel-labs/json-render) —— 用一份 JSON 描述渲染界面，「一份 schema 多处渲染」的思路来源。
- [Cartwright](https://cartwright.app/) —— 面向 AI 的店铺框架，商品卡片与店铺页的结构可参考。
- [yournextstore](https://github.com/yournextstore/yournextstore)、[vercel/commerce](https://github.com/vercel/commerce)、[vercel/shop](https://github.com/vercel/shop) —— 店铺前台的信息层级与商品卡片写法。
- [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui) —— 对话式界面的消息流组织，店铺智能体问答参考了它。
- [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) —— shadcn 风格管理台的表格、统计卡片布局。
- [onlook-dev/onlook](https://github.com/onlook-dev/onlook) —— 可视化编辑 React 页面，装修页「点一下就改」的交互参考。
