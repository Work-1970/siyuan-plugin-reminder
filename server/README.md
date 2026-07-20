# 思源笔记提醒服务器

独立 Node.js 服务器，用于接收插件提交的提醒数据并发送邮件通知。

## 功能特性

- ✅ 接收提醒数据（REST API）
- ✅ 定时检查提醒时间（每分钟）
- ✅ 发送邮件通知（支持 HTML 格式）
- ✅ 支持重复提醒（每日/每周/每月）
- ✅ API Key 验证
- ✅ 数据持久化存储

## 快速开始

### 1. 安装依赖

```bash
cd server
npm install
```

### 2. 配置环境变量

复制配置文件模板：

```bash
cp .env.example .env
```

编辑 `.env` 文件：

```env
# 服务器端口
PORT=3000

# SMTP 邮件配置（以 QQ 邮箱为例）
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=your_email@qq.com
SMTP_PASS=your_smtp_password

# API Keys（逗号分隔，留空则不验证）
API_KEYS=your_api_key_1,your_api_key_2
```

### 3. 启动服务器

```bash
npm start
```

开发模式（自动重启）：

```bash
npm run dev
```

### 4. 验证服务

访问健康检查接口：

```bash
curl http://localhost:3000/health
```

返回：

```json
{"status":"ok","reminders":0}
```

## API 接口

### 添加提醒

```http
POST /api/reminder/add
Content-Type: application/json

{
  "title": "周五项目评审",
  "content": "请准时参加项目评审会议",
  "remind_time": "2024-01-05T14:00",
  "timezone": "Asia/Shanghai",
  "priority": 1,
  "repeat_type": "none",
  "target_email": "user@example.com",
  "key": "your_api_key"
}
```

响应：

```json
{
  "code": 0,
  "msg": "success",
  "data": {
    "id": "lxyz123abc",
    "title": "周五项目评审",
    ...
  }
}
```

### 列出提醒

```http
GET /api/reminder/list
```

### 删除提醒

```http
DELETE /api/reminder/:id
```

### 手动触发检查

```http
POST /api/reminder/check
```

## 邮件配置

### QQ 邮箱

1. 登录 QQ 邮箱 → 设置 → 账户
2. 开启 SMTP 服务
3. 获取授权码
4. 配置：

```env
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=your_email@qq.com
SMTP_PASS=授权码（非 QQ 密码）
```

### 163 邮箱

```env
SMTP_HOST=smtp.163.com
SMTP_PORT=465
SMTP_USER=your_email@163.com
SMTP_PASS=授权码
```

### Gmail

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=应用专用密码
```

## 部署

### 使用 PM2（推荐）

```bash
npm install -g pm2
pm2 start server.js --name reminder-server
pm2 save
pm2 startup
```

### 使用 Docker

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --production
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

```bash
docker build -t reminder-server .
docker run -d -p 3000:3000 --env-file .env reminder-server
```

## 插件配置

在思源笔记插件设置中配置：

- **服务器地址**: `http://your-server:3000`
- **API Key**: 与服务器配置一致

## 目录结构

```
server/
├── server.js        # 主程序
├── package.json     # 依赖配置
├── .env.example     # 环境变量模板
├── .env             # 环境变量（需创建）
└── data/
    └── reminders.json  # 提醒数据存储
```

## 注意事项

1. **SMTP 密码**：大多数邮箱需要使用授权码，而非登录密码
2. **API Key**：建议配置 API Key 以防止滥用
3. **时区**：服务器使用本地时间，提醒时间采用插件端的本地时间格式
4. **重复提醒**：发送后会自动更新下次提醒时间