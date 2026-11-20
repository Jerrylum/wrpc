/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConnectionCloseCode } from '../client/index.js';
import { WebSocketConnectionManager } from './connection-manager.js';
import type { WebSocketHandlerOptions } from './websocket-handler.js';
import type { AnyRouter } from './router.js';
import type { WRPCRequest, WRPCResponse } from './messages.js';

// Mock WebSocket
class MockWebSocket {
	readyState = 1; // OPEN
	send = vi.fn();
	close = vi.fn();
}

describe('WebSocketConnectionManager', () => {
	let connectionManager: WebSocketConnectionManager;
	let mockOptions: WebSocketHandlerOptions<AnyRouter>;
	let mockWebSockets: Map<string, MockWebSocket>;

	beforeEach(async () => {
		mockWebSockets = new Map();

		mockOptions = {
			router: {} as AnyRouter,
			loadData: vi.fn().mockResolvedValue({ roomId: null, clients: [] }),
			saveData: vi.fn().mockResolvedValue(undefined),
			destroy: vi.fn().mockResolvedValue(undefined),
			getWebSocket: vi.fn().mockImplementation((clientId: string) => {
				return mockWebSockets.get(clientId) || null;
			}),
			getClientIdByWebSocket: vi.fn().mockImplementation((ws: WebSocket) => {
				for (const [clientId, mockWs] of mockWebSockets.entries()) {
					if (mockWs === (ws as any)) return clientId;
				}
				return null;
			}),
			onError: vi.fn()
		};

		connectionManager = new WebSocketConnectionManager(mockOptions);
		await connectionManager.initialize();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('initialization', () => {
		it('should initialize with empty client list', async () => {
			const clients = connectionManager.getAllClientData();
			expect(clients).toEqual([]);
		});

		it('should load existing data on initialization', async () => {
			const existingData = {
				roomId: null,
				clients: [
					{
						clientId: 'client1',
						deviceName: 'Device1',
						connectedAt: Date.now()
					}
				]
			};

			vi.mocked(mockOptions.loadData).mockResolvedValue(existingData);

			const newManager = new WebSocketConnectionManager(mockOptions);
			await newManager.initialize();

			const clients = newManager.getAllClientData();
			expect(clients).toEqual(existingData.clients);
		});
	});

	describe('connection management', () => {
		it('should add a new connection', async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			const clientData = connectionManager.getClientData('client1');
			expect(clientData).toEqual({
				clientId: 'client1',
				deviceId: 'device1',
				deviceName: 'Test Device',
				connectedAt: expect.any(Number)
			});

			expect(mockOptions.saveData).toHaveBeenCalled();
		});

		it('does not cap how many clients can be added to a room', async () => {
			for (let i = 0; i < 32; i++) {
				const id = `client-${i}`;
				const mockWs = new MockWebSocket();
				mockWebSockets.set(id, mockWs);
				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', id, `device-${i}`, 'Device');
			}
			expect(connectionManager.getConnectedClients()).toHaveLength(32);
		});

		describe('room id handling', () => {
			it('should throw on room id mismatch', async () => {
				const mockWs = new MockWebSocket();
				mockWebSockets.set('client1', mockWs);

				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Device1');

				await expect(
					connectionManager.addConnection(mockWs as unknown as WebSocket, 'room2', 'client2', 'device2', 'Device2')
				).rejects.toThrow('Room ID mismatch');
			});

			it('getRoomId should throw before first connection and return after', async () => {
				const newManager = new WebSocketConnectionManager(mockOptions);
				await newManager.initialize();

				expect(() => newManager.getRoomId()).toThrow('Room ID not set');

				const mockWs = new MockWebSocket();
				mockWebSockets.set('clientA', mockWs);
				await newManager.addConnection(mockWs as unknown as WebSocket, 'abc-room', 'clientA', 'deviceA', 'A');

				expect(newManager.getRoomId()).toBe('abc-room');
			});
		});

		describe('kickClient', () => {
			it('should close socket with the default kick reason and remove client', async () => {
				const mockWs = new MockWebSocket();
				mockWebSockets.set('clientZ', mockWs);
				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'clientZ', 'deviceZ', 'Z');

				await connectionManager.kickClient('clientZ');

				expect(mockWs.close).toHaveBeenCalledWith(ConnectionCloseCode.KICKED, 'Client kicked');
				expect(connectionManager.getClientData('clientZ')).toBeNull();
			});

			it('should close socket with the given reason and remove client', async () => {
				const mockWs = new MockWebSocket();
				mockWebSockets.set('clientZ', mockWs);
				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'clientZ', 'deviceZ', 'Z');

				await connectionManager.kickClient('clientZ', 'Left the room');

				expect(mockWs.close).toHaveBeenCalledWith(ConnectionCloseCode.KICKED, 'Left the room');
				expect(connectionManager.getClientData('clientZ')).toBeNull();
			});
		});

		it('should return error when reconnecting with same client ID', async () => {
			const mockWs1 = new MockWebSocket();
			const mockWs2 = new MockWebSocket();
			mockWebSockets.set('client1', mockWs1);

			// Add initial connection
			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Device1');

			// Add reconnection with same client ID
			mockWebSockets.set('client1', mockWs2);
			await expect(
				connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Device1 Updated')
			).rejects.toThrow('Client already connected');

			const allClients = connectionManager.getAllClientData();
			expect(allClients).toHaveLength(1);
			expect(allClients[0].deviceName).toBe('Device1');
		});

		it('should remove a connection', async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			await connectionManager.removeConnection('client1');

			const clientData = connectionManager.getClientData('client1');
			expect(clientData).toBeNull();

			expect(mockOptions.saveData).toHaveBeenCalledTimes(2); // Once for add, once for remove
		});

		it('should handle removing non-existent connection gracefully', async () => {
			await expect(connectionManager.removeConnection('non-existent')).resolves.not.toThrow();
		});
	});

	describe('client data management', () => {
		beforeEach(async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');
		});

		it('should get client data by ID', () => {
			const clientData = connectionManager.getClientData('client1');
			expect(clientData).toEqual({
				clientId: 'client1',
				deviceId: 'device1',
				deviceName: 'Test Device',
				connectedAt: expect.any(Number)
			});
		});

		it('should return null for non-existent client', () => {
			const clientData = connectionManager.getClientData('non-existent');
			expect(clientData).toBeNull();
		});

		it('should get all client data', () => {
			const allClients = connectionManager.getAllClientData();
			expect(allClients).toHaveLength(1);
			expect(allClients[0].clientId).toBe('client1');
		});

		it('should check if client is connected', () => {
			expect(connectionManager.isClientConnected('client1')).toBe(true);
			expect(connectionManager.isClientConnected('non-existent')).toBe(false);
		});

		it('should get connected clients list', () => {
			const connectedClients = connectionManager.getConnectedClients();
			expect(connectedClients).toEqual(['client1']);
		});

		it('should filter out clients without active WebSocket connections', async () => {
			// Add another client but don't add WebSocket
			const mockWs2 = new MockWebSocket();
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device2', 'Device2');

			// Remove WebSocket for client2 (simulating disconnection)
			mockWebSockets.delete('client2');

			const connectedClients = connectionManager.getConnectedClients();
			expect(connectedClients).toEqual(['client1']);
		});
	});

	describe('sendToClient', () => {
		let mockWs: MockWebSocket;
		let testRequest: WRPCRequest;

		beforeEach(async () => {
			mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			testRequest = {
				kind: 'request',
				id: 'test-request-id',
				type: 'query',
				path: 'test.procedure',
				input: 'test input'
			};
		});

		it('should send request to specific client', async () => {
			const responsePromise = connectionManager.sendToClient('client1', testRequest);

			// Simulate client response
			const response: WRPCResponse = {
				kind: 'response',
				id: 'test-request-id',
				result: { type: 'data', data: 'test result' }
			};

			connectionManager.handleResponse(response, 'client1');

			const result = await responsePromise;
			expect(result).toBe(response);
			expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify(testRequest));
		});

		it('should throw error for non-existent client', async () => {
			await expect(connectionManager.sendToClient('non-existent', testRequest)).rejects.toThrow('Client non-existent is not connected');
		});

		it('should throw error if WebSocket not found', async () => {
			// Remove WebSocket but keep client data
			mockWebSockets.delete('client1');

			await expect(connectionManager.sendToClient('client1', testRequest)).rejects.toThrow('Client client1 WebSocket not found');
		});

		it('should handle timeout', async () => {
			vi.useFakeTimers();

			const responsePromise = connectionManager.sendToClient('client1', testRequest);

			// Fast-forward time to trigger timeout
			vi.advanceTimersByTime(31000);

			await expect(responsePromise).rejects.toThrow('Request test-request-id to client client1 timed out');

			vi.useRealTimers();
		});

		it('should handle error responses', async () => {
			const responsePromise = connectionManager.sendToClient('client1', testRequest);

			// Simulate error response
			const errorResponse: WRPCResponse = {
				kind: 'response',
				id: 'test-request-id',
				result: {
					type: 'error',
					error: {
						message: 'Test error',
						code: 'TEST_ERROR'
					}
				}
			};

			connectionManager.handleResponse(errorResponse, 'client1');

			await expect(responsePromise).rejects.toThrow('Test error');
		});
	});

	describe('broadcast', () => {
		let testRequest: WRPCRequest;

		beforeEach(async () => {
			// Add multiple clients
			for (let i = 1; i <= 3; i++) {
				const mockWs = new MockWebSocket();
				mockWebSockets.set(`client${i}`, mockWs);

				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', `client${i}`, `device${i}`, `Device${i}`);
			}

			testRequest = {
				kind: 'request',
				id: 'broadcast-request',
				type: 'mutation',
				path: 'notify.all',
				input: 'broadcast message'
			};
		});

		it('should broadcast to all connected clients', async () => {
			const broadcastPromise = connectionManager.broadcast(testRequest);

			// Simulate responses from all clients
			for (let i = 1; i <= 3; i++) {
				const response: WRPCResponse = {
					kind: 'response',
					id: `broadcast-request-client${i}`,
					result: { type: 'data', data: `response from client ${i}` }
				};
				connectionManager.handleResponse(response, `client${i}`);
			}

			const results = await broadcastPromise;
			expect(results).toHaveLength(3);

			// Check that each client received a unique request ID
			for (let i = 1; i <= 3; i++) {
				const mockWs = mockWebSockets.get(`client${i}`);
				expect(mockWs!.send).toHaveBeenCalledWith(
					JSON.stringify({
						...testRequest,
						id: `broadcast-request-client${i}`
					})
				);
			}
		});

		it('should return empty array when no clients connected', async () => {
			// Remove all clients
			await connectionManager.removeConnection('client1');
			await connectionManager.removeConnection('client2');
			await connectionManager.removeConnection('client3');

			const results = await connectionManager.broadcast(testRequest);
			expect(results).toEqual([]);
		});

		it('should handle partial failures in broadcast', async () => {
			// Remove WebSocket for client2 to simulate failure
			mockWebSockets.delete('client2');

			const broadcastPromise = connectionManager.broadcast(testRequest);

			// Respond for successful clients
			for (const clientId of ['client1', 'client3']) {
				const response: WRPCResponse = {
					kind: 'response',
					id: `broadcast-request-${clientId}`,
					result: { type: 'data', data: `response from ${clientId}` }
				};
				connectionManager.handleResponse(response, clientId);
			}

			const results = await broadcastPromise;
			expect(results).toHaveLength(2);

			// Only client1 and client3 should have responses since client2 was disconnected
			const client1Response = results.find((r) => r.id === 'broadcast-request-client1');
			const client3Response = results.find((r) => r.id === 'broadcast-request-client3');
			expect(client1Response?.result.type).toBe('data');
			expect(client3Response?.result.type).toBe('data');
		});
	});

	describe('sendNotification', () => {
		const testNotification = {
			kind: 'notification' as const,
			path: 'onUpdate',
			input: { value: 42 }
		};

		beforeEach(async () => {
			for (let i = 1; i <= 3; i++) {
				const mockWs = new MockWebSocket();
				mockWebSockets.set(`client${i}`, mockWs);
				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', `client${i}`, `device${i}`, `Device${i}`);
			}
		});

		it('should send notification to a connected client without tracking pending requests', () => {
			connectionManager.sendNotification('client1', testNotification);

			const mockWs = mockWebSockets.get('client1')!;
			expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify(testNotification));
		});

		it('should silently skip disconnected clients', () => {
			expect(() => connectionManager.sendNotification('non-existent', testNotification)).not.toThrow();
		});

		it('should silently skip clients without an active WebSocket', async () => {
			mockWebSockets.delete('client2');

			expect(() => connectionManager.sendNotification('client2', testNotification)).not.toThrow();
		});
	});

	describe('broadcastNotification', () => {
		const testNotification = {
			kind: 'notification' as const,
			path: 'onUpdate',
			input: 'broadcast message'
		};

		beforeEach(async () => {
			for (let i = 1; i <= 3; i++) {
				const mockWs = new MockWebSocket();
				mockWebSockets.set(`client${i}`, mockWs);
				await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', `client${i}`, `device${i}`, `Device${i}`);
			}
		});

		it('should broadcast notifications to all connected clients', () => {
			connectionManager.broadcastNotification(testNotification);

			for (const clientId of ['client1', 'client2', 'client3']) {
				const mockWs = mockWebSockets.get(clientId)!;
				expect(mockWs.send).toHaveBeenCalledWith(JSON.stringify(testNotification));
			}
		});

		it('should skip disconnected clients during broadcast', async () => {
			mockWebSockets.delete('client2');

			connectionManager.broadcastNotification(testNotification);

			expect(mockWebSockets.get('client1')!.send).toHaveBeenCalled();
			expect(mockWebSockets.get('client3')!.send).toHaveBeenCalled();
		});
	});

	describe('handleResponse', () => {
		it('should handle response for unknown request gracefully', () => {
			const response: WRPCResponse = {
				kind: 'response',
				id: 'unknown-request',
				result: { type: 'data', data: 'test' }
			};

			expect(() => {
				connectionManager.handleResponse(response, 'client1');
			}).not.toThrow();
		});

		it('should clean up pending requests when client disconnects', async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			// Start a request
			const testRequest: WRPCRequest = {
				kind: 'request',
				id: 'test-request',
				type: 'query',
				path: 'test',
				input: null
			};

			const requestPromise = connectionManager.sendToClient('client1', testRequest);

			// Remove connection (simulating disconnect)
			await connectionManager.removeConnection('client1');

			// The request should be rejected
			await expect(requestPromise).rejects.toThrow('Client client1 disconnected');
		});
	});

	describe('device management', () => {
		it('should check if device is connected when no clients from device exist', () => {
			expect(connectionManager.isDeviceConnected('device1')).toBe(false);
		});

		it('should check if device is connected when one client from device is connected', async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);

			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			expect(connectionManager.isDeviceConnected('device1')).toBe(true);
		});

		it('should check if device is connected when multiple clients from same device are connected', async () => {
			// Add first client from device1
			const mockWs1 = new MockWebSocket();
			mockWebSockets.set('client1', mockWs1);
			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');

			// Add second client from device1
			const mockWs2 = new MockWebSocket();
			mockWebSockets.set('client2', mockWs2);
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device1', 'Test Device');

			expect(connectionManager.isDeviceConnected('device1')).toBe(true);

			// Both clients should be in client data
			const allClients = connectionManager.getAllClientData();
			expect(allClients).toHaveLength(2);
			expect(allClients.every((c) => c.deviceId === 'device1')).toBe(true);
		});

		it('should return false when device has no connected clients (all disconnected)', async () => {
			// Add two clients from device1
			const mockWs1 = new MockWebSocket();
			const mockWs2 = new MockWebSocket();
			mockWebSockets.set('client1', mockWs1);
			mockWebSockets.set('client2', mockWs2);

			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device1', 'Test Device');

			// Remove both WebSocket connections (simulating disconnection)
			mockWebSockets.delete('client1');
			mockWebSockets.delete('client2');

			expect(connectionManager.isDeviceConnected('device1')).toBe(false);
		});

		it('should return true when device has at least one connected client', async () => {
			// Add two clients from device1
			const mockWs1 = new MockWebSocket();
			const mockWs2 = new MockWebSocket();
			mockWebSockets.set('client1', mockWs1);
			mockWebSockets.set('client2', mockWs2);

			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Test Device');
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device1', 'Test Device');

			// Remove one WebSocket connection (simulating partial disconnection)
			mockWebSockets.delete('client1');

			expect(connectionManager.isDeviceConnected('device1')).toBe(true);
		});

		it('should handle multiple devices correctly', async () => {
			// Add clients from different devices
			const mockWs1 = new MockWebSocket();
			const mockWs2 = new MockWebSocket();
			const mockWs3 = new MockWebSocket();

			mockWebSockets.set('client1', mockWs1);
			mockWebSockets.set('client2', mockWs2);
			mockWebSockets.set('client3', mockWs3);

			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Device 1');
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device2', 'Device 2');
			await connectionManager.addConnection(mockWs3 as unknown as WebSocket, 'room1', 'client3', 'device1', 'Device 1');

			expect(connectionManager.isDeviceConnected('device1')).toBe(true);
			expect(connectionManager.isDeviceConnected('device2')).toBe(true);
			expect(connectionManager.isDeviceConnected('device3')).toBe(false);

			// Disconnect device2's only client
			mockWebSockets.delete('client2');

			expect(connectionManager.isDeviceConnected('device1')).toBe(true); // Still has client1 and client3
			expect(connectionManager.isDeviceConnected('device2')).toBe(false); // No connected clients
		});

		it('should allow same deviceId with different deviceName', async () => {
			// This tests the scenario where a device updates its name
			const mockWs1 = new MockWebSocket();
			const mockWs2 = new MockWebSocket();

			mockWebSockets.set('client1', mockWs1);
			mockWebSockets.set('client2', mockWs2);

			await connectionManager.addConnection(mockWs1 as unknown as WebSocket, 'room1', 'client1', 'device1', 'Old Device Name');
			await connectionManager.addConnection(mockWs2 as unknown as WebSocket, 'room1', 'client2', 'device1', 'New Device Name');

			const allClients = connectionManager.getAllClientData();
			expect(allClients).toHaveLength(2);
			expect(allClients[0].deviceId).toBe('device1');
			expect(allClients[1].deviceId).toBe('device1');
			expect(allClients[0].deviceName).toBe('Old Device Name');
			expect(allClients[1].deviceName).toBe('New Device Name');
		});
	});

	describe('destroy', () => {
		it('should destroy all data', async () => {
			await connectionManager.destroy();

			expect(mockOptions.destroy).toHaveBeenCalled();
			expect(connectionManager.getAllClientData()).toEqual([]);
		});

		it('is not running after destroy', async () => {
			expect(connectionManager.isRunning()).toBe(true);
			await connectionManager.destroy();
			expect(connectionManager.isRunning()).toBe(false);
		});

		it('refuses a new connection after destroy', async () => {
			const mockWs = new MockWebSocket();
			mockWebSockets.set('client1', mockWs);
			await connectionManager.addConnection(mockWs as unknown as WebSocket, 'room1', 'client1', 'device1', 'Device 1');

			await connectionManager.destroy();

			const nextWs = new MockWebSocket();
			mockWebSockets.set('client2', nextWs);
			await connectionManager.addConnection(nextWs as unknown as WebSocket, 'room2', 'client2', 'device2', 'Device 2');

			expect(nextWs.close).toHaveBeenCalled();
			expect(connectionManager.getAllClientData()).toEqual([]);
		});
	});
});
