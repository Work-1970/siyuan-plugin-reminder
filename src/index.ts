import {
    Plugin,
    showMessage,
    Dialog,
    Setting,
    getFrontend,
} from "siyuan";
import "./index.scss";

const STORAGE_NAME = "reminder-config";

interface ReminderAddRequest {
    title: string;
    content: string;
    remind_time: string;
    timezone?: string;
    priority?: number;
    repeat_type?: string;
    target_email?: string;
    key: string;
}

interface ReminderRecord {
    id: string;
    title: string;
    content: string;
    remind_time: string;
    priority: number;
    repeat_type: string;
    enabled: boolean;
    created_at: string;
}

interface ConfigData {
    key: string;
    serverUrl: string;
    targetEmail: string;
}

export default class PluginReminder extends Plugin {
    private isMobile: boolean;
    private setting: Setting;

    onload() {
        this.data[STORAGE_NAME] = {key: "", serverUrl: "http://localhost:3000", targetEmail: ""};

        const frontEnd = getFrontend();
        this.isMobile = frontEnd === "mobile" || frontEnd === "browser-mobile";

        this.addIcons(`<symbol id="iconReminder" viewBox="0 0 32 32">
<path d="M16 2C8.268 2 2 8.268 2 16s6.268 14 14 14 14-6.268 14-14S23.732 2 16 2zm0 26c-6.627 0-12-5.373-12-12S9.373 4 16 4s12 5.373 12 12-5.373 12-12 12zm5.5-14.5H13v-5h8.5v5z"></path>
</symbol>`);

        this.addCommand({
            langKey: "addReminder",
            hotkey: "⇧⌘R",
            callback: () => {
                this.showReminderDialog();
            },
        });

        this.addCommand({
            langKey: "reminderList",
            hotkey: "⇧⌘L",
            callback: () => {
                this.showReminderListDialog();
            },
        });
    }

    onLayoutReady() {
        this.addTopBar({
            icon: "iconReminder",
            title: this.i18n.reminder,
            position: "right",
            callback: () => {
                this.showMainMenu();
            },
        });

        this.loadData(STORAGE_NAME).then(config => {
            if (config) {
                this.data[STORAGE_NAME] = {...this.data[STORAGE_NAME], ...config};
            }
            this.initSettings();
        }).catch(e => {
            console.log(`[${this.name}] load data [${STORAGE_NAME}] fail: `, e);
            this.initSettings();
        });
    }

    onunload() {
        console.log(this.i18n.byePlugin);
    }

    uninstall() {
        this.removeData(STORAGE_NAME).catch(e => {
            showMessage(`uninstall [${this.name}] remove data [${STORAGE_NAME}] fail: ${e.msg}`);
        });
    }

    private initSettings() {
        const serverUrlInput = document.createElement("input");
        serverUrlInput.type = "text";
        serverUrlInput.className = "b3-text-field fn__block";
        serverUrlInput.placeholder = "http://localhost:3000";
        serverUrlInput.value = this.data[STORAGE_NAME].serverUrl;

        const keyInput = document.createElement("input");
        keyInput.type = "password";
        keyInput.className = "b3-text-field fn__block";
        keyInput.placeholder = this.i18n.keyPlaceholder;
        keyInput.value = this.data[STORAGE_NAME].key;

        const emailInput = document.createElement("input");
        emailInput.type = "email";
        emailInput.className = "b3-text-field fn__block";
        emailInput.placeholder = "your@email.com";
        emailInput.value = this.data[STORAGE_NAME].targetEmail || "";

        this.setting = new Setting({
            title: this.i18n.reminder,
            confirmCallback: () => {
                const config: ConfigData = {
                    key: keyInput.value,
                    serverUrl: serverUrlInput.value,
                    targetEmail: emailInput.value,
                };
                this.saveData(STORAGE_NAME, config).then(() => {
                    this.data[STORAGE_NAME] = config;
                    showMessage(this.i18n.settingsSaved);
                }).catch(e => {
                    showMessage(`[${this.name}] save data [${STORAGE_NAME}] fail: `, e);
                });
            },
        });

        this.setting.addItem({
            title: this.i18n.serverUrl,
            description: this.i18n.serverUrlDesc,
            createActionElement: () => {
                return serverUrlInput;
            },
        });

        this.setting.addItem({
            title: this.i18n.apiKey,
            description: this.i18n.apiKeyDesc,
            createActionElement: () => {
                return keyInput;
            },
        });

        this.setting.addItem({
            title: this.i18n.targetEmail,
            description: this.i18n.emailPlaceholder,
            createActionElement: () => {
                return emailInput;
            },
        });
    }

