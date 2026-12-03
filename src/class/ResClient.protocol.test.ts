import ResClient, { isResError } from './ResClient.js';
import type { ResClientOptions } from './ResClient.js';
import ResModel from './ResModel.js';
import ResCollection from './ResCollection.js';
import ResError from './ResError.js';
import { EventBus } from './EventBus.js';
 

/**
 * Minimal in-memory WebSocket, letting each test drive the RES protocol
 * message by message, without timers.
 */
class FakeWebSocket {
	onopen: ((e: unknown) => void) | null = null;
	onclose: ((e: unknown) => void) | null = null;
	onerror: ((e: unknown) => void) | null = null;
	onmessage: ((e: { data: string }) => void) | null = null;
	sent: any[] = [];
	closed = false;

	send(json: string): void {
		this.sent.push(JSON.parse(json));
	}

	close(): void {
		this.closed = true;
	}

	/** Takes the next request sent by the client. */
	next(): any {
		const req = this.sent.shift();
		expect(req).toBeDefined();
		return req;
	}

	respond(req: { id: number }, result: unknown): void {
		this.onmessage!({ data: JSON.stringify({ id: req.id, result }) });
	}

	respondError(req: { id: number }, code: string, message: string, data?: unknown): void {
		this.onmessage!({ data: JSON.stringify({ id: req.id, error: { code, message, data } }) });
	}

	event(event: string, data?: unknown): void {
		this.onmessage!({ data: JSON.stringify({ event, data }) });
	}
}

