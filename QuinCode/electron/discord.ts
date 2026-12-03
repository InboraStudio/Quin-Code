/**
 * Discord Rich Presence.
 * - Connects only when the user enabled it (privacy, bug D14).
 * - A fresh Client per attempt: discord-rpc caches a rejected connect promise,
 *   so reusing a client made reconnects impossible (bug A18).
 * - An explicit disconnect never auto-reconnects (bug A17).
 * - Status changes are pushed to every window.
 */
import { BrowserWindow } from 'electron';
import { Client } from 'discord-rpc';

export const DISCORD_CLIENT_ID = '1450916089705009233';

export interface DiscordActivity {
    details?: string;
    state?: string;
    largeImageKey?: string;
    largeImageText?: string;
    smallImageKey?: string;
    smallImageText?: string;
}

type Status = 'disabled' | 'connecting' | 'connected' | 'unavailable';

export class DiscordManager {
    private client: Client | null = null;
    private status: Status = 'disabled';
    private wanted = false;
    private retryTimer: NodeJS.Timeout | null = null;
    private retryDelay = 5000;
    private readonly startTimestamp = new Date();
    private lastActivity: DiscordActivity | null = null;

    constructor(private readonly clientId: string) {}

    getStatus(): Status {
        return this.status;
    }

    private setStatus(status: Status): void {
        if (this.status === status) return;
        this.status = status;
        for (const win of BrowserWindow.getAllWindows()) {
            if (!win.webContents.isDestroyed()) win.webContents.send('discord:status', status);
        }
    }

    private destroyClient(): void {
        const c = this.client;
        this.client = null;
        if (c) {
            c.removeAllListeners();
            c.destroy().catch(() => undefined);
        }
    }

    async enable(): Promise<Status> {
        this.wanted = true;
        if (this.status === 'connected' || this.status === 'connecting') return this.status;
        await this.attempt();
        return this.status;
    }

    async disable(): Promise<void> {
        this.wanted = false;
        if (this.retryTimer) clearTimeout(this.retryTimer);
        this.retryTimer = null;
        if (this.flushTimer) clearTimeout(this.flushTimer);
        this.flushTimer = null;
        this.destroyClient();
        this.setStatus('disabled');
    }

    private scheduleRetry(): void {
        if (!this.wanted || this.retryTimer) return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            void this.attempt();
        }, this.retryDelay);
        this.retryDelay = Math.min(this.retryDelay * 2, 60000);
    }

    private async attempt(): Promise<void> {
        this.destroyClient();
        this.setStatus('connecting');
        const client = new Client({ transport: 'ipc' });
        this.client = client;
        client.on('disconnected', () => {
            if (this.client !== client) return; // stale client or intentional destroy
            this.client = null;
            this.setStatus('unavailable');
            this.scheduleRetry();
        });
        try {
            await client.login({ clientId: this.clientId });
            if (this.client !== client || !this.wanted) {
                client.destroy().catch(() => undefined);
                return;
            }
            this.retryDelay = 5000;
            this.setStatus('connected');
            if (this.lastActivity) await this.flush();
        } catch {
            if (this.client === client) this.client = null;
            client.removeAllListeners();
            client.destroy().catch(() => undefined);
            this.setStatus(this.wanted ? 'unavailable' : 'disabled');
            this.scheduleRetry();
        }
    }

    private flushTimer: NodeJS.Timeout | null = null;
    private lastSent = 0;

    /**
     * Discord rate-limits presence updates (about 5 per 20 s), and the binary or image
     * viewers can report a new activity on every click, so updates are coalesced.
     */
    async setActivity(activity: DiscordActivity | null): Promise<void> {
        this.lastActivity = activity ? sanitize(activity) : null;
        if (this.flushTimer) return;
        const wait = Math.max(0, this.lastSent + MIN_INTERVAL - Date.now());
        if (wait === 0) return this.flush();
        this.flushTimer = setTimeout(() => {
            this.flushTimer = null;
            void this.flush();
        }, wait);
    }

    private async flush(): Promise<void> {
        if (!this.client || this.status !== 'connected') return;
        this.lastSent = Date.now();
        const activity = this.lastActivity;
        try {
            if (!activity) await this.client.clearActivity();
            else await this.client.setActivity({ ...activity, startTimestamp: this.startTimestamp, instance: false });
        } catch {
            this.destroyClient();
            this.setStatus('unavailable');
            this.scheduleRetry();
        }
    }
}

const MIN_INTERVAL = 4000;

/** Discord wants 2–128 characters per text field; image keys are short names or https URLs. */
function sanitize(a: DiscordActivity): DiscordActivity {
    const text = (v: unknown) => {
        if (typeof v !== 'string') return undefined;
        const t = v.trim();
        if (!t) return undefined;
        return t.length < 2 ? t.padEnd(2, ' ') : t.length > 128 ? `${t.slice(0, 127)}…` : t;
    };
    const image = (v: unknown) => (typeof v === 'string' && (/^[a-z0-9_]{1,64}$/i.test(v) || (/^https:\/\//.test(v) && v.length <= 300)) ? v : undefined);
    return {
        details: text(a.details),
        state: text(a.state),
        largeImageKey: image(a.largeImageKey),
        largeImageText: text(a.largeImageText),
        smallImageKey: image(a.smallImageKey),
        smallImageText: text(a.smallImageText),
    };
}

export const discord = new DiscordManager(DISCORD_CLIENT_ID);
