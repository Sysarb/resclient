/**
 * Event callback
 * @param data Event data object
 * @param target Target object
 * @param event Event name including namespace
 * @param action Event action. This is the suffix of the event being listened to, or null if listening to the actual event.
 */
export type EventCallback<D = any, T = any> = (data: D, target: T, event: string, action: string | null) => void;

interface Handler {
	t: unknown;
	h: EventCallback | null | undefined;
}

type QueuedCall = [ unknown, unknown, string, string | null, EventCallback ];

const rm = function(hs: Handler[] | undefined, t: unknown, h: EventCallback | null | undefined, strict?: boolean): boolean {
	if (hs) {
		let e: Handler, i = hs.length;
		while (i--) {
			e = hs[i];
			if ((e.t === t || (t === null && !strict)) && (h === e.h || (h === null && !strict))) {
				hs.splice(i, 1);
				if (strict) {
					return true;
				}
			}
		}
	}
	return !strict;
};

/**
 * EventBus is a bus for subscribing to and emitting events.
 */
export class EventBus {

	/** @internal Registered handlers by event name. */
	_evs: Record<string, Handler[]>;
	/** @internal Queue of handler calls to execute. */
	_qh: QueuedCall[] | null;

	/**
	 * Creates an event bus.
	 */
	constructor() {
		this._evs = {};
		this._qh = null;
	}

	/**
	 * Attach an event handler function for one or more events.
	 * @param events One or more space-separated events (eg. 'disconnect'). Null or empty means any event.
	 * @param handler A function to execute when the event is emitted.
	 * @param namespace Namespace string that will be added, separated with a dot, to every event name. If events is null, only events with that namespace will be affected.
	 */
	on(events: string | null | undefined, handler: EventCallback, namespace?: string): this;
	/**
	 * Attach an event handler function for one or more events.
	 * @param target A target object. The handler will only be called if target matches the target of the emitted event.
	 * @param events One or more space-separated events (eg. 'disconnect'). Null or empty means any event.
	 * @param handler A function to execute when the event is emitted.
	 * @param namespace Namespace string that will be added, separated with a dot, to every event name. If events is null, only events with that namespace will be affected.
	 */
	on(target: unknown, events: string | null | undefined, handler?: EventCallback | null, namespace?: string): this;
	on(target: unknown, events: unknown, handler?: unknown, namespace?: unknown): this {
		let hs: Handler[] | undefined, name: string;

		// Detect optional parameters
		if (typeof events == 'function') {
			// (events, handler, namespace)
			namespace = handler;
			handler = events;
			events = target;
			target = null;
		}

		const h: Handler = { t: target || null, h: handler as EventCallback | null | undefined };
		const ns = namespace as string | undefined;

		if (!events) {
			name = ns || "";

			hs = this._evs[name];
			if (!hs) {
				this._evs[name] = [ h ];
			} else {
				hs.push(h);
			}

		} else {
			const prefix = ns ? ns + '.' : '';

			// Handle multiple events separated by a space
			const evs = (events as string).match(/\S+/g) || [];

			for (let i = 0; i < evs.length; i++) {
				name = prefix + evs[i];

				hs = this._evs[name];
				if (!hs) {
					this._evs[name] = [ h ];
				} else {
					hs.push(h);
				}
			}
		}

		return this;
	}

