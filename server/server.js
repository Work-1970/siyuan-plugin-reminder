/**
 * 思源笔记提醒服务器
 * 接收插件提交的提醒数据，定时检查并发送邮件通知
 * 
 * 安全特性：
 * - API Key 验证
 * - 输入验证和 XSS 过滤
 * - 请求频率限制
 * - HTTPS 支持
 * - 安全日志记录
 */

const express = require('express');
const cors = require('cors');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 配置
const CONFIG = {
  port: parseInt(process.env.PORT) || 3000,
  storageFile: path.join(__dirname, 'data', 'reminders.json'),
  logFile: path.join(__dirname, 'data', 'server.log'),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT) || 465,
    secure: true,
    auth: {
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || ''
    }
  },
  apiKeys: new Set((process.env.API_KEYS || '').split(',').filter(k => k)),
  rateLimit: {
    windowMs: 60 * 1000, // 1 分钟
    max: 100 // 每分钟最多 100 次请求
  },
  https: {
    enabled: process.env.HTTPS_ENABLED === 'true',
    key: process.env.HTTPS_KEY_PATH || '',
    cert: process.env.HTTPS_CERT_PATH || ''
  }
};

// 确保数据目录存在
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

function formatLocalTime(date) {
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hour = pad(date.getHours());
  const minute = pad(date.getMinutes());
  const second = pad(date.getSeconds());
  const millisecond = String(date.getMilliseconds()).padStart(3, '0');
  return `${year}-${month}-${day}T${hour}:${minute}:${second}.${millisecond}`;
}

function log(level, message, data = null) {
  const timestamp = formatLocalTime(new Date());
  const logLine = `[${timestamp}] [${level}] ${message}${data ? ' ' + JSON.stringify(data) : ''}`;
  
  console.log(logLine);
  
  try {
    fs.appendFileSync(CONFIG.logFile, logLine + '\n');
  } catch (error) {
    // 忽略日志写入错误
  }
}

// 提醒数据存储
let reminders = [];

// 加载提醒数据
function loadReminders() {
  try {
    if (fs.existsSync(CONFIG.storageFile)) {
      const data = fs.readFileSync(CONFIG.storageFile, 'utf-8');
      reminders = JSON.parse(data);
      
      let migrated = false;
      for (const r of reminders) {
        if (r.enabled === undefined) {
          r.enabled = true;
          migrated = true;
        }
        if (r.content === undefined) {
          r.content = '';
          migrated = true;
        }
      }
      
      if (migrated) {
        saveReminders();
        log('INFO', 'Migrated old reminder records');
      }
      
      log('INFO', `Loaded ${reminders.length} reminders`);
    }
  } catch (error) {
    log('ERROR', 'Load reminders failed', { error: error.message });
    reminders = [];
  }
}

// 保存提醒数据
function saveReminders() {
  try {
    fs.writeFileSync(CONFIG.storageFile, JSON.stringify(reminders, null, 2));
  } catch (error) {
    log('ERROR', 'Save reminders failed', { error: error.message });
  }
}

// 邮件发送器
let transporter = null;

function initMailer() {
  if (CONFIG.smtp.auth.user && CONFIG.smtp.auth.pass) {
    transporter = nodemailer.createTransport(CONFIG.smtp);
    log('INFO', 'SMTP configured', { host: CONFIG.smtp.host });
  } else {
    log('WARN', 'SMTP not configured, emails will be logged only');
  }
}

// 安全工具函数

// 生成安全的 ID
function generateSecureId() {
  return crypto.randomBytes(16).toString('hex');
}

// XSS 过滤：转义 HTML 特殊字符
function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

// 验证邮箱格式
function isValidEmail(email) {
  if (!email) return true; // 允许空邮箱
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

// 验证日期时间格式
function isValidDateTime(dateTime) {
  if (!dateTime) return false;
  const regex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!regex.test(dateTime)) return false;
  const date = new Date(dateTime);
  return !isNaN(date.getTime());
}