// Lets pending promise callbacks and event bus handlers run.
const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe("ResClient protocol", () => {

	let socket: FakeWebSocket;
	let sockets: FakeWebSocket[];
	let eventBus: EventBus;
	let client: ResClient;

	function createClient(opt?: ResClientOptions): ResClient {
		return new ResClient(() => {
			socket = new FakeWebSocket();
			sockets.push(socket);
			return socket as unknown as WebSocket;
		}, { eventBus, ...opt });
	}

	/** Connects the client, answering the version request with the given protocol. */
	async function connect(protocol: string | null = '1.2.1'): Promise<void> {
		const promise = client.connect();
		socket.onopen!({});
		const req = socket.next();
		expect(req.method).toBe('version');
		expect(req.params).toEqual({ protocol: '1.2.1' });
		if (protocol) {
			socket.respond(req, { protocol });
		} else {
			socket.respondError(req, 'system.invalidRequest', "Invalid request");
		}
		await promise;
	}

	/** Gets a resource, answering the subscribe request with the given resources. */
	async function getResource<T = any>(rid: string, resources: unknown): Promise<T> {
		const promise = client.get(rid);
		const req = socket.next();
		expect(req.method).toBe('subscribe.' + rid);
		socket.respond(req, resources);
		return await promise as T;
	}

	beforeEach(() => {
		sockets = [];
		eventBus = new EventBus();
		client = createClient();
	});

	afterEach(() => {
		// Rejects requests left unanswered by a test, which those tests catch.
		client.disconnect();
	});

	describe("constructor", () => {

		it("has no host URL when using a WebSocket factory", () => {
			expect(client.getHostUrl()).toBe(null);
		});

		it("keeps absolute WebSocket URLs", () => {
			expect(new ResClient('wss://api.example.com/ws').getHostUrl()).toBe('wss://api.example.com/ws');
		});

		it("resolves relative paths against the document location", () => {
			expect(new ResClient('/ws').getHostUrl()).toBe(location.href.replace(/^http/, 'ws').replace(/\/[^/]*$/, '/ws'));
		});

		it("applies default options", () => {
			const c = new ResClient(() => new FakeWebSocket() as unknown as WebSocket);
			expect(c.namespace).toBe('resclient');
			expect(c.reconnectDelay).toBe(3000);
			expect(c.subscribeStaleDelay).toBe(2000);
			expect(c.subscribeRetryDelay).toBe(10000);
			expect(c.unsubscribeDelay).toBe(5000);
			expect(c.debug).toBe(false);
			expect(c.onConnect).toBe(null);
			expect(c.onBeforeTrace).toBe(null);
			expect(c.onAfterTrace).toBe(null);
		});

		it("applies given options", () => {
			const onConnect = vi.fn();
			const c = createClient({ namespace: 'custom', reconnectDelay: 1, unsubscribeDelay: 2, debug: true, onConnect });
			expect(c.namespace).toBe('custom');
			expect(c.reconnectDelay).toBe(1);
			expect(c.unsubscribeDelay).toBe(2);
			expect(c.debug).toBe(true);
			expect(c.onConnect).toBe(onConnect);
			expect(c.eventBus).toBe(eventBus);
		});

		it("rejects options of the wrong type", () => {
			expect(() => createClient({ reconnectDelay: "soon" as unknown as number })).toThrow("Not a number format");
		});
	});

	describe("connect", () => {

		it("returns the same promise while connecting", () => {
			const p1 = client.connect();
			const p2 = client.connect();
			expect(p1).toBe(p2);
			expect(sockets.length).toBe(1);
		});

		it("negotiates the protocol version", async () => {
			await connect('1.2.0');
			expect(client.connected).toBe(true);
			expect(client.protocol).toBe(1002000);
		});

		it("falls back to the legacy protocol when the gateway doesn't support version requests", async () => {
			await connect(null);
			expect(client.protocol).toBe(1001001);
		});

		it("emits a connect event", async () => {
			const cb = vi.fn();
			client.on('connect', cb);
			await connect();
			await tick();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb.mock.calls[0][1]).toBe(client);
		});

		it("rejects and emits connectError on a connection error", async () => {
			const cb = vi.fn();
			client.on('connectError', cb);
			const promise = client.connect();
			socket.onerror!({ type: 'error' });
			await expect(promise).rejects.toEqual({ code: 'system.connectionError', message: "Connection error", data: { type: 'error' } });
			await tick();
			expect(cb).toHaveBeenCalledTimes(1);
		});

		it("calls onConnect before resolving, sending its requests right away", async () => {
			client.setOnConnect(c => c.authenticate('auth', 'login', { token: "abc" }));
			const resolved = vi.fn();
			const promise = client.connect().then(resolved);
			socket.onopen!({});
			socket.respond(socket.next(), { protocol: '1.2.1' });
			await tick();

			const req = socket.next();
			expect(req.method).toBe('auth.auth.login');
			expect(req.params).toEqual({ token: "abc" });
			expect(resolved).not.toHaveBeenCalled();

			socket.respond(req, { payload: null });
			await promise;
			expect(resolved).toHaveBeenCalledTimes(1);
		});

		it("queues requests made while connecting until connected", async () => {
			const promise = client.call('service.model', 'test');
			socket.onopen!({});
			socket.respond(socket.next(), { protocol: '1.2.1' });
			await tick();
			const req = socket.next();
			expect(req.method).toBe('call.service.model.test');
			socket.respond(req, { payload: "ok" });
			await expect(promise).resolves.toBe("ok");
		});

		it("rejects requests with a ResError when the connection fails", async () => {
			const promise = client.call('service.model', 'test', { foo: 1 });
			socket.onerror!({});
			const err: any = await promise.catch((e: unknown) => e);
			expect(isResError(err)).toBe(true);
			expect(err.rid).toBe('service.model');
			expect(err.method).toBe('call.service.model.test');
			expect(err.code).toBe('system.connectionError');
		});
	});

	describe("disconnect", () => {

		it("closes the socket and emits a disconnect event", async () => {
			const cb = vi.fn();
			client.on('disconnect', cb);
			await connect();
			client.disconnect();
			expect(socket.closed).toBe(true);
			expect(client.connected).toBe(false);
			await tick();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb.mock.calls[0][0]).toEqual({ code: 'system.disconnect', message: "Disconnect called" });
		});

		it("rejects a pending connect", async () => {
			const promise = client.connect();
			client.disconnect();
			await expect(promise).rejects.toEqual({ code: 'system.disconnect', message: "Disconnect called" });
		});
	});

	describe("call", () => {

		beforeEach(() => connect());

		it("sends the method and params, resolving to the payload", async () => {
			const promise = client.call('service.model', 'test', { foo: "bar" });
			const req = socket.next();
			expect(req.method).toBe('call.service.model.test');
			expect(req.params).toEqual({ foo: "bar" });
			socket.respond(req, { payload: { result: 42 } });
			await expect(promise).resolves.toEqual({ result: 42 });
		});

		it("omits params when not given", () => {
			client.call('service.model', 'test').catch(() => {});
			expect('params' in socket.next()).toBe(false);
		});

		it("resolves to the resource when the response is a resource", async () => {
			const promise = client.call('service.collection', 'new', { name: "Foo" });
			socket.respond(socket.next(), {
				rid: 'service.model.1',
				models: { 'service.model.1': { name: "Foo" } }
			});
			const model = await promise as ResModel & { name: string };
			expect(model).toBeInstanceOf(ResModel);
			expect(model.getResourceId()).toBe('service.model.1');
			expect(model.name).toBe("Foo");
		});

		it("rejects with a ResError on an error response, and emits an error event", async () => {
			const cb = vi.fn();
			client.on('error', cb);
			const promise = client.call('service.model', 'test', { foo: "bar" });
			socket.respondError(socket.next(), 'system.accessDenied', "Access denied", { reason: "x" });

			const err: any = await promise.catch((e: unknown) => e);
			expect(err).toBeInstanceOf(ResError);
			expect(err.rid).toBe('service.model');
			expect(err.method).toBe('call.service.model.test');
			expect(err.params).toEqual({ foo: "bar" });
			expect(err.code).toBe('system.accessDenied');
			expect(err.message).toBe("Access denied");
			expect(err.data).toEqual({ reason: "x" });

			await tick();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb.mock.calls[0][0]).toBe(err);
		});

		it("throws on an empty resource ID", () => {
			expect(() => client.call('', 'test')).toThrow("Invalid resource ID");
		});

		it("throws on an empty method", () => {
			expect(() => client.call('service.model', '')).toThrow("Invalid method");
		});

		it("resolves to the raw result with the legacy protocol", async () => {
			client.disconnect();
			client = createClient();
			await connect(null);
			const promise = client.call('service.model', 'test');
			socket.respond(socket.next(), { foo: "bar" });
			await expect(promise).resolves.toEqual({ foo: "bar" });
		});
	});

	describe("authenticate", () => {

		beforeEach(() => connect());

		it("sends an auth request", async () => {
			const promise = client.authenticate('service.auth', 'login', { user: "a" });
			const req = socket.next();
			expect(req.method).toBe('auth.service.auth.login');
			expect(req.params).toEqual({ user: "a" });
			socket.respond(req, { payload: { ok: true } });
			await expect(promise).resolves.toEqual({ ok: true });
		});

		it("extracts the resource ID for auth errors", async () => {
			const promise = client.authenticate('service.auth', 'login');
			socket.respondError(socket.next(), 'system.invalidParams', "Invalid params");
			const err: any = await promise.catch((e: unknown) => e);
			expect(err.rid).toBe('service.auth');
			expect(err.getResourceId()).toBe('service.auth');
		});
	});

	describe("create", () => {

		beforeEach(() => connect());

		it("sends a new request, resolving to the created resource", async () => {
			const promise = client.create('service.models', { name: "New" });
			const req = socket.next();
			expect(req.method).toBe('new.service.models');
			expect(req.params).toEqual({ name: "New" });
			socket.respond(req, { rid: 'service.model.2', models: { 'service.model.2': { name: "New" } } });
			const model = await promise;
			expect(model.getResourceId()).toBe('service.model.2');
		});
	});

	describe("setModel", () => {

		beforeEach(() => connect());

		it("sends a set call, replacing undefined values with delete actions", async () => {
			const props = { foo: "bar", gone: undefined };
			const promise = client.setModel('service.model', props);
			const req = socket.next();
			expect(req.method).toBe('call.service.model.set');
			expect(req.params).toEqual({ foo: "bar", gone: { action: 'delete' } });
			expect(props).toEqual({ foo: "bar", gone: undefined });
			socket.respond(req, null);
			await promise;
		});

		it("is called by ResModel.set", async () => {
			const model = await getResource<ResModel>('service.model', { models: { 'service.model': { foo: "bar" } } });
			model.set({ foo: undefined }).catch(() => {});
			const req = socket.next();
			expect(req.method).toBe('call.service.model.set');
			expect(req.params).toEqual({ foo: { action: 'delete' } });
		});
	});

	describe("get", () => {

		beforeEach(() => connect());

		it("shares a single subscribe request between concurrent gets", async () => {
			const p1 = client.get('service.model');
			const p2 = client.get('service.model');
			expect(socket.sent.length).toBe(1);
			socket.respond(socket.next(), { models: { 'service.model': { foo: "bar" } } });
			const [ m1, m2 ] = await Promise.all([ p1, p2 ]);
			expect(m1).toBe(m2);
		});

		it("resolves to a ResError for error resources", async () => {
			const err = await getResource('service.missing', {
				errors: { 'service.missing': { code: 'system.notFound', message: "Not found" } }
			});
			expect(isResError(err)).toBe(true);
			expect(err.code).toBe('system.notFound');
			expect(err.rid).toBe('service.missing');
		});

		it("resolves collection items that are error resources to ResError", async () => {
			const collection = await getResource<ResCollection>('service.collection', {
				collections: { 'service.collection': [ { rid: 'service.item.1' } ] },
				errors: { 'service.item.1': { code: 'system.accessDenied', message: "Access denied" } }
			});
			const item = collection.atIndex(0);
			expect(isResError(item)).toBe(true);
			expect((item as ResError).code).toBe('system.accessDenied');
		});

		it("rejects with a ResError on a subscribe error", async () => {
			const promise = client.get('service.model');
			socket.respondError(socket.next(), 'system.notFound', "Not found");
			const err: any = await promise.catch((e: unknown) => e);
			expect(isResError(err)).toBe(true);
			expect(err.rid).toBe('service.model');
			expect(client.cache['service.model']).toBe(undefined);
		});

		it("uses a registered model type until unregistered", async () => {
			class CustomModel extends ResModel {}
			const factory = (api: ResClient, rid: string) => new CustomModel(api, rid);
			client.registerModelType('service.custom.*', factory);

			const m1 = await getResource('service.custom.1', { models: { 'service.custom.1': {} } });
			expect(m1).toBeInstanceOf(CustomModel);

			expect(client.unregisterModelType('service.custom.*')).toBe(factory);
			expect(client.unregisterModelType('service.custom.*')).toBe(undefined);

			const m2 = await getResource('service.custom.2', { models: { 'service.custom.2': {} } });
			expect(m2).not.toBeInstanceOf(CustomModel);
		});

		it("uses a registered collection type until unregistered", async () => {
			class CustomCollection extends ResCollection {}
			const factory = (api: ResClient, rid: string) => new CustomCollection(api, rid);
			client.registerCollectionType('service.list.>', factory);

			const c1 = await getResource('service.list.a.b', { collections: { 'service.list.a.b': [] } });
			expect(c1).toBeInstanceOf(CustomCollection);

			expect(client.unregisterCollectionType('service.list.>')).toBe(factory);

			const c2 = await getResource('service.list.c', { collections: { 'service.list.c': [] } });
			expect(c2).not.toBeInstanceOf(CustomCollection);
		});
	});

	describe("events", () => {

		beforeEach(() => connect());

		it("deletes a model property on a delete action", async () => {
			const model = await getResource<ResModel & { foo?: string, int?: number }>('service.model', {
				models: { 'service.model': { foo: "bar", int: 42 } }
			});
			const cb = vi.fn();
			model.on('change', cb);
			socket.event('service.model.change', { values: { foo: { action: 'delete' } } });
			expect(model.foo).toBe(undefined);
			expect('foo' in model.props).toBe(false);
			expect(model.int).toBe(42);
			await tick();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb.mock.calls[0][0]).toEqual({ foo: "bar" });
			expect(cb.mock.calls[0][1]).toBe(model);
		});

		it("emits custom events with their data", async () => {
			const model = await getResource<ResModel>('service.model', { models: { 'service.model': {} } });
			const cb = vi.fn();
			model.on('custom', cb);
			socket.event('service.model.custom', { foo: 42 });
			await tick();
			expect(cb).toHaveBeenCalledWith({ foo: 42 }, model, 'resclient.resource.service.model.custom', null);
		});

		it("adds and removes collection items", async () => {
			const collection = await getResource<ResCollection>('service.collection', {
				collections: { 'service.collection': [ "a", "c" ] }
			});
			const onAdd = vi.fn(), onRemove = vi.fn();
			collection.on('add', onAdd);
			collection.on('remove', onRemove);

			socket.event('service.collection.add', { value: "b", idx: 1 });
			expect(collection.toArray()).toEqual([ "a", "b", "c" ]);

			socket.event('service.collection.remove', { idx: 0 });
			expect(collection.toArray()).toEqual([ "b", "c" ]);

			await tick();
			expect(onAdd.mock.calls[0][0]).toEqual({ item: "b", idx: 1 });
			expect(onRemove.mock.calls[0][0]).toEqual({ item: "a", idx: 0 });
		});

		it("throws on events for resources not in cache", () => {
			expect(() => socket.event('service.unknown.change', { values: {} })).toThrow("Resource not found in cache");
		});

		it("throws on malformed event names", () => {
			expect(() => socket.event('service', {})).toThrow("Malformed event name: service");
			expect(() => socket.event('service.', {})).toThrow("Malformed event name: service.");
		});

		it("throws on listening to resources not in cache", () => {
			expect(() => client.resourceOn('service.unknown', 'change', vi.fn())).toThrow("Resource service.unknown not found in cache");
			expect(() => client.resourceOff('service.unknown', 'change', vi.fn())).toThrow("Resource service.unknown not found in cache");
		});
	});

	describe("messages", () => {

		beforeEach(() => connect());

		it("throws on responses without a matching request", () => {
			expect(() => socket.respond({ id: 999 }, null)).toThrow("Server response without matching request");
		});

		it("throws on invalid messages", () => {
			expect(() => socket.onmessage!({ data: '{"foo":"bar"}' })).toThrow('Invalid message from server: {"foo":"bar"}');
		});

		it("rejects on invalid values in resources", async () => {
			const promise = client.get('service.model');
			socket.respond(socket.next(), { models: { 'service.model': { foo: { invalid: true } } } });
			await expect(promise).rejects.toThrow('Invalid value: {"invalid":true}');
		});

		it("increments the request ID", () => {
			client.call('service.model', 'a').catch(() => {});
			client.call('service.model', 'b').catch(() => {});
			const [ r1, r2 ] = socket.sent;
			expect(r2.id).toBe(r1.id + 1);
		});

		it("logs messages in debug mode", async () => {
			client.disconnect();
			client = createClient({ debug: true });
			const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
			await connect();
			const promise = client.call('service.model', 'test');
			const req = socket.next();
			socket.respond(req, { payload: null });
			await promise;
			const lines = debug.mock.calls.map(c => c[0]);
			expect(lines).toContain(`<== ${req.id}:${JSON.stringify(req)}`);
			expect(lines).toContain(`==> ${req.id}:${JSON.stringify({ id: req.id, result: { payload: null } })}`);
			debug.mockRestore();
		});
	});

	describe("tracing", () => {

		it("includes the onBeforeTrace value in each request", async () => {
			const onBeforeTrace = vi.fn((id: number) => ({ traceparent: "trace-" + id }));
			client = createClient({ onBeforeTrace });
			await connect();

			client.call('service.model', 'test').catch(() => {});
			const req = socket.next();
			expect(onBeforeTrace).toHaveBeenLastCalledWith(req.id);
			expect(req.tracing).toEqual({ traceparent: "trace-" + req.id });
		});

		it("traces the version request", () => {
			const onBeforeTrace = vi.fn(() => "t");
			client = createClient({ onBeforeTrace });
			client.connect();
			socket.onopen!({});
			const req = socket.next();
			expect(req.method).toBe('version');
			expect(req.tracing).toBe("t");
		});

		it("omits tracing when there is no onBeforeTrace callback", async () => {
			await connect();
			client.call('service.model', 'test').catch(() => {});
			expect('tracing' in socket.next()).toBe(false);
		});

		it("calls onAfterTrace with success and request ID", async () => {
			const onAfterTrace = vi.fn();
			client = createClient({ onAfterTrace });
			await connect();
			onAfterTrace.mockClear();

			const ok = client.call('service.model', 'ok');
			const okReq = socket.next();
			socket.respond(okReq, { payload: null });
			await ok;
			expect(onAfterTrace).toHaveBeenLastCalledWith(true, okReq.id);

			const fail = client.call('service.model', 'fail').catch(() => {});
			const failReq = socket.next();
			socket.respondError(failReq, 'system.internalError', "Internal error");
			await fail;
			expect(onAfterTrace).toHaveBeenLastCalledWith(false, failReq.id);
			expect(onAfterTrace).toHaveBeenCalledTimes(2);
		});

		it("does not call onAfterTrace for events", async () => {
			const onAfterTrace = vi.fn();
			client = createClient({ onAfterTrace });
			await connect();
			await getResource('service.model', { models: { 'service.model': { foo: "bar" } } });
			onAfterTrace.mockClear();
			socket.event('service.model.change', { values: { foo: "baz" } });
			expect(onAfterTrace).not.toHaveBeenCalled();
		});

		it("does not trace gets served from cache", async () => {
			const onBeforeTrace = vi.fn();
			client = createClient({ onBeforeTrace });
			await connect();
			await getResource('service.model', { models: { 'service.model': {} } });
			onBeforeTrace.mockClear();
			await client.get('service.model');
			expect(onBeforeTrace).not.toHaveBeenCalled();
			expect(socket.sent.length).toBe(0);
		});
	});
});
