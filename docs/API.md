# 三句开店 · 接口契约（前后端分离）

前端是纯静态页面（`web/`，无框架、无构建），后端只提供 JSON 接口与图片。
默认同源部署（`python server.py` 同时托管页面和接口）；前端也可以单独部署到任意静态服务器。

## 1. 前后端分离怎么跑

```bash
# 后端（只提供 /api/* 与 /img/*，页面也照常托管，方便本机演示）
python -B -X utf8 server.py --port 8830

# 前端单独部署：把 web/ 整个目录丢到任意静态服务器，然后指定后端地址
# 在页面里加一行（推荐放在 <head> 里，早于 common.js）：
<script>window.SANTOU_API_BASE = 'https://你的后端地址'</script>
```

- `window.SANTOU_API_BASE` 留空 = 同源；填了地址就跨源调接口，图片也走这个地址。
- 跨源必须在后端 `.env` 里配 `SANTOU_ALLOW_ORIGIN=前端地址`（可填 `*`，但带会话时不要用 `*`）。
- 跨源带登录会话需要 HTTPS（后端会发 `SameSite=None; Secure`）；本机 http 演示建议同源或 Nginx 同源反代。

## 2. 通用约定

| 项 | 约定 |
|---|---|
| 编码 | 请求与响应都是 UTF-8 JSON |
| 写操作 | 必须带请求头 `X-Santou: 1`，否则 403 |
| 错误 | `{"error": "给人看的原因"}`，常见状态码 400/403/404/409/413/429/503 |
| 身份 | 本机（127.0.0.1）= `local` 免登录全权限；远程靠 `santou_sess` Cookie（7 天）区分 `admin` / `owner` / `guest` |
| 限流 | 顾客提问、留货、订阅：同一 IP 每分钟 8 次、每小时 60 次 |
| 安全头 | CSP、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer` |

## 3. 公开接口（顾客可用）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/status` | 服务状态：`ai`（是否配置、模型名）、`shareBase`、`role`、`version`、`categories`、`payments` |
| GET | `/api/market` | 市集总览：`market`、`shops[]`、`shareUrl` |
| GET | `/api/shop/{id}` | 店铺公开数据；带 `?preview=1` 且有管理权时返回摊主视角 |
| GET | `/api/shop/{id}/trace` | 可信溯源：原话、商品逐项核对、红线记录、`source`（整理方式与模型）、`artModel`、`models`（本机当前配置的模型） |
| GET | `/s/{id}/calendar.ics` | 出摊日历（iCalendar） |
| POST | `/api/shop/{id}/ask` | 店铺智能体问答：`{q}` → `{answer, known, source, model, ms, checked}` |
| POST | `/api/shop/{id}/view` | 记一次浏览（同一 IP 同一店 10 分钟内只记一次） |
| POST | `/api/shop/{id}/reserve` | 留货：`{product, qty, pickup, contact}` → `{id, status}`；市集关闭留货时 403 |
| POST | `/api/shop/{id}/stamp` | 查集章卡：`{code}` → `{code, count, reward}` |
| POST | `/api/shop/{id}/subscribe` | 订阅出摊提醒：`{contact}` → `{subscribers}` |

## 4. 账号接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/auth/me` | 当前身份：`{role, name, userId}` |
| POST | `/api/auth/login` | `{phone, password}` → `{role, name}`，并下发 `santou_sess` Cookie |
| POST | `/api/auth/logout` | 退出登录 |

## 5. 摊主 / 员工接口（需登录，且只能管自己的店）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/mine` | 我的小店列表（摊主视角） |
| GET | `/api/demo` | 样例三句话与样例店铺 |
| GET | `/api/shop/{id}/reservations` | 本店留货单 |
| POST | `/api/draft` | `{sentences[≤3], startedAt, useAI}` → 生成草稿店铺（AI 或规则整理） |
| POST | `/api/import` | `{files:[{name, data(base64)}≤8], startedAt, useAI}` → 读文件（docx/xlsx/pptx/pdf/图片 OCR/txt/csv/json/html/zip）→ AI 分析生成草稿店铺，返回同 `/api/draft` + `import:{files, skipped}` |
| POST | `/api/shop/{id}/save` | 保存店名、介绍、出摊时间、付款方式、商品、常见问题 |
| POST | `/api/shop/{id}/art` | AI 配图：`{targets[], banner}` → `{art: {generated, failed, model, ms}}` |
| POST | `/api/shop/{id}/photo` | 上传实拍：`{index, dataUrl}`（≤6MB，png/jpeg/webp） |
| POST | `/api/shop/{id}/publish` | 上线：`{confirm: true}`；还有夸大说法时 409 并返回 `blocks` |
| POST | `/api/shop/{id}/offline` | 下线 |
| POST | `/api/shop/{id}/delete` | 删除店铺及其图片 |
| POST | `/api/shop/{id}/faq` | 补一条问答：`{q, a}`（过红线） |
| POST | `/api/shop/{id}/layout` | 自定义版面与主题：`{layout[], themeOverride}` |
| POST | `/api/shop/{id}/knowledge` | 补充知识：`{knowledge[]}` |
| POST | `/api/shop/{id}/reservemanage` | 处理留货单：`{rid, action: confirm/done/cancel}` |
| POST | `/api/shop/{id}/stampconfirm` | 顾客出示集章码后盖章：`{code}` |

## 6. 运营方接口（需 admin）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/overview` | 总览：店铺状态、浏览、提问、未答问题聚类、店铺清单 |
| GET | `/api/admin/markets` | 市集列表 |
| GET | `/api/admin/owners` | 摊主账号列表 |
| POST | `/api/admin/owners` | 邀请摊主：`{name, phone, marketId}` → 返回一次性初始密码 |
| POST | `/api/admin/owners/{id}` | 移除摊主账号 |
| POST | `/api/admin/markets` | 新建市集：`{name, place}` |
| POST | `/api/admin/market/{id}` | 改市集：`{name, modules: {booking, stamp}, themeDefault}` |
| POST | `/api/admin/shop/{id}/approve` | 复核上线（有夸大说法时 409） |
| POST | `/api/admin/shop/{id}/offline` | 强制下线 |

## 7. 页面与静态资源

| 路径 | 说明 |
|---|---|
| `/` | 摊主开店台（远程访客看到登录门槛） |
| `/market` | 市集总览 |
| `/admin` | 运营方管理台 |
| `/s/{id}` | 顾客店铺页 |
| `/s/{id}/trace` | 可信溯源页 |
| `/assets/*` | 静态资源（CSS/JS/图标） |
| `/img/*` | 店铺图片（按店名规则校验，防目录穿越） |

## 8. AI 模型标注

- 文字整理模型写在店铺 `source.model`，配图模型写在 `artModel`，接口原样返回。
- `/api/status` 的 `ai.model` / `ai.imageModel` 是本机当前配置的主模型；未配置时为 `null`，界面显示「只用规则」。
- 溯源页会同时显示「这家店实际用的模型」和「本机当前配置的模型」。
