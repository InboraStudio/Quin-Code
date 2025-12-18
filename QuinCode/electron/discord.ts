import { Client } from 'discord-rpc';

export class DiscordManager {
    private client: Client;
    private clientId: string;
    private isConnected: boolean = false;
    private startTimestamp: Date;

    constructor(clientId: string) {
        this.clientId = clientId;
        this.client = new Client({ transport: 'ipc' });
        this.startTimestamp = new Date();

        this.client.on('ready', () => {
            this.isConnected = true;
            console.log('Discord RPC Connected');
        });
    }

    async connect(): Promise<boolean> {
        if (this.isConnected) return true;

        try {
            await this.client.login({ clientId: this.clientId });
            return true;
        } catch (error) {
            console.error('Failed to connect to Discord RPC:', error);
            this.isConnected = false;
            return false;
        }
    }

    async disconnect(): Promise<void> {
        if (!this.isConnected) return;

        try {
            await this.client.destroy();
            this.isConnected = false;
            console.log('Discord RPC Disconnected');
        } catch (error) {
            console.error('Failed to disconnect from Discord RPC:', error);
        }
    }

    async setActivity(details: {
        state?: string;
        details?: string;
        largeImageKey?: string;
        largeImageText?: string;
        smallImageKey?: string;
        smallImageText?: string;
    }): Promise<void> {
        if (!this.isConnected) return;

        try {
            console.log('Setting Discord Activity:', JSON.stringify(details));
            await this.client.setActivity({
                ...details,
                startTimestamp: this.startTimestamp,
                instance: false,
            });
            console.log('Discord Activity Set Successfully');
        } catch (error) {
            console.error('Failed to set Discord activity:', error);
        }
    }

    getStatus(): boolean {
        return this.isConnected;
    }
}