// 验证和清理输入数据
function validateAndSanitizeInput(data) {
  const errors = [];
  const sanitized = {};

  // 标题（必填，1-200 字符）
  if (!data.title || typeof data.title !== 'string') {
    errors.push('title is required');
  } else if (data.title.length > 200) {
    errors.push('title must be less than 200 characters');
  } else {
    sanitized.title = escapeHtml(data.title.trim());
  }

  // 内容（必填，1-10000 字符）
  if (!data.content || typeof data.content !== 'string') {
    errors.push('content is required');
  } else if (data.content.length > 10000) {
    errors.push('content must be less than 10000 characters');
  } else {
    sanitized.content = escapeHtml(data.content.trim());
  }

  // 提醒时间（必填）
  if (!isValidDateTime(data.remind_time)) {
    errors.push('remind_time must be in format YYYY-MM-DDTHH:mm');
  } else {
    sanitized.remind_time = data.remind_time;
  }

  // 时区（可选）
  if (data.timezone) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: data.timezone });
      sanitized.timezone = data.timezone;
    } catch {
      errors.push('invalid timezone');
    }
  } else {
    sanitized.timezone = 'Asia/Shanghai';
  }

  // 优先级（可选，1-3）
  const priority = parseInt(data.priority);
  if (data.priority !== undefined && (isNaN(priority) || priority < 1 || priority > 3)) {
    errors.push('priority must be 1, 2, or 3');
  } else {
    sanitized.priority = priority || 2;
  }

  // 重复类型（可选）
  const validRepeatTypes = ['none', 'daily', 'weekly', 'monthly'];
  if (data.repeat_type && !validRepeatTypes.includes(data.repeat_type)) {
    errors.push('repeat_type must be one of: none, daily, weekly, monthly');
  } else {
    sanitized.repeat_type = data.repeat_type || 'none';
  }

  // 目标邮箱（可选）
  if (!isValidEmail(data.target_email)) {
    errors.push('invalid email format');
  } else {
    sanitized.target_email = data.target_email ? data.target_email.toLowerCase() : '';
  }

  return { errors, sanitized };
}

// 获取优先级标签
function getPriorityLabel(priority) {
  switch (priority) {
    case 1: return '【重要】';
    case 2: return '【中等】';
    case 3: return '【一般】';
    default: return '';
  }
}

// 渲染邮件主题
function renderEmailSubject(record) {
  return getPriorityLabel(record.priority) + record.title;
}

function getPriorityColor(priority) {
  switch (priority) {
    case 1: return '#ff4d4f';
    case 2: return '#faad14';
    case 3: return '#6b7481';
    default: return '#6b7481';
  }
}

function formatDateTime(dateStr, timezone) {
  try {
    const parts = dateStr.split('T');
    const dateParts = parts[0].split('-');
    const timeParts = parts[1].split(':');
    const year = parseInt(dateParts[0]);
    const month = parseInt(dateParts[1]);
    const day = parseInt(dateParts[2]);
    const hour = parseInt(timeParts[0]);
    const minute = parseInt(timeParts[1]);
    return `${year}年${month}月${day}日 ${pad(hour)}:${pad(minute)}`;
  } catch {
    return dateStr;
  }
}

// 渲染邮件正文（使用已转义的内容）
function renderEmailBody(record) {
  const priorityColor = getPriorityColor(record.priority);
  const formattedTime = formatDateTime(record.remind_time, record.timezone);
  const repeatText = record.repeat_type === 'none' ? '仅一次' : 
                     record.repeat_type === 'daily' ? '每日重复' : 
                     record.repeat_type === 'weekly' ? '每周重复' : '每月重复';

  let body = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><style>`;
  body += `* { margin: 0; padding: 0; box-sizing: border-box; }`;
  body += `body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; background: #f5f7fa; min-height: 100vh; padding: 20px; }`;
  body += `.container { max-width: 580px; margin: 0 auto; }`;
  body += `.card { background: #ffffff; border-radius: 16px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); overflow: hidden; }`;
  body += `.header { background-color: ${priorityColor}; padding: 32px 24px; text-align: left; }`;
  body += `.header h1 { color: #ffffff; font-size: 22px; font-weight: 600; margin: 0; letter-spacing: 0.5px; }`;
  body += `.header .label { display: inline-block; background: rgba(255,255,255,0.25); padding: 4px 12px; border-radius: 20px; font-size: 12px; color: #ffffff; margin-bottom: 12px; font-weight: 500; }`;
  body += `.content { padding: 28px 24px; }`;
  body += `.content .desc { font-size: 15px; line-height: 1.8; color: #4e5969; white-space: pre-wrap; background: #f7f8fa; padding: 16px; border-radius: 10px; }`;
  body += `.info { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }`;
  body += `.info-item { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #8f959e; padding: 8px 14px; background: #f7f8fa; border-radius: 20px; }`;
  body += `.info-item .icon { font-size: 16px; }`;
  body += `.source-section { margin-top: 24px; padding-top: 20px; border-top: 1px dashed #e5e6eb; }`;
  body += `.source-section .label { font-size: 13px; color: #8f959e; margin-bottom: 10px; }`;
  body += `.source-btn { display: inline-block; padding: 12px 24px; background-color: ${priorityColor}; color: #ffffff; text-decoration: none; border-radius: 8px; font-size: 14px; font-weight: 500; }`;
  body += `.footer { padding: 20px 24px; background: #f7f8fa; text-align: center; }`;
  body += `.footer p { font-size: 12px; color: #bbb; }`;
  body += `@media (max-width: 600px) { .card { border-radius: 12px; } .header { padding: 24px 16px; } .content { padding: 20px 16px; } }`;
  body += `</style></head><body>`;

  body += `<div class="container">`;
  body += `<div class="card">`;
  body += `<div class="header">`;
  body += `<span class="label">${getPriorityLabel(record.priority)}</span>`;
  body += `<h1>${escapeHtml(record.title)}</h1>`;
  body += `</div>`;

  body += `<div class="content">`;
  body += `<div class="desc">${escapeHtml(record.content)}</div>`;
  
  body += `<div class="info">`;
  body += `<div class="info-item"><span class="icon">⏰</span>${formattedTime}</div>`;
  body += `<div class="info-item"><span class="icon">🔄</span>${repeatText}</div>`;
  body += `</div>`;
  body += `</div>`;

  body += `<div class="footer">`;
  body += `<p>此邮件由思源笔记提醒插件自动发送</p>`;
  body += `</div>`;
  body += `</div>`;
  body += `</div>`;
  body += `</body></html>`;

  return body;
}

