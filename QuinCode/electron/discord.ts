import { Client } from 'discord-rpc';

export class DiscordManager {
    private client: Client | null = null;
    private clientId: string;
    private isConnected: boolean = false;
    private isConnecting: boolean = false;
    private startTimestamp: Date;
    private readyHandler: (() => void) | null = null;
    private disconnectHandler: (() => void) | null = null;
    private maxRetries: number = 3;
    private retryDelay: number = 2000; // 2 seconds

    constructor(clientId: string) {
        this.clientId = clientId;
        this.startTimestamp = new Date();
    }

    private initializeClient(): void {
        if (this.client) {
            this.cleanup();
        }

        this.client = new Client({ transport: 'ipc' });

        // Create event handlers
        this.readyHandler = () => {
            this.isConnected = true;
            this.isConnecting = false;
            console.log('Discord RPC Connected');
        };

        this.disconnectHandler = () => {
            console.log('Discord RPC Disconnected unexpectedly');
            this.isConnected = false;
            this.isConnecting = false;
            // Auto-reconnect on unexpected disconnect
            setTimeout(() => {
                if (!this.isConnected && !this.isConnecting) {
                    console.log('Attempting to reconnect to Discord RPC...');
                    this.connect().catch(err => console.error('Auto-reconnect failed:', err));
                }
            }, this.retryDelay);
        };

        // Attach event listeners
        this.client.on('ready', this.readyHandler);
        this.client.on('disconnected', this.disconnectHandler);
    }

    async connect(): Promise<boolean> {
        if (this.isConnected) return true;
        if (this.isConnecting) return false;

        this.isConnecting = true;
        let lastError: any = null;

        for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
            try {
                if (!this.client) {
                    this.initializeClient();
                }

                console.log(`Discord RPC connection attempt ${attempt}/${this.maxRetries}`);
                await this.client!.login({ clientId: this.clientId });
                return true;
            } catch (error) {
                lastError = error;
                console.error(`Discord RPC connection attempt ${attempt} failed:`, error);

                if (attempt < this.maxRetries) {
                    // Wait before retrying (exponential backoff)
                    await new Promise(resolve => setTimeout(resolve, this.retryDelay * attempt));
                }
            }
        }

        console.error('Failed to connect to Discord RPC after all retries:', lastError);
        this.isConnected = false;
        this.isConnecting = false;
        return false;
    }

    async disconnect(): Promise<void> {
        if (!this.isConnected && !this.client) return;

        try {
            if (this.client) {
                await this.client.destroy();
            }
            this.cleanup();
            console.log('Discord RPC Disconnected');
        } catch (error) {
            console.error('Failed to disconnect from Discord RPC:', error);
            // Force cleanup even on error
            this.cleanup();
        }
    }

    private cleanup(): void {
        if (this.client) {
            // Remove event listeners to prevent memory leak
            if (this.readyHandler) {
                this.client.removeListener('ready', this.readyHandler);
                this.readyHandler = null;
            }
            if (this.disconnectHandler) {
                this.client.removeListener('disconnected', this.disconnectHandler);
                this.disconnectHandler = null;
            }
            this.client = null;
        }
        this.isConnected = false;
        this.isConnecting = false;
    }

    async setActivity(details: {
        state?: string;
        details?: string;
        largeImageKey?: string;
        largeImageText?: string;
        smallImageKey?: string;
        smallImageText?: string;
        startTimestamp?: number | Date;
    }): Promise<void> {
        if (!this.isConnected || !this.client) {
            console.warn('Cannot set activity: Discord RPC not connected');
            return;
        }

        try {
            console.log('Setting Discord Activity:', JSON.stringify(details));
            await this.client.setActivity({
                ...details,
                startTimestamp: details.startTimestamp || this.startTimestamp,
                instance: false,
            });
            console.log('Discord Activity Set Successfully');
        } catch (error) {
            console.error('Failed to set Discord activity:', error);
            // If setting activity fails, connection might be lost
            this.isConnected = false;
            
            // Clean up and attempt reconnect
            if (this.client) {
                this.client.destroy().catch(() => {});
            }
            this.cleanup();
            setTimeout(() => {
                if (!this.isConnected && !this.isConnecting) {
                    console.log('Attempting to reconnect to Discord RPC after failure...');
                    this.connect().catch(err => console.error('Auto-reconnect failed:', err));
                }
            }, this.retryDelay);
        }
    }

    getStatus(): boolean {
        return this.isConnected;
    }

    // Update start timestamp (call this when user starts a new editing session)
    updateStartTimestamp(): void {
        this.startTimestamp = new Date();
    }
}
