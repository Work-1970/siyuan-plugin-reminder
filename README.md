# SiYuan Reminder Plugin

Set reminders for SiYuan notes with comprehensive data collection, email notifications, and reminder list management.

## Features

- ✅ Complete data collection (title, content, time, priority, repeat rules)
- ✅ Clean dialog interface (core section + collapsible options)
- ✅ Reminder list management (view / edit / enable / disable / delete)
- ✅ Beautiful email notifications (card layout, responsive design)
- ✅ Repeat reminders (daily / weekly / monthly)
- ✅ Priority markers (high / medium / low)
- ✅ Email configuration in settings page
- ✅ English/Chinese internationalization
- ✅ Mobile and desktop adaptation

## Security Notice ⚠️

**Nothing on the internet is 100% secure**, please note the following when using:

- **Do NOT include sensitive personal information** in reminder content, such as passwords, ID numbers, bank card numbers, verification codes, etc.
- Reminder data will be transmitted over the network and stored on the server. Please ensure the server is deployed in a secure network environment.
- It is recommended to use HTTPS for encrypted transmission to avoid data being intercepted by man-in-the-middle attacks.
- API Key and email configuration should be kept secure and not shared with others.
- Regularly check server logs to detect abnormal access.

## Installation

### 1. Install Plugin

**From Marketplace** (Recommended)

1. Open SiYuan → Settings → Market → Plugins
2. Search for "Reminder"
3. Click "Install" and enable the plugin

### 2. Deploy Server

The reminder feature requires a separately deployed server. The server code is located in the `server/` directory:

```bash
cd server
copy .env.example .env
npm install
npm start
```

> Server requires Node.js >= 16.0.0

### 3. Configure Plugin

Configure in SiYuan "Settings → Reminder":

- **Server URL**: `http://localhost:3000`
- **API Key**: Match with server `.env` configuration
- **Target Email**: Configured once, no need to enter every time

## Usage

### Add Reminder

1. Click the reminder icon (⏰) on the top bar
2. Select "Add Reminder" from the popup menu
3. Fill in title, content, and reminder time
4. Optional: Expand "More Options" to set priority and repeat rules
5. Click "Submit". After successful submission, it will automatically jump to the reminder list

### Manage Reminders

1. Click the reminder icon (⏰) on the top bar
2. Select "Reminder List" from the popup menu
3. In the list you can:
   - **Edit**: Modify reminder content
   - **Enable / Disable**: Temporarily disable or restore reminders
   - **Delete**: Permanently delete a reminder

### Keyboard Shortcuts (Desktop)

- `⇧⌘R`: Add reminder
- `⇧⌘L`: Open reminder list

## Data Collection Fields

| Field | Required | Description |
|-------|----------|-------------|
| `title` | ✅ | Reminder title |
| `content` | ✅ | Reminder details |
| `remind_time` | ✅ | Trigger time (local time, 24-hour format) |
| `timezone` | Optional | Timezone (auto-detected) |
| `priority` | Optional | Priority (high / medium / low) |
| `repeat_type` | Optional | Repeat rule (none / daily / weekly / monthly) |
| `target_email` | Optional | Target email (configured in settings) |
| `key` | ✅ | Authentication token |

## Email Style

Emails feature a beautiful card design:

- **Colorful Header**: Different colors based on priority (red/orange/grey)
- **Rounded Card**: White background with soft shadow
- **Info Tags**: Reminder time and repeat rules displayed as tags (24-hour local time)
- **Responsive Layout**: Works on mobile and desktop

## Server Configuration

### Environment Variables

```env
# Server port
PORT=3000

# SMTP email configuration
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=your_email@qq.com
SMTP_PASS=authorization_code

# API Keys (multiple separated by comma)
API_KEYS=your_secure_api_key

# HTTPS (optional)
HTTPS_ENABLED=false
```

### Email Configuration Examples

**QQ Mail**

```env
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_USER=your@qq.com
SMTP_PASS=authorization_code
```

**163 Mail**

```env
SMTP_HOST=smtp.163.com
SMTP_PORT=465
SMTP_USER=your@163.com
SMTP_PASS=authorization_code
```

**Lark Mail**

```env
SMTP_HOST=smtp.larksuite.com
SMTP_PORT=465
SMTP_USER=your@your-domain.com
SMTP_PASS=authorization_code
```

## Security Features

- API Key validation
- XSS filtering
- Input validation
- Rate limiting (100 requests/minute/IP)
- HTTPS support
- Secure logging
- API Key not stored in original form

## Project Structure

```
├── server/            # Reminder server
│   ├── server.js      # Main program
│   ├── data/          # Data storage (auto-created at runtime)
│   └── .env.example   # Configuration template
└── src/               # Plugin source code
    ├── index.ts       # Frontend logic
    ├── index.scss     # Styles
    ├── kernel.ts      # Kernel logic
    └── i18n/          # Internationalization
```

## Development

```bash
# Install dependencies
pnpm install

# Development mode
pnpm run dev

# Build
pnpm run build
```

## License

MIT

## Related Links

- [SiYuan Note](https://b3log.org/siyuan/)