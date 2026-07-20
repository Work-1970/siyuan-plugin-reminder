import {ISiyuan, IWebSocket, IEventSource} from "siyuan/kernel";

interface ReminderRecord {
    id: string;
    title: string;
    content: string;
    remind_time: string;
    timezone: string;
    priority: number;
    repeat_type: string;
    target_email: string;
    key: string;
    created_at: string;
}

interface AddReminderRequest {
    title: string;
    content: string;
    remind_time: string;
    timezone?: string;
    priority?: number;
    repeat_type?: string;
    target_email?: string;
    key: string;
}

class KernelPlugin {
    private readonly siyuan: ISiyuan = siyuan;
    private ws: IWebSocket | null = null;
    private es: IEventSource | null = null;
    private reminders: Map<string, ReminderRecord> = new Map();

    constructor() {
        this.siyuan.plugin.lifecycle.onload = this.onload.bind(this);
        this.siyuan.plugin.lifecycle.onrunning = this.onrunning.bind(this);
        this.siyuan.plugin.lifecycle.onunload = this.onunload.bind(this);
        this.siyuan.event.handler = this.eventHandler.bind(this);
        this.siyuan.server.private.http.handler = this.httpHandler.bind(this);
        this.siyuan.server.private.ws.handler = this.wsHandler.bind(this);
        this.siyuan.server.private.es.handler = this.esHandler.bind(this);
    }

    private async onload(): Promise<void> {
        const {rpc, logger, plugin} = this.siyuan;

        await logger.trace("onload: plugin name =", plugin.name);
        await logger.debug("onload: version =", plugin.version);
        await logger.info("onload: platform =", plugin.platform);

        await rpc.bind(
            "echo",
            async (...args: any[]) => {
                await logger.debug("RPC method [echo] called with:", args);
                return args;
            },
            "Returns all received arguments unchanged.",
        );

        await rpc.bind(
            "addReminder",
            async (request: AddReminderRequest) => {
                await logger.debug("RPC method [addReminder] called with:", request);
                return this.addReminder(request);
            },
            "Add a new reminder with comprehensive data collection.",
        );

        await rpc.bind(
            "listReminders",
            async () => {
                await logger.debug("RPC method [listReminders] called");
                return Array.from(this.reminders.values());
            },
            "List all reminders.",
        );

        await rpc.bind(
            "deleteReminder",
            async (id: string) => {
                await logger.debug("RPC method [deleteReminder] called with:", id);
                return this.deleteReminder(id);
            },
            "Delete a reminder by ID.",
        );

        await rpc.bind(
            "checkReminders",
            async () => {
                await logger.debug("RPC method [checkReminders] called");
                return this.checkReminders();
            },
            "Check and trigger due reminders.",
        );

        await this.loadReminders();
    }

