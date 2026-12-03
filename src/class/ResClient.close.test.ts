import ResClient from './ResClient.js';
import type ResModel from './ResModel.js';
import type { Mock } from 'vitest';
 

// A WebSocket the test drives by hand: it opens, answers and closes when told to, with no timers, so these tests do
// not depend on how a fake-timer implementation schedules mock-socket's events.
class FakeSocket {
	onopen!: (e: unknown) => void;
	onclose!: (e: unknown) => void;
	onmessage!: (e: { data: string }) => void;
	sent: any[] = [];

	send(json: string): void {
		this.sent.push(JSON.parse(json));
	}

	close(): void {}

	open(): void {
		this.onopen({});
	}

	answer(request: { id: number }, result: unknown): void {
		this.onmessage({ data: JSON.stringify({ id: request.id, result }) });
	}

	// The connection ends without an error event, as when a proxy drops it.
	drop(): void {
		this.onclose({ code: 1006, reason: '' });
	}

	// The latest request with this method: after a reconnect the same socket object is handed out again.
	request(method: string): any {
		return [ ...this.sent ].reverse().find((req: any) => req.method === method);
	}
}

const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

// Connects and opens the socket without answering the version request: settles as the connect promise does.
function opened(client: ResClient, socket: FakeSocket): Promise<void> {
	const promise = client.connect();
	socket.open();
	return flush().then(() => promise);
}

function connected(client: ResClient, socket: FakeSocket): Promise<void> {
	const promise = client.connect();
	socket.open();
	return flush().then(() => {
		socket.answer(socket.request('version'), { protocol: client.supportedProtocol });
		return flush();
	}).then(() => promise);
}

describe("ResClient, when the connection closes", () => {
	let socket: FakeSocket;
	let client: ResClient;
	let onAfterTrace: Mock<(success: boolean, id: number) => void>;

	beforeEach(() => {
		socket = new FakeSocket();
		onAfterTrace = vi.fn();
		client = new ResClient(() => socket as unknown as WebSocket, { onAfterTrace });
	});

	afterEach(() => {
		client.disconnect();
	});

	it("rejects a call in flight, reports it to onAfterTrace and keeps no request", () => {
		let call: Promise<unknown>;
		return connected(client, socket).then(() => {
			call = client.call('service.model', 'set', { foo: 'bar' });
			return flush();
		}).then(() => {
			const request = socket.request('call.service.model.set');
			socket.drop();
			return expect(call).rejects.toMatchObject({ code: 'system.disconnect', rid: 'service.model' }).then(() => {
				expect(onAfterTrace).toHaveBeenCalledWith(false, request.id);
				expect(client.requests).toEqual({});
			});
		});
	});

	it("rejects a get in flight", () => {
		let get: Promise<unknown>;
		return connected(client, socket).then(() => {
			get = client.get('service.model');
			return flush();
		}).then(() => {
			expect(socket.request('subscribe.service.model')).toBeDefined();
			socket.drop();
			return expect(get).rejects.toMatchObject({ code: 'system.disconnect', rid: 'service.model' });
		});
	});

	it("keeps a listened-to model's subscription count at zero when its resubscribe is failed by a close", () => {
		const onChange = () => {};
		return connected(client, socket).then(() => {
			const get = client.get<ResModel>('service.model');
			return flush().then(() => {
				socket.answer(socket.request('subscribe.service.model'), { models: { 'service.model': { foo: 'bar' } } });
				return get;
			});
		}).then(model => {
			model.on('change', onChange);
			// The first close makes the model stale; the client reconnects at once and subscribes to it again.
			socket.drop();
			socket.open();
			return flush();
		}).then(() => {
			socket.answer(socket.request('version'), { protocol: client.supportedProtocol });
			return flush();
		}).then(() => {
			expect(client.cache['service.model'].subscribed).toBe(1);
			// The second close fails that resubscribe while it waits for its response.
			socket.drop();
			return flush();
		}).then(() => {
			expect(client.cache['service.model'].subscribed).toBe(0);
		});
	});

	it("fails every request even when onAfterTrace throws", () => {
		let first: Promise<unknown>;
		let second: Promise<unknown>;
		return connected(client, socket).then(() => {
			first = client.call('service.model', 'one');
			second = client.call('service.model', 'two');
			return flush();
		}).then(() => {
			onAfterTrace.mockImplementation(() => {
				throw new Error('tracing failed');
			});
			socket.drop();
			return Promise.all([
				expect(first).rejects.toMatchObject({ code: 'system.disconnect' }),
				expect(second).rejects.toMatchObject({ code: 'system.disconnect' })
			]);
		});
	});

	it("rejects the connect promise when it closes before the connection is established", () => {
		const promise = opened(client, socket);
		return flush().then(() => {
			expect(socket.request('version')).toBeDefined();
			socket.drop();
			return expect(promise).rejects.toMatchObject({ code: 'system.connectionError' });
		});
	});

	it("still rejects the connect promise with system.disconnect on disconnect()", () => {
		const promise = opened(client, socket);
		return flush().then(() => {
			client.disconnect();
			return expect(promise).rejects.toMatchObject({ code: 'system.disconnect' });
		});
	});
});
