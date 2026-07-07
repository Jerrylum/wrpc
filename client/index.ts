// WRPC Client exports
export { createWRPCClient } from './client-factory.js';
export { WebsocketClient, type ConnectionState, ConnectionCloseCode } from './websocket-client.js';
export { WRPCClientManager, createClientManager } from './client-manager.js';
export type { WRPCClient, ClientOptions, PendingRequest } from './types.js';

// Re-export server types and utilities that clients need
export { type WRPCRootObject, initWRPC } from '../server/initWRPC.js';
export {
	type ProcedureType,
	type QueryProcedure,
	type MutationProcedure,
	type AnyQueryProcedure,
	type AnyMutationProcedure,
	type AnyProcedure
} from '../server/procedure.js';
export { type RootTypes, type RootConfig, type CreateRootTypes, type AnyRootTypes } from '../server/root-config.js';
export {
	type RouterRecord,
	type DecorateRouterRecord,
	type RouterDef,
	type Router,
	type BuiltRouter,
	type AnyRouter,
	type RouterBuilder,
	type CreateRouterOptions,
	type DecorateCreateRouterOptions
} from '../server/router.js';
export { type Session } from '../server/session.js';
export { type RouterProxy, type Network } from '../server/types.js';