	/**
	 * Remove an event handler.
	 * @param events One or more space-separated events (eg. 'disconnect'). Null or empty means any event.
	 * @param handler An optional handler function. The handler will only be removed if it is the same handler.
	 * @param namespace Namespace string that will be added, separated with a dot, to every event name.
	 * @param strict Flag for strict mode where an error will be thrown if the handler doesn't exist.
	 */
	off(events: string | null | undefined, handler?: EventCallback | null, namespace?: string, strict?: boolean): this;
	/**
	 * Remove an event handler.
	 * @param target A target object. The handler will only be removed if target matches the target of the handler.
	 * @param events One or more space-separated events (eg. 'disconnect'). Null or empty means any event.
	 * @param handler An optional handler function. The handler will only be removed if it is the same handler.
	 * @param namespace Namespace string that will be added, separated with a dot, to every event name.
	 * @param strict Flag for strict mode where an error will be thrown if the handler doesn't exist.
	 */
	off(target: unknown, events: string | null | undefined, handler?: EventCallback | null, namespace?: string, strict?: boolean): this;
	off(target: unknown, events?: unknown, handler?: unknown, namespace?: unknown, strict?: unknown): this {
		// Detect optional parameters
		if (target === null || typeof target == 'string') {
			// (events, handler, namespace)
			strict = namespace;
			namespace = handler;
			handler = events;
			events = target;
			target = null;
		}

		let evs: string[];
		let prefix: string;
		if (!events) {
			evs = [ (namespace as string | undefined) || "" ];
			prefix = "";
		} else {
			prefix = namespace ? namespace + '.' : '';
			// Handle multiple events separated by a space.
			evs = (events as string).match(/\S+/g) || [];
		}

		for (let i = 0; i < evs.length; i++) {
			const name = prefix + evs[i];

			const hs = this._evs[name];
			if (!rm(hs, target, handler as EventCallback | null | undefined, strict as boolean | undefined)) {
				const err = new Error("Event handler not found");
				console.error(err, { target: target, events: evs, handler: handler, namespace: prefix });
				throw err;
			}
			// No event handlers for event
			if (!hs) {
				continue;
			}
			// Delete array if empty
			if (!hs.length) {
				delete this._evs[name];
			}
		}

		return this;
	}

	/**
	 * Emits an event and triggers the base handler to be called, followed by any other handler bound.
	 * @param event Name of the event. May include the namespace, if the namespace parameter is not provided.
	 * @param data Event data object. May be modified by the base handler, but shouldn't be changed any other handler.
	 * @param namespace Namespace string that will be added, separated with a dot, before the event name.
	 */
	emit(event: string, data?: unknown, namespace?: string): this;
	/**
	 * Emits an event and triggers the base handler to be called, followed by any other handler bound.
	 * @param target Target object of the event
	 * @param event Name of the event. May include the namespace, if the namespace parameter is not provided.
	 * @param data Event data object. May be modified by the base handler, but shouldn't be changed any other handler.
	 * @param namespace Namespace string that will be added, separated with a dot, before the event name.
	 */
	emit(target: unknown, event: string, data?: unknown, namespace?: string): this;
	emit(target: unknown, event: unknown, data?: unknown, namespace?: unknown): this {
		// Detect optional parameters
		if (typeof target == 'string') {
			// (events, data, namespace)
			namespace = data;
			data = event;
			event = target;
			target = null;
		}

		const ev = (namespace ? namespace + '.' : '') + (event as string);
		let sub = ev;

		while (true) {
			const hs = this._evs[sub];

			if (hs) {
				const action = (sub ? ev.substring(sub.length + 1) : ev) || null;
				let i = hs.length;
				while (i--) {
					const h = hs[i];
					if (typeof h.h == 'function' && (h.t === null || h.t == target)) {
						this._exec([ data, target, ev, action, h.h ]);
					}
				}
			}

			if (!sub) {
				break;
			}

			// Remove last namespace part
			const i = sub.lastIndexOf('.');
			sub = i == -1 ? "" : sub.substring(0, i);
		}

		return this;
	}

	/** @internal */
	_exec(cb: QueuedCall): void {
		if (this._qh) {
			this._qh.push(cb);
			return;
		}

		this._qh = [ cb ];

		setTimeout(() => {
			let c: QueuedCall | undefined;
			while ((c = this._qh!.shift())) {
				const [ data, target, event, action, f ] = c;
				try {
					f(data, target, event, action);
				} catch (e) {
					console.error(e);
				}
			}
			this._qh = null;
		}, 0);
	}
}

const eventBus = new EventBus();

export default eventBus;