    private formatDateTimeLocal(date: Date): string {
        const pad = (n: number) => n.toString().padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    private formatTimeDisplay(dateStr: string): string {
        try {
            const parts = dateStr.split('T');
            const dateParts = parts[0].split('-');
            const timeParts = parts[1].split(':');
            const year = parseInt(dateParts[0]);
            const month = parseInt(dateParts[1]);
            const day = parseInt(dateParts[2]);
            const hour = parseInt(timeParts[0]);
            const minute = parseInt(timeParts[1]);
            const pad = (n: number) => n.toString().padStart(2, '0');
            return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}`;
        } catch {
            return dateStr;
        }
    }

    // 规范化服务器地址：去除末尾斜杠，兼容带/或不带/的输入
    private getServerUrl(): string {
        return (this.data[STORAGE_NAME].serverUrl || "").replace(/\/+$/, "");
    }

    private async getReminders(): Promise<ReminderRecord[]> {
        if (!this.data[STORAGE_NAME].serverUrl) {
            showMessage(this.i18n.serverUrlRequired);
            return [];
        }

        try {
            const response = await fetch(this.getServerUrl() + "/api/reminder/list", {
                method: "GET",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-Key": this.data[STORAGE_NAME].key,
                },
            });

            const result = await response.json();
            if (result.code === 0) {
                return result.data || [];
            } else {
                showMessage(result.msg || this.i18n.addFailed);
                return [];
            }
        } catch (error) {
            showMessage(this.i18n.networkError);
            console.error("Get reminders failed:", error);
            return [];
        }
    }

    private async updateReminder(id: string, updates: Partial<ReminderData & { enabled?: boolean }>): Promise<boolean> {
        if (!this.data[STORAGE_NAME].serverUrl) {
            showMessage(this.i18n.serverUrlRequired);
            return false;
        }

        try {
            const response = await fetch(this.getServerUrl() + "/api/reminder/" + id, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-Key": this.data[STORAGE_NAME].key,
                },
                body: JSON.stringify(updates),
            });

            const result = await response.json();
            if (result.code === 0) {
                return true;
            } else {
                showMessage(result.msg || this.i18n.addFailed);
                return false;
            }
        } catch (error) {
            showMessage(this.i18n.networkError);
            console.error("Update reminder failed:", error);
            return false;
        }
    }

    private async deleteReminder(id: string): Promise<boolean> {
        if (!this.data[STORAGE_NAME].serverUrl) {
            showMessage(this.i18n.serverUrlRequired);
            return false;
        }

        try {
            const response = await fetch(this.getServerUrl() + "/api/reminder/" + id, {
                method: "DELETE",
                headers: {
                    "Content-Type": "application/json",
                    "X-API-Key": this.data[STORAGE_NAME].key,
                },
            });

            const result = await response.json();
            if (result.code === 0) {
                return true;
            } else {
                showMessage(result.msg || this.i18n.addFailed);
                return false;
            }
        } catch (error) {
            showMessage(this.i18n.networkError);
            console.error("Delete reminder failed:", error);
            return false;
        }
    }

    private showMainMenu() {
        const dialog = new Dialog({
            title: this.i18n.reminder,
            content: `
<div class="b3-dialog__content" style="padding: 20px;">
    <div style="display: flex; flex-direction: column; gap: 12px;">
        <button class="b3-button b3-button--primary fn__block" id="main-add-btn" style="padding: 16px; font-size: 16px;">
            ➕ ${this.i18n.addReminder}
        </button>
        <button class="b3-button fn__block" id="main-list-btn" style="padding: 16px; font-size: 16px;">
            📋 ${this.i18n.reminderList}
        </button>
    </div>
</div>
<div class="b3-dialog__action">
    <button class="b3-button b3-button--cancel" id="main-cancel">${this.i18n.cancel}</button>
</div>
            `,
            width: this.isMobile ? "80vw" : "320px",
        });

        const addBtn = dialog.element.querySelector("#main-add-btn") as HTMLButtonElement;
        const listBtn = dialog.element.querySelector("#main-list-btn") as HTMLButtonElement;
        const cancelBtn = dialog.element.querySelector("#main-cancel") as HTMLButtonElement;

        addBtn.addEventListener("click", () => {
            dialog.destroy();
            this.showReminderDialog();
        });

        listBtn.addEventListener("click", () => {
            dialog.destroy();
            this.showReminderListDialog();
        });

        cancelBtn.addEventListener("click", () => {
            dialog.destroy();
        });
    }

    private showReminderDialog(editRecord?: ReminderRecord) {
        const now = new Date();
        now.setMinutes(now.getMinutes() + 5);
        const defaultTime = editRecord ? editRecord.remind_time : this.formatDateTimeLocal(now);
        const isEdit = !!editRecord;

        const dialog = new Dialog({
            title: isEdit ? this.i18n.edit : this.i18n.addReminder,
            content: `
<div class="b3-dialog__content">
    <div class="reminder-form">
        <div class="reminder-form__group">
            <label class="reminder-form__label">${this.i18n.title}</label>
            <input type="text" class="b3-text-field fn__block reminder-form__input" id="reminder-title" placeholder="${this.i18n.titlePlaceholder}" value="${editRecord ? editRecord.title : ''}" />
        </div>

        <div class="reminder-form__group">
            <label class="reminder-form__label">${this.i18n.content}</label>
            <textarea class="b3-text-field fn__block reminder-form__textarea" id="reminder-content" placeholder="${this.i18n.contentPlaceholder}" rows="3">${editRecord ? editRecord.content : ''}</textarea>
        </div>

        <div class="reminder-form__group">
            <label class="reminder-form__label">${this.i18n.remindTime}</label>
            <input type="datetime-local" class="b3-text-field fn__block reminder-form__input" id="reminder-time" value="${defaultTime}" />
        </div>

        <details class="reminder-form__details" id="reminder-details">
            <summary class="reminder-form__summary">
                ${this.i18n.moreOptions}
            </summary>

            <div class="reminder-form__details-content">
                <div class="reminder-form__group">
                    <label class="reminder-form__label">${this.i18n.priority}</label>
                    <div class="reminder-form__priority-group">
                        <label class="reminder-form__priority-label">
                            <input type="radio" name="priority" value="1" ${editRecord && editRecord.priority === 1 ? 'checked' : ''} />
                            <span class="reminder-form__priority-dot reminder-form__priority-dot--high"></span>
                            ${this.i18n.high}
                        </label>
                        <label class="reminder-form__priority-label">
                            <input type="radio" name="priority" value="2" ${(!editRecord || editRecord.priority === 2) ? 'checked' : ''} />
                            <span class="reminder-form__priority-dot reminder-form__priority-dot--medium"></span>
                            ${this.i18n.medium}
                        </label>
                        <label class="reminder-form__priority-label">
                            <input type="radio" name="priority" value="3" ${editRecord && editRecord.priority === 3 ? 'checked' : ''} />
                            <span class="reminder-form__priority-dot reminder-form__priority-dot--low"></span>
                            ${this.i18n.low}
                        </label>
                    </div>
                </div>

                <div class="reminder-form__group">
                    <label class="reminder-form__label">${this.i18n.repeat}</label>
                    <select class="b3-text-field fn__block reminder-form__select" id="reminder-repeat">
                        <option value="none" ${(!editRecord || editRecord.repeat_type === 'none') ? 'selected' : ''}>${this.i18n.once}</option>
                        <option value="daily" ${editRecord && editRecord.repeat_type === 'daily' ? 'selected' : ''}>${this.i18n.daily}</option>
                        <option value="weekly" ${editRecord && editRecord.repeat_type === 'weekly' ? 'selected' : ''}>${this.i18n.weekly}</option>
                        <option value="monthly" ${editRecord && editRecord.repeat_type === 'monthly' ? 'selected' : ''}>${this.i18n.monthly}</option>
                    </select>
                </div>
            </div>
        </details>
    </div>
</div>
<div class="b3-dialog__action">
    <button class="b3-button b3-button--cancel" id="reminder-cancel">${this.i18n.cancel}</button>
    <button class="b3-button b3-button--text" id="reminder-list-btn">${this.i18n.reminderList}</button>
    <button class="b3-button b3-button--primary" id="reminder-submit">${isEdit ? this.i18n.save : this.i18n.submit}</button>
</div>
                `,
            width: this.isMobile ? "92vw" : "480px",
        });

        const titleInput = dialog.element.querySelector("#reminder-title") as HTMLInputElement;
        const contentInput = dialog.element.querySelector("#reminder-content") as HTMLTextAreaElement;
        const timeInput = dialog.element.querySelector("#reminder-time") as HTMLInputElement;
        const priorityRadios = dialog.element.querySelectorAll('input[name="priority"]') as NodeListOf<HTMLInputElement>;
        const repeatSelect = dialog.element.querySelector("#reminder-repeat") as HTMLSelectElement;
        const submitBtn = dialog.element.querySelector("#reminder-submit") as HTMLButtonElement;
        const cancelBtn = dialog.element.querySelector("#reminder-cancel") as HTMLButtonElement;
        const listBtn = dialog.element.querySelector("#reminder-list-btn") as HTMLButtonElement;

        titleInput.focus();

        const getPriority = () => {
            let priority = 2;
            priorityRadios.forEach(radio => {
                if (radio.checked) {
                    priority = parseInt(radio.value);
                }
            });
            return priority;
        };

        const submitReminder = async () => {
            const title = titleInput.value.trim();
            const content = contentInput.value.trim();
            const remindTime = timeInput.value;

            if (!title) {
                showMessage(this.i18n.titleRequired);
                titleInput.focus();
                return;
            }
            if (!content) {
                showMessage(this.i18n.contentRequired);
                contentInput.focus();
                return;
            }
            if (!remindTime) {
                showMessage(this.i18n.timeRequired);
                timeInput.focus();
                return;
            }

            if (!this.data[STORAGE_NAME].serverUrl) {
                showMessage(this.i18n.serverUrlRequired);
                return;
            }

            const reminderData = {
                title,
                content,
                remind_time: remindTime,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                priority: getPriority(),
                repeat_type: repeatSelect.value,
                target_email: this.data[STORAGE_NAME].targetEmail || undefined,
                key: this.data[STORAGE_NAME].key,
            };

            try {
                let response;
                if (isEdit) {
                    response = await fetch(this.getServerUrl() + "/api/reminder/" + editRecord.id, {
                        method: "PUT",
                        headers: {
                            "Content-Type": "application/json",
                            "X-API-Key": this.data[STORAGE_NAME].key,
                        },
                        body: JSON.stringify(reminderData),
                    });
                } else {
                    response = await fetch(this.getServerUrl() + "/api/reminder/add", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify(reminderData),
                    });
                }

                const result = await response.json();
                if (result.code === 0) {
                    showMessage(isEdit ? this.i18n.editSuccess : this.i18n.reminderAdded);
                    dialog.destroy();
                    this.showReminderListDialog();
                } else {
                    showMessage(result.msg || (isEdit ? this.i18n.addFailed : this.i18n.addFailed));
                }
            } catch (error) {
                showMessage(this.i18n.networkError);
                console.error("Submit reminder failed:", error);
            }
        };

        submitBtn.addEventListener("click", submitReminder);
        cancelBtn.addEventListener("click", () => {
            dialog.destroy();
        });
        listBtn.addEventListener("click", () => {
            dialog.destroy();
            this.showReminderListDialog();
        });

        titleInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                contentInput.focus();
            }
        });

        contentInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && e.ctrlKey) {
                e.preventDefault();
                submitReminder();
            }
        });
    }

    private async showReminderListDialog() {
        const dialog = new Dialog({
            title: this.i18n.reminderList,
            content: `
<div class="b3-dialog__content">
    <div id="reminder-list-container" style="max-height: 50vh; overflow-y: auto;">
        <div style="text-align: center; padding: 40px; color: #999;">${this.i18n.loading}</div>
    </div>
</div>
<div class="b3-dialog__action">
    <button class="b3-button b3-button--cancel" id="reminder-list-close">${this.i18n.cancel}</button>
    <button class="b3-button b3-button--primary" id="reminder-list-add">${this.i18n.addReminder}</button>
</div>
                `,
            width: this.isMobile ? "92vw" : "600px",
        });

        const container = dialog.element.querySelector("#reminder-list-container") as HTMLElement;
        const closeBtn = dialog.element.querySelector("#reminder-list-close") as HTMLButtonElement;
        const addBtn = dialog.element.querySelector("#reminder-list-add") as HTMLButtonElement;

        const renderList = (records: ReminderRecord[]) => {
            if (records.length === 0) {
                container.innerHTML = `<div style="text-align: center; padding: 40px; color: #999;">${this.i18n.emptyList}</div>`;
                return;
            }

            container.innerHTML = `
<div class="reminder-list">
    ${records.map(record => `
    <div class="reminder-list__item ${record.enabled ? '' : 'reminder-list__item--disabled'}">
        <div class="reminder-list__header">
            <div class="reminder-list__title">${record.title}</div>
            <div class="reminder-list__actions">
                <button class="b3-button b3-button--text reminder-list__action-btn" data-action="edit" data-id="${record.id}">${this.i18n.edit}</button>
                <button class="b3-button b3-button--text reminder-list__action-btn" data-action="${record.enabled ? 'disable' : 'enable'}" data-id="${record.id}">${record.enabled ? this.i18n.disable : this.i18n.enable}</button>
                <button class="b3-button b3-button--text reminder-list__action-btn reminder-list__action-btn--danger" data-action="delete" data-id="${record.id}">${this.i18n.delete}</button>
            </div>
        </div>
        <div class="reminder-list__content">${record.content}</div>
        <div class="reminder-list__footer">
            <span class="reminder-list__priority reminder-list__priority--${record.priority === 1 ? 'high' : record.priority === 2 ? 'medium' : 'low'}">
                ${record.priority === 1 ? '【重要】' : record.priority === 2 ? '【中等】' : '【一般】'}
            </span>
            <span class="reminder-list__time">⏰ ${this.formatTimeDisplay(record.remind_time)}</span>
            <span class="reminder-list__repeat">${record.repeat_type === 'none' ? this.i18n.once : record.repeat_type === 'daily' ? this.i18n.daily : record.repeat_type === 'weekly' ? this.i18n.weekly : this.i18n.monthly}</span>
            <span class="reminder-list__status ${record.enabled ? 'reminder-list__status--enabled' : 'reminder-list__status--disabled'}">
                ${record.enabled ? this.i18n.enabled : this.i18n.disabled}
            </span>
        </div>
    </div>
    `).join('')}
</div>
            `;

            container.querySelectorAll('.reminder-list__action-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const target = e.target as HTMLElement;
                    const action = target.dataset.action;
                    const id = target.dataset.id;
                    const record = records.find(r => r.id === id);

                    if (!record) return;

                    if (action === 'edit') {
                        dialog.destroy();
                        this.showReminderDialog(record);
                    } else if (action === 'delete') {
                        if (confirm(this.i18n.deleteConfirm)) {
                            const success = await this.deleteReminder(id);
                            if (success) {
                                showMessage(this.i18n.deleted);
                                const newRecords = await this.getReminders();
                                renderList(newRecords);
                            }
                        }
                    } else if (action === 'enable' || action === 'disable') {
                        const success = await this.updateReminder(id, { enabled: action === 'enable' });
                        if (success) {
                            record.enabled = action === 'enable';
                            renderList(records);
                        }
                    }
                });
            });
        };

        const records = await this.getReminders();
        renderList(records);

        closeBtn.addEventListener("click", () => {
            dialog.destroy();
        });

        addBtn.addEventListener("click", () => {
            dialog.destroy();
            this.showReminderDialog();
        });
    }
}