// 发送提醒邮件
async function sendReminder(record) {
  const subject = renderEmailSubject(record);
  const html = renderEmailBody(record);

  if (!record.target_email) {
    log('WARN', `No target email for reminder ${record.id}`);
    return false;
  }

  if (transporter) {
    try {
      await transporter.sendMail({
        from: CONFIG.smtp.auth.user,
        to: record.target_email,
        subject,
        html
      });
      log('INFO', `Email sent`, { id: record.id, to: record.target_email });
      return true;
    } catch (error) {
      log('ERROR', `Email send failed`, { id: record.id, error: error.message });
      return false;
    }
  } else {
    log('INFO', `(Simulated) Email`, { id: record.id, to: record.target_email, subject });
    return true;
  }
}

// 计算下次提醒时间
function calculateNextRemindTime(record) {
  const parts = record.remind_time.split('T');
  const dateParts = parts[0].split('-');
  const timeParts = parts[1].split(':');
  const year = parseInt(dateParts[0]);
  const month = parseInt(dateParts[1]) - 1;
  const day = parseInt(dateParts[2]);
  const hour = parseInt(timeParts[0]);
  const minute = parseInt(timeParts[1]);

  const date = new Date(year, month, day, hour, minute);

  switch (record.repeat_type) {
    case 'daily':
      date.setDate(date.getDate() + 1);
      break;
    case 'weekly':
      date.setDate(date.getDate() + 7);
      break;
    case 'monthly':
      date.setMonth(date.getMonth() + 1);
      break;
    default:
      return null;
  }

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 将本地时间字符串解析为时间戳（毫秒）
function parseLocalDateTime(localDateTime, timezone = 'Asia/Shanghai') {
  try {
    const parts = localDateTime.split('T');
    const dateParts = parts[0].split('-');
    const timeParts = parts[1].split(':');
    const year = parseInt(dateParts[0]);
    const month = parseInt(dateParts[1]) - 1;
    const day = parseInt(dateParts[2]);
    const hour = parseInt(timeParts[0]);
    const minute = parseInt(timeParts[1]);
    
    const dateStr = `${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00`;
    const date = new Date(dateStr);
    
    const utcDate = new Date(date.toLocaleString('en-US', { timeZone: timezone }));
    return utcDate.getTime();
  } catch {
    return new Date(localDateTime).getTime();
  }
}

function pad(n) {
  return n.toString().padStart(2, '0');
}

// 检查提醒
async function checkReminders() {
  const now = Date.now();
  const nowStr = formatLocalTime(new Date()).slice(0, 16);
  log('DEBUG', `Checking reminders at ${nowStr}`);

  const toTrigger = [];

  for (const record of reminders) {
    if (record.enabled === false) continue;
    const remindTimeMs = parseLocalDateTime(record.remind_time, record.timezone);
    if (remindTimeMs <= now) {
      toTrigger.push(record);
    }
  }

  for (const record of toTrigger) {
    await sendReminder(record);

    if (record.repeat_type !== 'none') {
      const nextTime = calculateNextRemindTime(record);
      if (nextTime) {
        record.remind_time = nextTime;
        log('INFO', `Reminder rescheduled`, { id: record.id, nextTime });
      }
    } else {
      const index = reminders.indexOf(record);
      if (index > -1) {
        reminders.splice(index, 1);
        log('INFO', `One-time reminder removed`, { id: record.id });
      }
    }
  }

  if (toTrigger.length > 0) {
    saveReminders();
  }
}

// Express 应用
const app = express();

// 安全中间件：隐藏服务器信息
app.use((req, res, next) => {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// CORS 配置
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'X-API-Key']
}));

