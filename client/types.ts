import type { WRPCRequest, WRPCNotification } from '../server/messages.js';
import type { AnyRouter } from '../server/router.js';
import type { InferRouterContext, RouterProxy } from '../server/types.js';
import type { ConnectionState } from './websocket-client.js';

/**
 * Client-specific types for WRPC
 */

export type WRPCClient<TRouter extends AnyRouter> = RouterProxy<TRouter>;

export interface ClientOptions<TRouter extends AnyRouter> {
	wsUrl: string;
	roomId: string;
	clientId: string;
	deviceId: string;
	deviceName?: string;
	onContext: (message: WRPCRequest | WRPCNotification) => Promise<InferRouterContext<TRouter>>;
	onOpen: () => void;
	onClosed: (code: number, reason: string) => void;
	onConnectionStateChange: (state: ConnectionState) => void;
}

export interface PendingRequest {
	resolve: (value: unknown) => void;
	reject: (error: Error) => void;
}
