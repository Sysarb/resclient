import ResClient from './ResClient.js';

// A WebSocket the test drives by hand: it opens, answers and closes when told to, with no timers, so these tests do
// not depend on how a fake-timer implementation schedules mock-socket's events.
class FakeSocket {
	constructor() {
		this.sent = [];
	}

	send(json) {
		this.sent.push(JSON.parse(json));
	}

	close() {}

	open() {
		this.onopen({});
	}

	answer(request, result) {
		this.onmessage({ data: JSON.stringify({ id: request.id, result }) });
	}

	// The connection ends without an error event, as when a proxy drops it.
	drop() {
		this.onclose({ code: 1006, reason: '' });
	}

	// The latest request with this method: after a reconnect the same socket object is handed out again.
	request(method) {
		return this.sent.slice().reverse().find(req => req.method === method);
	}
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function connected(client, socket) {
	let promise = client.connect();
	socket.open();
	return flush().then(() => {
		socket.answer(socket.request('version'), { protocol: '1.2.1' });
		return flush();
	}).then(() => promise);
}

describe("ResClient, when the connection closes", () => {
	let socket;
	let client;
	let onAfterTrace;

	beforeEach(() => {
		socket = new FakeSocket();
		onAfterTrace = jest.fn();
		client = new ResClient(() => socket, { onAfterTrace });
	});

	afterEach(() => {
		client.disconnect();
	});

	it("rejects a call in flight", () => {
		let call;
		return connected(client, socket).then(() => {
			call = client.call('service.model', 'set', { foo: 'bar' });
			return flush();
		}).then(() => {
			expect(socket.request('call.service.model.set')).toBeDefined();
			socket.drop();
			return expect(call).rejects.toMatchObject({ code: 'system.disconnect', rid: 'service.model' });
		});
	});

	it("reports the failed request to onAfterTrace", () => {
		let request;
		return connected(client, socket).then(() => {
			client.call('service.model', 'set').catch(() => {});
			return flush();
		}).then(() => {
			request = socket.request('call.service.model.set');
			onAfterTrace.mockClear();
			socket.drop();
			return flush();
		}).then(() => {
			expect(onAfterTrace).toHaveBeenCalledWith(false, request.id);
		});
	});

	it("keeps no request it has failed", () => {
		return connected(client, socket).then(() => {
			client.call('service.model', 'set').catch(() => {});
			return flush();
		}).then(() => {
			socket.drop();
			return flush();
		}).then(() => {
			expect(client.requests).toEqual({});
		});
	});

	it("rejects a get in flight", () => {
		let get;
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
			let get = client.get('service.model');
			return flush().then(() => {
				socket.answer(socket.request('subscribe.service.model'), { models: { 'service.model': { foo: 'bar' }}});
				return get;
			});
		}).then(model => {
			model.on('change', onChange);
			// The first close makes the model stale; the client reconnects at once and subscribes to it again.
			socket.drop();
			socket.open();
			return flush();
		}).then(() => {
			socket.answer(socket.request('version'), { protocol: '1.2.1' });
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
		let first;
		let second;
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
		let promise = client.connect();
		socket.open();
		return flush().then(() => {
			expect(socket.request('version')).toBeDefined();
			socket.drop();
			return expect(promise).rejects.toMatchObject({ code: 'system.connectionError' });
		});
	});

	it("still rejects the connect promise with system.disconnect on disconnect()", () => {
		let promise = client.connect();
		socket.open();
		return flush().then(() => {
			client.disconnect();
			return expect(promise).rejects.toMatchObject({ code: 'system.disconnect' });
		});
	});
});