// JSON 解析（限制大小）
app.use(express.json({ limit: '10kb' }));

// 请求频率限制
const requestCounts = new Map();
app.use((req, res, next) => {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  
  // 清理过期记录
  for (const [key, data] of requestCounts) {
    if (now - data.timestamp > CONFIG.rateLimit.windowMs) {
      requestCounts.delete(key);
    }
  }
  
  // 检查请求次数
  const record = requestCounts.get(ip) || { count: 0, timestamp: now };
  if (record.count >= CONFIG.rateLimit.max && now - record.timestamp < CONFIG.rateLimit.windowMs) {
    log('WARN', 'Rate limit exceeded', { ip });
    return res.status(429).json({ code: -1, msg: 'Too many requests' });
  }
  
  record.count++;
  record.timestamp = now;
  requestCounts.set(ip, record);
  
  next();
});

// API Key 验证中间件
function requireApiKey(req, res, next) {
  if (CONFIG.apiKeys.size === 0) {
    log('WARN', 'No API keys configured, allowing all requests');
    return next();
  }

  const key = req.body.key || req.headers['x-api-key'] || req.query.key;
  
  if (!key) {
    log('WARN', 'Missing API key', { ip: req.ip });
    return res.status(401).json({ code: -1, msg: 'Missing API key' });
  }
  
  if (!CONFIG.apiKeys.has(key)) {
    log('WARN', 'Invalid API key', { ip: req.ip, key: key.substring(0, 8) + '...' });
    return res.status(401).json({ code: -1, msg: 'Invalid API key' });
  }

  next();
}

