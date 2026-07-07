import type { AnyRouter, RouterProxy, Session } from '../server/index.js';
import type { WebsocketClient } from './websocket-client.js';

/**
 * Create a session instance
 */
export function createClientSideSession<TServerRouter extends AnyRouter, TClientRouter extends AnyRouter>(
	wsClient: WebsocketClient<TClientRouter>,
	roomId: string,
	clientId: string,
	deviceId: string,
	deviceName: string
): Session<TServerRouter> {
	/**
	 * Create a client proxy that can call procedures on the client
	 */
	function createServerProxy(pathParts: string[] = []) {
		return new Proxy({} as RouterProxy<TServerRouter>, {
			get(_target, prop: string) {
				if (prop === 'query') {
					return (input: unknown) => wsClient.query(pathParts.join('.'), input);
				}
				if (prop === 'mutation') {
					return (input: unknown) => wsClient.mutation(pathParts.join('.'), input);
				}
				if (prop === 'notify') {
					return (input: unknown) => wsClient.notify(pathParts.join('.'), input);
				}
				return createServerProxy([...pathParts, prop]);
			}
		});
	}

	return {
		getClient: (clientId: string) => {
			throw new Error('getClient() cannot be called from client-side session. Clients cannot call other clients directly.');
		},
		broadcast: () => {
			throw new Error('broadcast() cannot be called from client-side session. Clients cannot broadcast to other clients.');
		},
		getServer: () => createServerProxy(),
		roomId,
		currentClient: {
			clientId,
			deviceId,
			deviceName
		}
	};
}