    private async onrunning(): Promise<void> {
        const {client, logger, plugin} = this.siyuan;

        const echoResp = await client.fetch(
            `/api/plugin/rpc/${plugin.name}`,
            {
                method: "POST",
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    method: "echo",
                    params: ["hello from onrunning", 42, {key: true}],
                    id: 1,
                }),
            },
        );
        await logger.debug("onrunning: HTTP RPC echo =", await echoResp.json());

        this.ws = await client.socket(`/ws/plugin/rpc/${plugin.name}`);
        this.ws.onopen = async (event) => {
            await logger.debug("ws client: open", event);
            await this.ws!.send(JSON.stringify({
                jsonrpc: "2.0",
                method: "echo",
                params: {message: "hello via WebSocket", ts: Date.now()},
                id: 2,
            }));
            await this.ws!.ping("ping from plugin");
        };
        this.ws.onmessage = async (event) => {
            await logger.debug("ws client: message", event);
        };
        this.ws.onping = async (event) => {
            await logger.debug("ws client: ping", event);
        };
        this.ws.onpong = async (event) => {
            await logger.debug("ws client: pong", event);
        };
        this.ws.onerror = async (event) => {
            await logger.debug("ws client: error", event);
        };
        this.ws.onclose = async (event) => {
            await logger.debug("ws client: close", event);
        };
        await this.ws.open();

        this.es = await client.event("/es/broadcast/subscribe");
        this.es.onopen = async (e) => {
            await logger.debug("es client: open", e);
        };
        this.es.onmessage = async (e) => {
            await logger.debug("es client: message", e);
        };
        this.es.onclose = async (e) => {
            await logger.debug("es client: close", e);
        };
        this.es.onerror = async (e) => {
            await logger.debug("es client: error", e);
        };

        this.checkReminders();
    }

    private async onunload(): Promise<void> {
        const {rpc, mcp, logger, storage} = this.siyuan;

        await storage.watcher.remove("./");
        await rpc.unbind("echo");
        await rpc.unbind("addReminder");
        await rpc.unbind("listReminders");
        await rpc.unbind("deleteReminder");
        await rpc.unbind("checkReminders");
        await mcp.unregisterTool("echo");
        await rpc.broadcast("unload", ["Plugin is unloading"]);

        await this.saveReminders();

        this.ws?.close();
        this.es?.close();

        await logger.debug("onunload: cleanup complete");
    }

    private async eventHandler(event: kernel.IEventMessage): Promise<void> {
        const {event: eventApi, logger} = this.siyuan;
        await logger.debug("event received:", event);
        await eventApi.emit("plugin", {
            id: event.id,
            type: "echo",
            detail: event,
        });
    }

    private async httpHandler(request: kernel.IServerRequest): Promise<kernel.IHttpResponse> {
        const {logger, plugin} = this.siyuan;
        const path = request.url.path;

        await logger.debug("http handler: path =", path);

        const expectedPath = `/plugin/private/${plugin.name}/api/reminder/add`;
        if (path === expectedPath && request.request.method === "POST") {
            try {
                const body = await request.body?.text();
                const data = JSON.parse(body || "{}") as AddReminderRequest;
                const result = await this.addReminder(data);
                return {
                    statusCode: 200,
                    headers: {"Content-Type": ["application/json"]},
                    body: {
                        data: {type: "JSON", data: result},
                    },
                };
            } catch (error) {
                return {
                    statusCode: 400,
                    headers: {"Content-Type": ["application/json"]},
                    body: {
                        data: {type: "JSON", data: {code: -1, msg: (error as Error).message}},
                    },
                };
            }
        }

        return {
            statusCode: 200,
            headers: {"X-Plugin": [plugin.name]},
            body: {
                data: {
                    type: "JSON",
                    data: {
                        path,
                        method: request.request.method,
                        contentType: request.request.contentType,
                        query: request.url.query,
                        params: request.context.params,
                    },
                },
            },
        };
    }

    private async wsHandler(request: kernel.IServerWebSocketRequest): Promise<void> {
        const {logger} = this.siyuan;

        request.port.onopen = async (event) => {
            await logger.debug("ws server: port open", event);
            await request.port.send("Hello from plugin WebSocket server!");
        };
        request.port.onmessage = async (event) => {
            await logger.debug("ws server: message", event);
            if (typeof event.data === "string") {
                await request.port.send(event.data);
            } else {
                await request.port.send(Buffer.from(event.data as ArrayBuffer).toString("utf-8"));
            }
        };
        request.port.onping = async (event) => {
            await logger.debug("ws server: ping", event);
            await request.port.pong(event.data);
        };
        request.port.onpong = async (event) => {
            await logger.debug("ws server: pong", event);
        };
        request.port.onclose = async (event) => {
            await logger.debug("ws server: close", event);
        };
        request.port.onerror = async (event) => {
            await logger.debug("ws server: error", event);
        };
    }

    private async esHandler(request: kernel.IServerEventSourceRequest): Promise<void> {
        const {logger} = this.siyuan;

        request.port.onopen = async (event) => {
            await logger.debug("sse server: port open", event);
            const now = Date.now();
            request.port.send({
                event: "update",
                data: JSON.stringify({ts: now}),
                id: now.toString(),
                retry: 5000,
            });
            request.port.send({data: "Connected to plugin SSE!"});
        };
        request.port.onclose = async (event) => {
            await logger.debug("sse server: port close", event);
        };
    }

    private generateId(): string {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    }

    private getPriorityLabel(priority: number): string {
        switch (priority) {
            case 1: return "【重要】";
            case 2: return "【中等】";
            case 3: return "【一般】";
            default: return "";
        }
    }

    private getPriorityColor(priority: number): string {
        switch (priority) {
            case 1: return "#ff4d4f";
            case 2: return "#faad14";
            case 3: return "#d9d9d9";
            default: return "#d9d9d9";
        }
    }

    private renderEmailSubject(record: ReminderRecord): string {
        return this.getPriorityLabel(record.priority) + record.title;
    }

    private renderEmailBody(record: ReminderRecord): string {
        let body = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; padding: 20px;">`;
        body += `<h2 style="color: ${this.getPriorityColor(record.priority)}; border-bottom: 2px solid ${this.getPriorityColor(record.priority)}; padding-bottom: 8px;">${this.getPriorityLabel(record.priority)}${record.title}</h2>`;
        body += `<p style="line-height: 1.6; color: #333;">${record.content}</p>`;

        body += `<div style="margin-top: 20px; font-size: 12px; color: #999;">`;
        body += `<p>⏰ 提醒时间: ${record.remind_time}</p>`;
        body += `<p>🔄 重复规则: ${record.repeat_type === "none" ? "仅一次" : record.repeat_type === "daily" ? "每日" : record.repeat_type === "weekly" ? "每周" : "每月"}</p>`;
        body += `</div>`;
        body += `</div>`;

        return body;
    }

    private parseDateTimeLocal(dateStr: string, timezone: string): Date {
        const [datePart, timePart] = dateStr.split("T");
        const [year, month, day] = datePart.split("-").map(Number);
        const [hour, minute] = timePart.split(":").map(Number);

        const formatter = new Intl.DateTimeFormat("en-US", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
        });

        const parts = formatter.formatToParts(new Date());
        const tzOffset = -new Date().getTimezoneOffset();
        const adjustedDate = new Date(year, month - 1, day, hour, minute);
        adjustedDate.setMinutes(adjustedDate.getMinutes() + tzOffset);

        return adjustedDate;
    }

    private calculateNextRemindTime(record: ReminderRecord): string {
        const date = this.parseDateTimeLocal(record.remind_time, record.timezone);

        switch (record.repeat_type) {
            case "daily":
                date.setDate(date.getDate() + 1);
                break;
            case "weekly":
                date.setDate(date.getDate() + 7);
                break;
            case "monthly":
                date.setMonth(date.getMonth() + 1);
                break;
            default:
                return "";
        }

        const pad = (n: number) => n.toString().padStart(2, "0");
        const tzOffset = date.getTimezoneOffset();
        const localDate = new Date(date.getTime() - tzOffset * 60 * 1000);

        return `${localDate.getFullYear()}-${pad(localDate.getMonth() + 1)}-${pad(localDate.getDate())}T${pad(localDate.getHours())}:${pad(localDate.getMinutes())}`;
    }

    private async addReminder(request: AddReminderRequest) {
        const record: ReminderRecord = {
            id: this.generateId(),
            title: request.title,
            content: request.content,
            remind_time: request.remind_time,
            timezone: request.timezone || "Asia/Shanghai",
            priority: request.priority || 2,
            repeat_type: request.repeat_type || "none",
            target_email: request.target_email || "",
            key: request.key,
            created_at: new Date().toISOString(),
        };

        this.reminders.set(record.id, record);
        await this.saveReminders();

        await this.siyuan.logger.info("Reminder added:", record.id);

        return {code: 0, msg: "success", data: record};
    }

    private async deleteReminder(id: string) {
        const deleted = this.reminders.delete(id);
        if (deleted) {
            await this.saveReminders();
            await this.siyuan.logger.info("Reminder deleted:", id);
            return {code: 0, msg: "success"};
        }
        return {code: -1, msg: "reminder not found"};
    }

    private async checkReminders() {
        const now = new Date();

        const dueReminders: string[] = [];

        for (const [id, record] of this.reminders) {
            const reminderDate = this.parseDateTimeLocal(record.remind_time, record.timezone);
            if (reminderDate <= now) {
                dueReminders.push(id);
            }
        }

        for (const id of dueReminders) {
            const record = this.reminders.get(id);
            if (record) {
                await this.sendReminder(record);

                if (record.repeat_type !== "none") {
                    const nextTime = this.calculateNextRemindTime(record);
                    if (nextTime) {
                        record.remind_time = nextTime;
                        await this.siyuan.logger.info("Reminder rescheduled:", id, "->", nextTime);
                    }
                } else {
                    this.reminders.delete(id);
                    await this.siyuan.logger.info("One-time reminder completed and removed:", id);
                }
            }
        }

        await this.saveReminders();

        return {code: 0, msg: "success", data: {checked: this.reminders.size, triggered: dueReminders.length}};
    }

    private async sendReminder(record: ReminderRecord) {
        const subject = this.renderEmailSubject(record);
        const body = this.renderEmailBody(record);

        await this.siyuan.logger.info("Sending reminder:", record.id, "subject:", subject);

        await this.siyuan.rpc.broadcast("reminder-triggered", {
            id: record.id,
            subject,
            body,
            record,
        });
    }

    private async loadReminders() {
        try {
            const obj = await this.siyuan.storage.get("reminders.json");
            const data = await obj.json();
            if (data && Array.isArray(data)) {
                data.forEach((record: ReminderRecord) => {
                    this.reminders.set(record.id, record);
                });
            }
            await this.siyuan.logger.info("Loaded", this.reminders.size, "reminders");
        } catch (e) {
            await this.siyuan.logger.debug("No existing reminders file:", e);
        }
    }

    private async saveReminders() {
        const data = Array.from(this.reminders.values());
        await this.siyuan.storage.put("reminders.json", JSON.stringify(data));
    }
}

new KernelPlugin();