// 路由：添加提醒
app.post('/api/reminder/add', requireApiKey, (req, res) => {
  const { errors, sanitized } = validateAndSanitizeInput(req.body);
  
  if (errors.length > 0) {
    log('WARN', 'Validation failed', { errors });
    return res.status(400).json({ code: -1, msg: 'Validation failed', errors });
  }

  const record = {
    id: generateSecureId(),
    ...sanitized,
    key: req.body.key ? '[PROTECTED]' : '', // 不存储原始 key
    enabled: true,
    created_at: new Date().toLocaleString('zh-CN', { 
      year: 'numeric', 
      month: '2-digit', 
      day: '2-digit', 
      hour: '2-digit', 
      minute: '2-digit', 
      second: '2-digit',
      hour12: false 
    }).replace(/\//g, '-')
  };

  reminders.push(record);
  saveReminders();

  log('INFO', `Reminder added`, { id: record.id, title: record.title.substring(0, 20) });
  
  res.json({ code: 0, msg: 'success', data: { id: record.id } });
});

// 路由：列出提醒
app.get('/api/reminder/list', requireApiKey, (req, res) => {
  // 不返回敏感字段
  const safeReminders = reminders.map(r => ({
    id: r.id,
    title: r.title,
    content: r.content || '',
    remind_time: r.remind_time,
    priority: r.priority || 2,
    repeat_type: r.repeat_type || 'none',
    enabled: r.enabled !== undefined ? r.enabled : true,
    created_at: r.created_at
  }));
  res.json({ code: 0, msg: 'success', data: safeReminders });
});

// 路由：修改提醒（含启用/禁用）
app.put('/api/reminder/:id', requireApiKey, (req, res) => {
  const { id } = req.params;
  
  // 验证 ID 格式
  if (!/^[a-f0-9]{32}$/.test(id)) {
    return res.status(400).json({ code: -1, msg: 'Invalid ID format' });
  }
  
  const index = reminders.findIndex(r => r.id === id);

  if (index === -1) {
    return res.status(404).json({ code: -1, msg: 'Reminder not found' });
  }

  const record = reminders[index];
  const updates = req.body;
  const errors = [];

  // 验证并更新字段
  if (updates.title !== undefined) {
    if (typeof updates.title !== 'string' || updates.title.length > 200) {
      errors.push('title must be less than 200 characters');
    } else {
      record.title = escapeHtml(updates.title.trim());
    }
  }

  if (updates.content !== undefined) {
    if (typeof updates.content !== 'string' || updates.content.length > 10000) {
      errors.push('content must be less than 10000 characters');
    } else {
      record.content = escapeHtml(updates.content.trim());
    }
  }

  if (updates.remind_time !== undefined) {
    if (!isValidDateTime(updates.remind_time)) {
      errors.push('remind_time must be in format YYYY-MM-DDTHH:mm');
    } else {
      record.remind_time = updates.remind_time;
    }
  }

  if (updates.priority !== undefined) {
    const priority = parseInt(updates.priority);
    if (isNaN(priority) || priority < 1 || priority > 3) {
      errors.push('priority must be 1, 2, or 3');
    } else {
      record.priority = priority;
    }
  }

  if (updates.repeat_type !== undefined) {
    const validRepeatTypes = ['none', 'daily', 'weekly', 'monthly'];
    if (!validRepeatTypes.includes(updates.repeat_type)) {
      errors.push('repeat_type must be one of: none, daily, weekly, monthly');
    } else {
      record.repeat_type = updates.repeat_type;
    }
  }

  if (updates.enabled !== undefined) {
    record.enabled = !!updates.enabled;
  }

  if (updates.target_email !== undefined) {
    if (!isValidEmail(updates.target_email)) {
      errors.push('invalid email format');
    } else {
      record.target_email = updates.target_email ? updates.target_email.toLowerCase() : '';
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({ code: -1, msg: 'Validation failed', errors });
  }

  saveReminders();
  log('INFO', `Reminder updated`, { id });
  res.json({ code: 0, msg: 'success' });
});

// 路由：删除提醒
app.delete('/api/reminder/:id', requireApiKey, (req, res) => {
  const { id } = req.params;
  
  // 验证 ID 格式
  if (!/^[a-f0-9]{32}$/.test(id)) {
    return res.status(400).json({ code: -1, msg: 'Invalid ID format' });
  }
  
  const index = reminders.findIndex(r => r.id === id);

  if (index > -1) {
    reminders.splice(index, 1);
    saveReminders();
    log('INFO', `Reminder deleted`, { id });
    res.json({ code: 0, msg: 'success' });
  } else {
    res.status(404).json({ code: -1, msg: 'Reminder not found' });
  }
});

// 路由：手动触发检查
app.post('/api/reminder/check', requireApiKey, async (req, res) => {
  await checkReminders();
  res.json({ code: 0, msg: 'success' });
});

// 健康检查（无需认证）
app.get('/health', (req, res) => {
  res.json({ status: 'ok', reminders: reminders.length, timestamp: new Date().toISOString() });
});

// 错误处理
app.use((err, req, res, next) => {
  log('ERROR', 'Unhandled error', { error: err.message, stack: err.stack });
  res.status(500).json({ code: -1, msg: 'Internal server error' });
});

// 404 处理
app.use((req, res) => {
  res.status(404).json({ code: -1, msg: 'Not found' });
});

// 启动服务
function start() {
  loadReminders();
  initMailer();

  // 每分钟检查提醒
  cron.schedule('* * * * *', checkReminders);
  log('INFO', 'Scheduled reminder check every minute');

  // 启动 HTTP 或 HTTPS
  if (CONFIG.https.enabled && CONFIG.https.key && CONFIG.https.cert) {
    try {
      const https = require('https');
      const options = {
        key: fs.readFileSync(CONFIG.https.key),
        cert: fs.readFileSync(CONFIG.https.cert)
      };
      https.createServer(options, app).listen(CONFIG.port, () => {
        log('INFO', `HTTPS server running on port ${CONFIG.port}`);
      });
    } catch (error) {
      log('ERROR', 'HTTPS setup failed, falling back to HTTP', { error: error.message });
      app.listen(CONFIG.port, () => {
        log('INFO', `HTTP server running on port ${CONFIG.port}`);
      });
    }
  } else {
    app.listen(CONFIG.port, () => {
      log('INFO', `HTTP server running on port ${CONFIG.port}`);
      log('INFO', `Health check: http://localhost:${CONFIG.port}/health`);
      log('INFO', `API endpoint: POST http://localhost:${CONFIG.port}/api/reminder/add`);
    });
  }
}

start();