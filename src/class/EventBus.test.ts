import { EventBus } from './EventBus.js';
import defaultEventBus from './EventBus.js';

// Handlers are called asynchronously, on a zero delay timeout.
const flush = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe("EventBus", () => {

	let bus: EventBus;

	beforeEach(() => {
		bus = new EventBus();
	});

	it("exports a shared default instance", () => {
		expect(defaultEventBus).toBeInstanceOf(EventBus);
	});

	describe("on/emit", () => {

		it("calls the handler asynchronously with data, target, event and action", async () => {
			const cb = vi.fn();
			const target = {};
			bus.on(target, 'change', cb);
			bus.emit(target, 'change', { foo: "bar" });
			expect(cb).not.toHaveBeenCalled();
			await flush();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb).toHaveBeenCalledWith({ foo: "bar" }, target, 'change', null);
		});

		it("supports omitting the target", async () => {
			const cb = vi.fn();
			bus.on('change', cb);
			bus.emit('change', 42);
			await flush();
			expect(cb).toHaveBeenCalledWith(42, null, 'change', null);
		});

		it("adds the namespace to the event name", async () => {
			const cb = vi.fn();
			bus.on('change', cb, 'ns');
			bus.emit('change', 1, 'ns');
			bus.emit('ns.change', 2);
			bus.emit('change', 3);
			await flush();
			expect(cb.mock.calls.map(c => c[0])).toEqual([ 1, 2 ]);
			expect(cb.mock.calls[0][2]).toBe('ns.change');
		});

		it("calls a namespace handler for any event in the namespace, with the event suffix as action", async () => {
			const cb = vi.fn();
			bus.on(null, cb, 'ns');
			bus.emit('ns.resource.change', 1);
			bus.emit('other.change', 2);
			await flush();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(cb).toHaveBeenCalledWith(1, null, 'ns.resource.change', 'resource.change');
		});

		it("calls a handler without events and namespace for every event", async () => {
			const cb = vi.fn();
			bus.on(null, cb);
			bus.emit('a', 1);
			bus.emit('b.c', 2);
			await flush();
			expect(cb.mock.calls.map(c => [ c[0], c[3] ])).toEqual([ [ 1, 'a' ], [ 2, 'b.c' ] ]);
		});

		it("listens to multiple space separated events", async () => {
			const cb = vi.fn();
			bus.on('add  remove', cb);
			bus.emit('add', 1);
			bus.emit('remove', 2);
			bus.emit('change', 3);
			await flush();
			expect(cb.mock.calls.map(c => c[0])).toEqual([ 1, 2 ]);
		});

		it("only calls handlers bound to the emitting target", async () => {
			const a = {}, b = {};
			const cbA = vi.fn(), cbAny = vi.fn();
			bus.on(a, 'change', cbA);
			bus.on('change', cbAny);
			bus.emit(b, 'change');
			await flush();
			expect(cbA).not.toHaveBeenCalled();
			expect(cbAny).toHaveBeenCalledTimes(1);
		});

		it("calls all handlers for an event", async () => {
			const cb1 = vi.fn(), cb2 = vi.fn();
			bus.on('change', cb1);
			bus.on('change', cb2);
			bus.emit('change');
			await flush();
			expect(cb1).toHaveBeenCalledTimes(1);
			expect(cb2).toHaveBeenCalledTimes(1);
		});

		it("queues events emitted by a handler in the same flush", async () => {
			const calls: string[] = [];
			bus.on('first', () => {
				calls.push('first');
				bus.emit('second');
			});
			bus.on('second', () => calls.push('second'));
			bus.emit('first');
			await flush();
			expect(calls).toEqual([ 'first', 'second' ]);
		});

		it("keeps calling handlers after a handler throws", async () => {
			const err = new Error("handler error");
			const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const cb = vi.fn();
			bus.on('a', () => { throw err; });
			bus.on('b', cb);
			bus.emit('a');
			bus.emit('b');
			await flush();
			expect(cb).toHaveBeenCalledTimes(1);
			expect(consoleError).toHaveBeenCalledWith(err);
			consoleError.mockRestore();
		});

		it("returns itself for chaining", () => {
			const cb = vi.fn();
			expect(bus.on('a', cb)).toBe(bus);
			expect(bus.emit('a')).toBe(bus);
			expect(bus.off('a', cb)).toBe(bus);
		});
	});

	describe("off", () => {

		it("removes the handler", async () => {
			const cb = vi.fn();
			bus.on('change', cb);
			bus.off('change', cb);
			bus.emit('change');
			await flush();
			expect(cb).not.toHaveBeenCalled();
			expect(bus._evs).toEqual({});
		});

		it("only removes the given handler", async () => {
			const cb1 = vi.fn(), cb2 = vi.fn();
			bus.on('change', cb1);
			bus.on('change', cb2);
			bus.off('change', cb1);
			bus.emit('change');
			await flush();
			expect(cb1).not.toHaveBeenCalled();
			expect(cb2).toHaveBeenCalledTimes(1);
		});

		it("removes all handlers for an event when no handler is given", async () => {
			const cb1 = vi.fn(), cb2 = vi.fn();
			bus.on('change', cb1);
			bus.on('change', cb2);
			bus.off('change', null);
			bus.emit('change');
			await flush();
			expect(cb1).not.toHaveBeenCalled();
			expect(cb2).not.toHaveBeenCalled();
		});

		it("removes handlers with a namespace", async () => {
			const cb = vi.fn();
			bus.on('change', cb, 'ns');
			bus.off('change', cb, 'ns');
			bus.emit('ns.change');
			await flush();
			expect(cb).not.toHaveBeenCalled();
		});

		it("removes a namespace handler", async () => {
			const cb = vi.fn();
			bus.on(null, cb, 'ns');
			bus.off(null, cb, 'ns');
			bus.emit('ns.change');
			await flush();
			expect(cb).not.toHaveBeenCalled();
		});

		it("removes handlers bound to a target", async () => {
			const target = {};
			const cb = vi.fn();
			bus.on(target, 'change', cb);
			bus.off(target, 'change', cb);
			bus.emit(target, 'change');
			await flush();
			expect(cb).not.toHaveBeenCalled();
		});

		it("ignores missing handlers when not strict", () => {
			expect(() => bus.off('change', vi.fn())).not.toThrow();
		});

		it("throws on missing handlers when strict", () => {
			const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const target = {};
			bus.on(target, 'change', vi.fn());
			expect(() => bus.off(target, 'change', vi.fn(), undefined, true)).toThrow("Event handler not found");
			expect(() => bus.off(target, 'other', vi.fn(), undefined, true)).toThrow("Event handler not found");
			consoleError.mockRestore();
		});
	});
});
