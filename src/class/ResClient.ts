import defaultEventBus from './EventBus.js';
import type { EventBus, EventCallback } from './EventBus.js';
import * as obj from './obj.js';
import CacheItem from './CacheItem.js';
import TypeList from './TypeList.js';
import ResCollection from './ResCollection.js';
import ResModel from './ResModel.js';
import ResError from './ResError.js';
import type { ResErrorData } from './ResError.js';
import ResRef from './ResRef.js';
import equal from './equal.js';

/**
 * Resource type identifier.
 */
export type ResourceType = 'model' | 'collection' | 'error';

/**
 * Any resource held by the client cache.
 */
export type Resource = ResModel | ResCollection | ResError;

/**
 * Model factory callback
 * @param api ResClient instance
 * @param rid Resource ID
 * @returns Model instance object.
 */
export type ModelFactory = (api: ResClient, rid: string) => ResModel;

/**
 * Collection factory callback
 * @param api ResClient instance
 * @param rid Resource ID
 * @returns Collection instance object.
 */
export type CollectionFactory = (api: ResClient, rid: string) => ResCollection;

/**
 * WebSocket factory function.
 * @returns WebSocket instance implementing the [WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket).
 */
export type WebSocketFactory = () => WebSocket;

/**
 * OnConnect callback function.
 * @param client ResClient instance
 * @returns Promise for the onConnect handlers completion. Must always resolve.
 */
export type OnConnectCallback = (client: ResClient) => Promise<unknown> | unknown;

/**
 * Callback called before a request is sent.
 * @param id Request ID.
 * @returns Tracing value included in the request.
 */
export type BeforeTraceCallback = (id: number) => unknown;

/**
 * Callback called when a response is received.
 * @param success True if the response had no error.
 * @param id Request ID.
 */
export type AfterTraceCallback = (success: boolean, id: number) => void;

/**
 * ResClient options.
 */
export interface ResClientOptions {
	/** On connect callback called prior resolving the connect promise and subscribing to stale resources. May return a promise. */
	onConnect?: OnConnectCallback | null;
	/** Event bus namespace. Defaults to 'resclient'. */
	namespace?: string;
	/** Milliseconds between WebSocket reconnect attempts. Defaults to 3000. */
	reconnectDelay?: number;
	/** Milliseconds until a subscribe attempt is made on a stale resource. Zero means no attempt to subscribe. Defaults to 2000. */
	subscribeStaleDelay?: number;
	/** Milliseconds between subscribe attempts on a stale resource after a failed stale subscribe. Zero means no retries. Defaults to 10000. */
	subscribeRetryDelay?: number;
	/** Milliseconds between stopping listening to a resource, and the resource being unsubscribed. Defaults to 5000. */
	unsubscribeDelay?: number;
	/** Flag to debug log all WebSocket communication. Defaults to false. */
	debug?: boolean;
	/** Callback called before sending a request, with the request ID. The return value is sent as the request's tracing property. */
	onBeforeTrace?: BeforeTraceCallback | null;
	/** Callback called after receiving a response, with a success flag and the request ID. */
	onAfterTrace?: AfterTraceCallback | null;
	/** Event bus. */
	eventBus?: EventBus;
}

/**
 * Set of resources as sent by the RES API.
 * @internal
 */
export interface ResourceSet {
	models?: Record<string, Record<string, unknown>>;
	collections?: Record<string, unknown[]>;
	errors?: Record<string, ResErrorData>;
}

type AnyFactory = (api: ResClient, rid: string) => Resource;

interface TypeHandler {
	id: ResourceType;
	list?: TypeList<AnyFactory>;
	prepareData(dta: any): any;
	getFactory(rid: string): AnyFactory;
	synchronize(ci: CacheItem, data: any): void;
}

interface PendingRequest {
	method: string;
	params: unknown;
	resolve: (result: any) => void;
	reject: (err: unknown) => void;
	tracing: unknown;
}

/**
 * Reference State object
 * @internal
 */
interface RefState {
	/** Cache item */
	ci: CacheItem;
	/** Reference count from external references. */
	rc: number;
	/** State. Is either stateDelete, stateKeep, or stateStale. */
	st: number;
}

type TraverseState = number | string | true;
type TraverseCallback = (ci: CacheItem, state: TraverseState) => TraverseState | false;

interface ResponseMessage {
	id: number;
	result?: any;
	error?: ResErrorData;
}

interface EventMessage {
	event: string;
	data?: any;
}

const defaultModelFactory: ModelFactory = function(api, rid) {
	return new ResModel(api, rid);
};
const defaultCollectionFactory: CollectionFactory = function(api, rid) {
	return new ResCollection(api, rid);
};
const errorFactory: AnyFactory = function(api, rid) {
	return new ResError(rid);
};

const versionToInt = function(version: string | null | undefined): number {
	if (!version) return 0;
	const p = version.split('.');
	let v = 0;
	for (let i = 0; i < 3; i++) {
		v = v * 1000 + Number(p[i]);
	}
	return v;
};

const getRID = function(v: unknown): string | null {
	return v !== null && typeof v === 'object' && typeof (v as { getResourceId?: unknown }).getResourceId === 'function'
		? (v as { getResourceId: () => string }).getResourceId()
		: null;
};

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

// An error object with a code, such as the one passed by disconnect().
const isErrorData = (e: unknown): e is ResErrorData => !!e && typeof (e as ResErrorData).code == 'string';

// Resource types
const typeCollection = 'collection';
const typeModel = 'model';
const typeError = 'error';
const resourceTypes = [ typeModel, typeCollection, typeError ] as const;
// Actions
const actionDelete = { action: 'delete' };
// Default settings
const defaultNamespace = 'resclient';
const defaultReconnectDelay = 3000;
const defaultSubscribeStaleDelay = 2000;
const defaultSubscribeRetryDelay = 10000;
const defaultUnsubscribeDelay = 5000;
// Traverse states
const stateNone = 0;
const stateDelete = 1;
const stateKeep = 2;
const stateStale = 3;
// RES Protocol version
const supportedProtocol = "1.2.1";
const legacyProtocol = versionToInt("1.1.1");
const v1_2_1 = versionToInt("1.2.1");

/**
 * ResClient represents a client connection to a RES API.
 */
class ResClient {

	// Options. These are set by obj.update in the constructor, which requires
	// the properties not to be defined on the instance beforehand.
	declare onConnect: OnConnectCallback | null;
	declare namespace: string;
	declare reconnectDelay: number;
	declare subscribeStaleDelay: number;
	declare subscribeRetryDelay: number;
	declare unsubscribeDelay: number;
	declare debug: boolean;
	declare eventBus: EventBus;
	declare onBeforeTrace: BeforeTraceCallback | null;
	declare onAfterTrace: AfterTraceCallback | null;

	/** Negotiated RES protocol version as an integer. Set once connected. */
	declare protocol?: number;

	hostUrl: string | null;
	wsFactory: WebSocketFactory;
	tryConnect: boolean;
	connected: boolean;
	ws: WebSocket | null;
	/** @internal */
	requests: Record<number, PendingRequest>;
	/** @internal */
	reqId: number;
	/** @internal */
	cache: Record<string, CacheItem>;
	/** @internal */
	stale: Record<string, boolean> | null;
	/** @internal */
	connectPromise: Promise<void> | null;
	/** @internal */
	connectCallback: { resolve: () => void, reject: (err: unknown) => void } | null;
	/** @internal */
	types: {
		model: TypeHandler & { list: TypeList<AnyFactory> };
		collection: TypeHandler & { list: TypeList<AnyFactory> };
		error: TypeHandler;
	};

	/**
	 * Creates a ResClient instance
	 * @param hostUrlOrFactory Websocket host path, or websocket factory function. Path may be relative to current path.
	 * @param opt Optional parameters.
	 */
	constructor(hostUrlOrFactory: string | WebSocketFactory, opt?: ResClientOptions) {
		this.hostUrl = null;
		if (typeof hostUrlOrFactory == 'function') {
			this.wsFactory = hostUrlOrFactory;
		} else {
			this.hostUrl = this._resolvePath(hostUrlOrFactory);
			this.wsFactory = () => new WebSocket(this.hostUrl as string);
		}
		obj.update(this, opt, {
			onConnect: { type: '?function' },
			namespace: { type: 'string', default: defaultNamespace },
			reconnectDelay: { type: 'number', default: defaultReconnectDelay },
			subscribeStaleDelay: { type: 'number', default: defaultSubscribeStaleDelay },
			subscribeRetryDelay: { type: 'number', default: defaultSubscribeRetryDelay },
			unsubscribeDelay: { type: 'number', default: defaultUnsubscribeDelay },
			debug: { type: 'boolean', default: false },
			eventBus: { type: 'object', default: defaultEventBus },
			onBeforeTrace: { type: '?function' },
			onAfterTrace: { type: '?function' }
		});

		this.tryConnect = false;
		this.connected = false;
		this.ws = null;
		this.requests = {};
		this.reqId = 1; // Incremental request id
		this.cache = {};
		this.stale = null;

		// Queue promises
		this.connectPromise = null;
		this.connectCallback = null;

		// Types
		this.types = {
			model: {
				id: typeModel,
				list: new TypeList<AnyFactory>(defaultModelFactory),
				prepareData: (dta: Record<string, unknown>) => {
					const o: Record<string, unknown> = {};
					for (const k in dta) {
						o[k] = this._prepareValue(dta[k], true);
					}
					return o;
				},
				getFactory: function(rid) { return this.list!.getFactory(rid); },
				synchronize: this._syncModel.bind(this)
			},
			collection: {
				id: typeCollection,
				list: new TypeList<AnyFactory>(defaultCollectionFactory),
				prepareData: (dta: unknown[]) => dta.map(v => this._prepareValue(v, true)),
				getFactory: function(rid) { return this.list!.getFactory(rid); },
				synchronize: this._syncCollection.bind(this)
			},
			error: {
				id: typeError,
				prepareData: dta => dta,
				getFactory: () => errorFactory,
				synchronize: () => {}
			}
		};

		// Bind callbacks
		this._handleOnopen = this._handleOnopen.bind(this);
		this._handleOnerror = this._handleOnerror.bind(this);
		this._handleOnmessage = this._handleOnmessage.bind(this);
		this._handleOnclose = this._handleOnclose.bind(this);
		this._unsubscribe = this._unsubscribe.bind(this);
	}

	/**
	 * RES protocol level supported by this client version.
	 */
	get supportedProtocol(): string {
		return supportedProtocol;
	}

	/**
	 * Connects the instance to the server.
	 * Can be called even if a connection is already established.
	 * @returns A promise to the established connection.
	 */
	connect(): Promise<void> {
		this.tryConnect = true;
		if (!this.connectPromise) {
			this.connectPromise = new Promise<void>((resolve, reject) => {
				this.connectCallback = { resolve, reject };
				const ws = this.wsFactory();
				this.ws = ws;

				ws.onopen = this._handleOnopen;
				ws.onerror = this._handleOnerror;
				ws.onmessage = this._handleOnmessage;
				ws.onclose = this._handleOnclose;
			});
			this.connectPromise.catch(err => this._emit('connectError', err));
		}

		return this.connectPromise;
	}

	/**
	 * Disconnects any current connection and stops attempts
	 * of reconnecting.
	 */
	disconnect(): void {
		this.tryConnect = false;

		if (this.ws) {
			const ws = this.ws;
			const err = { code: 'system.disconnect', message: "Disconnect called" };
			ws.onclose = null;
			// Also rejects a connect promise still pending, with err.
			this._handleOnclose(err);
			ws.close();
		}
	}

	/**
	 * Gets the host URL to the RES API
	 * @returns Host URL. Null if the client was created with a WebSocket factory.
	 */
	getHostUrl(): string | null {
		return this.hostUrl;
	}

	/**
	 * Attach an event handler function for one or more instance events.
	 * Available events are 'connect', 'disconnect', 'connectError', and 'error'.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to execute when the event is emitted.
	 */
	on(events: 'error', handler: EventCallback<ResError, ResClient>): void;
	on(events: string | null, handler: EventCallback<any, ResClient>): void;
	on(events: string | null, handler: EventCallback<any, ResClient>): void {
		this.eventBus.on(this, events, handler, this.namespace);
	}

	/**
	 * Remove an instance event handler.
	 * Available events are 'connect', 'disconnect', 'connectError', and 'error'.
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function to remove.
	 */
	off(events: 'error', handler?: EventCallback<ResError, ResClient>): void;
	off(events: string | null, handler?: EventCallback<any, ResClient>): void;
	off(events: string | null, handler?: EventCallback<any, ResClient>): void {
		this.eventBus.off(this, events, handler, this.namespace);
	}

	/**
	 * Sets the onConnect callback.
	 * @param onConnect On connect callback called prior resolving the connect promise and subscribing to stale resources. May return a promise.
	 */
	setOnConnect(onConnect: OnConnectCallback | null): this {
		this.onConnect = onConnect;
		return this;
	}

	/**
	 * Register a model type.
	 * The pattern may use the following wild cards:
	 * * The asterisk (*) matches any part at any level of the resource name.
	 * * The greater than symbol (>) matches one or more parts at the end of a resource name, and must be the last part.
	 * @param pattern Pattern of the model type.
	 * @param factory Model factory callback
	 */
	registerModelType(pattern: string, factory: ModelFactory): this {
		this.types.model.list.addFactory(pattern, factory);
		return this;
	}

	/**
	 * Unregister a previously registered model type pattern.
	 * @param pattern Pattern of the model type.
	 * @returns Unregistered model factory callback
	 */
	unregisterModelType(pattern: string): ModelFactory | undefined {
		return this.types.model.list.removeFactory(pattern) as ModelFactory | undefined;
	}

	/**
	 * Register a collection type.
	 * The pattern may use the following wild cards:
	 * * The asterisk (*) matches any part at any level of the resource name.
	 * * The greater than symbol (>) matches one or more parts at the end of a resource name, and must be the last part.
	 * @param pattern Pattern of the collection type.
	 * @param factory Collection factory callback
	 */
	registerCollectionType(pattern: string, factory: CollectionFactory): this {
		this.types.collection.list.addFactory(pattern, factory);
		return this;
	}

	/**
	 * Unregister a previously registered collection type pattern.
	 * @param pattern Pattern of the collection type.
	 * @returns Unregistered collection factory callback
	 */
	unregisterCollectionType(pattern: string): CollectionFactory | undefined {
		return this.types.collection.list.removeFactory(pattern) as CollectionFactory | undefined;
	}

	/**
	 * Get a resource from the API.
	 * The type parameter is an unchecked assertion of the resource type.
	 * @param rid Resource ID
	 * @returns Promise of the resource. Resolves to a ResError if the resource is an error resource.
	 */
	get<T extends Resource = Resource>(rid: string): Promise<T> {
		// Check for resource in cache
		let ci = this.cache[rid];
		if (ci) {
			if (ci.promise) {
				return ci.promise as Promise<T>;
			}
			ci.resetTimeout();
			return Promise.resolve(ci.item as T);
		}

		const newCi = new CacheItem(rid, this._unsubscribe);
		ci = newCi;
		this.cache[rid] = ci;

		return ci.setPromise(
			this._subscribe(ci, true).then(() => newCi.item as Resource)
		) as Promise<T>;
	}

	/**
	 * Calls a method on a resource.
	 * The type parameter is an unchecked assertion of the result type.
	 * @param rid Resource ID.
	 * @param method Method name
	 * @param params Method parameters
	 * @returns Promise of the call result. If the call responds with a resource, the promise resolves to that resource.
	 */
	call<T = unknown>(rid: string, method: string, params?: unknown): Promise<T> {
		return this._call<T>('call', rid, method, params);
	}

	/**
	 * Invokes a authentication method on a resource.
	 * The type parameter is an unchecked assertion of the result type.
	 * @param rid Resource ID.
	 * @param method Method name
	 * @param params Method parameters
	 * @returns Promise of the authentication result.
	 */
	authenticate<T = unknown>(rid: string, method: string, params?: unknown): Promise<T> {
		return this._call<T>('auth', rid, method, params);
	}

	/**
	 * Creates a new resource by calling the 'new' method.
	 * Use call with 'new' as method parameter instead.
	 * @param rid Resource ID
	 * @param params Method parameters
	 * @returns Promise of the resource.
	 * @deprecated since version 2.1.0. Use call with 'new' as method parameter instead.
	 */
	create<T extends Resource = Resource>(rid: string, params?: unknown): Promise<T> {
		return this._send('new', rid, null, params)
			.then((result: ResourceSet & { rid: string }) => {
				this._cacheResources(result);
				const ci = this.cache[result.rid];
				ci.addSubscribed(1);
				return ci.item as T;
			});
	}

	/**
	 * Calls the set method to update model properties.
	 * @param modelId Model resource ID.
	 * @param props Properties. Set value to undefined to delete a property.
	 * @returns Promise of the call being completed.
	 */
	setModel(modelId: string, props: Record<string, unknown>): Promise<unknown> {
		const p: Record<string, unknown> = Object.assign({}, props);
		// Replace undefined with actionDelete object
		Object.keys(p).forEach(k => {
			if (p[k] === undefined) {
				p[k] = actionDelete;
			}
		});

		return this._send('call', modelId, 'set', p);
	}

	/**
	 * Attach an event handler to a cached resource.
	 * Used by ResModel and ResCollection.
	 * @param rid Resource ID
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function.
	 */
	resourceOn(rid: string, events: string | null | undefined, handler: EventCallback | null | undefined): void {
		const cacheItem = this.cache[rid];
		if (!cacheItem) {
			throw new Error("Resource " + rid + " not found in cache");
		}

		this.eventBus.on(cacheItem.item, events, handler, this.namespace + '.resource.' + rid);

		cacheItem.addDirect();
	}

	/**
	 * Remove an event handler from a cached resource.
	 * Used by ResModel and ResCollection.
	 * @param rid Resource ID
	 * @param events One or more space-separated events. Null means any event.
	 * @param handler Handler function.
	 */
	resourceOff(rid: string, events: string | null | undefined, handler: EventCallback | null | undefined): void {
		const cacheItem = this.cache[rid];
		if (!cacheItem) {
			throw new Error("Resource " + rid + " not found in cache");
		}

		this.eventBus.off(cacheItem.item, events, handler, this.namespace + '.resource.' + rid, true);

		cacheItem.removeDirect();
	}

	/**
	 * Sends a JsonRpc call to the API
	 * @param action Action name
	 * @param rid Resource ID
	 * @param method Optional method name
	 * @param params Optional parameters
	 * @returns Promise to the response
	 * @internal
	 */
	_send(action: string, rid: string, method?: string | null, params?: unknown): Promise<any> {
		if (!rid) {
			throw new Error("Invalid resource ID");
		}

		if (method === "") {
			throw new Error("Invalid method");
		}

		const m = action + '.' + rid + (method ? '.' + method : '');

		return this.connected
			? this._sendNow(m, params)
			: this.connect()
				.catch(e => { throw new ResError(rid, m, params).__init(e); })
				.then(() => this._sendNow(m, params));
	}

	/** @internal */
	_sendNow(method: string, params?: unknown): Promise<any> {
		return new Promise((resolve, reject) => {
			const id = this.reqId++;
			const tracing = this.onBeforeTrace ? this.onBeforeTrace(id) : undefined;

			// Prepare request object
			const req = {
				id: id,
				method: method,
				params: params || undefined,
				tracing: tracing
			};

			this.requests[req.id] = {
				method: method,
				params: req.params,
				resolve: resolve,
				reject: reject,
				tracing: tracing
			};

			const json = JSON.stringify(req);
			if (this.debug) {
				console.debug("<== " + req.id + ":" + json);
			}
			this.ws!.send(json);
		});
	}

	/**
	 * Receives a incoming json encoded data string and executes the appropriate functions/callbacks.
	 * @param json Json encoded data
	 * @internal
	 */
	_receive(json: string): void {
		const data = JSON.parse(json.trim());

		if (hasOwn(data, 'id')) {
			const res = data as ResponseMessage;
			if (this.debug) {
				console.debug("==> " + res.id + ":" + json);
			}

			// Find the stored request
			const req = this.requests[res.id];
			if (!req) {
				throw new Error("Server response without matching request");
			}

			delete this.requests[res.id];
			this._finishRequest(res.id, req, res);
		} else if (hasOwn(data, 'event')) {
			if (this.debug) {
				console.debug("--> " + json);
			}
			this._handleEvent(data as EventMessage);
		} else {
			throw new Error("Invalid message from server: " + json);
		}
	}

	/** @internal */
	_call<T>(type: string, rid: string, method: string, params?: unknown): Promise<T> {
		return this._send(type, rid, method || '', params)
			.then(result => {
				// Legacy v1.1.1 behavior
				if (this.protocol !== undefined && this.protocol <= legacyProtocol) {
					return result;
				}
				if (result.rid) {
					this._cacheResources(result);
					const ci = this.cache[result.rid];
					ci.addSubscribed(1);
					return ci.item;
				}
				return result.payload;
			});
	}

	/** @internal */
	_handleErrorResponse(req: PendingRequest, data: ResponseMessage): void {
		const m = req.method;
		// Extract the rid if possible
		let rid = "";
		let i = m.indexOf('.');
		if (i >= 0) {
			rid = m.substring(i + 1);
			const a = m.substring(0, i);
			if (a === 'call' || a === 'auth') {
				i = rid.lastIndexOf('.');
				if (i >= 0) {
					rid = rid.substring(0, i);
				}
			}
		}
		const err = new ResError(
			rid.trim(),
			m,
			req.params
		);
		err.__init(data.error);
		try {
			this._emit('error', err);
		} catch {
			// Ignore errors in error handlers
		}

		// Execute error callback bound to calling object
		req.reject(err);
	}

	/** @internal */
	_handleSuccessResponse(req: PendingRequest, data: ResponseMessage): void {
		// Execute success callback bound to calling object
		req.resolve(data.result);
	}

	/** @internal */
	_handleEvent(data: EventMessage): void {
		// Event
		const idx = data.event.lastIndexOf('.');
		if (idx < 0 || idx === data.event.length - 1) {
			throw new Error("Malformed event name: " + data.event);
		}

		const rid = data.event.substring(0, idx);

		const cacheItem = this.cache[rid];
		if (!cacheItem) {
			throw new Error("Resource not found in cache");
		}

		const event = data.event.substring(idx + 1);
		let handled = false;
		switch (event) {
		case 'change':
			handled = this._handleChangeEvent(cacheItem, event, data.data, false);
			break;

		case 'add':
			handled = this._handleAddEvent(cacheItem, event, data.data);
			break;

		case 'remove':
			handled = this._handleRemoveEvent(cacheItem, event, data.data);
			break;

		case 'unsubscribe':
			handled = this._handleUnsubscribeEvent(cacheItem);
			break;
		}

		if (!handled) {
			this.eventBus.emit(cacheItem.item, this.namespace + '.resource.' + rid + '.' + event, data.data);
		}
	}

	/** @internal */
	_handleChangeEvent(cacheItem: CacheItem, event: string, data: ResourceSet & { values: Record<string, unknown> }, reset: boolean): boolean {
		if (cacheItem.type !== typeModel) {
			return false;
		}

		this._cacheResources(data);

		// Set deleted properties to undefined
		const item = cacheItem.item as ResModel;
		let rid: string | null;
		const vals = data.values;
		for (const k in vals) {
			vals[k] = this._prepareValue(vals[k]);
		}

		// Update the model with new values
		const changed = item.__update(vals, reset);
		if (!changed) {
			return false;
		}

		// Used changed object to determine which resource references has been
		// added or removed.
		const ind: Record<string, number> = {};
		for (const k in changed) {
			if ((rid = getRID(changed[k]))) {
				ind[rid] = (ind[rid] || 0) - 1;
			}
			if ((rid = getRID(vals[k]))) {
				ind[rid] = (ind[rid] || 0) + 1;
			}
		}

		// Remove indirect reference to resources no longer referenced in the
		// model
		for (const r in ind) {
			const d = ind[r];
			const ci = this.cache[r];
			if (!ci) {
				continue;
			}
			ci.addIndirect(d);
			if (d < 0) {
				this._tryDelete(ci);
			}
		}

		this.eventBus.emit(cacheItem.item, this.namespace + '.resource.' + cacheItem.rid + '.' + event, changed);
		return true;
	}

	/** @internal */
	_handleAddEvent(ci: CacheItem, event: string, data: ResourceSet & { value: unknown, idx: number }): boolean {
		if (ci.type !== typeCollection) {
			return false;
		}

		this._cacheResources(data);
		const v = this._prepareValue(data.value, true);
		const idx = data.idx;

		(ci.item as ResCollection).__add(v, idx);
		this.eventBus.emit(ci.item, this.namespace + '.resource.' + ci.rid + '.' + event, { item: v, idx });
		return true;
	}

	/** @internal */
	_handleRemoveEvent(ci: CacheItem, event: string, data: { idx: number }): boolean {
		if (ci.type !== typeCollection) {
			return false;
		}

		const idx = data.idx;
		const item = (ci.item as ResCollection).__remove(idx);
		this.eventBus.emit(ci.item, this.namespace + '.resource.' + ci.rid + '.' + event, { item, idx });

		const rid = getRID(item);
		if (rid) {
			const refItem = this.cache[rid];
			if (!refItem) {
				throw new Error("Removed model is not in cache");
			}

			refItem.addIndirect(-1);
			this._tryDelete(refItem);
		}
		return true;
	}

	/** @internal */
	_handleUnsubscribeEvent(ci: CacheItem): boolean {
		ci.addSubscribed(0);
		this._tryDelete(ci);
		this.eventBus.emit(ci.item, this.namespace + '.resource.' + ci.rid + '.unsubscribe', { item: ci.item });
		return true;
	}

	/** @internal */
	_setStale(rid: string, isRetry?: boolean): void {
		// Only try subscribing if not already marked as stale.
		if (this._addStale(rid)) {
			const delay = isRetry ? this.subscribeRetryDelay : this.subscribeStaleDelay;
			if (this.connected && delay) {
				setTimeout(() => this._subscribeToStale(rid), delay);
			}
		}
	}

	/** @internal */
	_addStale(rid: string): boolean {
		if (!this.stale) {
			this.stale = {};
		}
		if (this.stale[rid]) {
			return false;
		}
		this.stale[rid] = true;
		return true;
	}

	/** @internal */
	_removeStale(rid: string): void {
		if (this.stale) {
			delete this.stale[rid];
			for (const _ in this.stale) {  
				return;
			}
			this.stale = null;
		}
	}

	/** @internal */
	_subscribe(ci: CacheItem, throwError?: boolean, isRetry?: boolean): Promise<void> {
		const rid = ci.rid;
		ci.addSubscribed(1);
		this._removeStale(rid);
		return this._send('subscribe', rid)
			.then(response => this._cacheResources(response))
			.catch(err => {
				// Lost with the connection: the close already reset the count and made the resource stale, and the
				// server did not unsubscribe it, so there is nothing to count down or announce.
				if (err?.code === 'system.disconnect') {
					if (throwError) {
						throw err;
					}
					return;
				}
				if (throwError) {
					this._handleFailedSubscribe(ci, isRetry);
					throw err;
				} else {
					this._handleUnsubscribeEvent(ci);
				}
			});
	}

	/** @internal */
	_subscribeToStale(rid: string): void {
		if (!this.connected || !this.stale || !this.stale[rid]) {
			return;
		}

		this._subscribe(this.cache[rid], true, true).catch(() => {});
	}

	/** @internal */
	_subscribeToAllStale(): void {
		if (!this.stale) {
			return;
		}

		for (const rid in this.stale) {
			this._subscribeToStale(rid);
		}
	}

	/**
	 * Handles the websocket onopen event
	 * @param e Open event object
	 * @internal
	 */
	_handleOnopen(e: unknown): void {
		if (this.debug) {
			console.debug("ResClient open", e, this);
		}
		this._sendNow('version', { protocol: this.supportedProtocol })
			.then((ver: { protocol?: string }) => {
				this.protocol = versionToInt(ver.protocol) || legacyProtocol;
			})
			.catch((err: { code?: string }) => {
				// Invalid error means the gateway doesn't support
				// version requests. Default to legacy protocol.
				if (err.code && err.code == 'system.invalidRequest') {
					this.protocol = legacyProtocol;
					return;
				}
				throw err;
			})
			.then(() => {
				if (this.onConnect) {
					this.connected = true;
					const promise = this.onConnect(this);
					this.connected = false;
					return promise;
				}
			})
			.then(() => {
				this.connected = true;
				this._subscribeToAllStale();
				this._emit('connect', e);
				this._connectResolve();
			})
			.catch(() => {
				if (this.ws) {
					this.ws.close();
				}
			});
	}

	/**
	 * Handles the websocket onerror event
	 * @param e Error event object
	 * @internal
	 */
	_handleOnerror(e: unknown): void {
		if (this.debug) {
			console.debug("ResClient error", e, this);
		}
		this._connectReject({ code: 'system.connectionError', message: "Connection error", data: e });
	}

	/**
	 * Handles the websocket onmessage event
	 * @param e Message event object
	 * @internal
	 */
	_handleOnmessage(e: { data: string }): void {
		this._receive(e.data);
	}

	/**
	 * Handles the websocket onclose event
	 * @param e Close event object
	 * @internal
	 */
	_handleOnclose(e: unknown): void {
		if (this.debug) {
			console.debug("ResClient close", e, this);
		}
		this.connectPromise = null;
		this.ws = null;
		const wasConnected = this.connected;

		// No response will come for a request sent on the closed connection.
		this._rejectPendingRequests({ code: 'system.disconnect', message: "Connection closed" });
		// A connection that closed before it was established, with or without an error event first.
		if (!wasConnected) {
			this._connectReject(isErrorData(e) ? e : { code: 'system.connectionError', message: "Connection closed", data: e });
		}

		if (this.connected) {
			this.connected = false;

			// Set any subscribed item in cache to stale
			for (const rid in this.cache) {
				const ci = this.cache[rid];
				if (ci.subscribed) {
					ci.addSubscribed(0);
					this._addStale(rid);
					this._tryDelete(ci);
				}
			}

			this._emit('disconnect', e);
		}

		let hasStale = false;
		for (const _ in this.cache) { // eslint-disable-line @typescript-eslint/no-unused-vars
			hasStale = true;
			break;
		}

		this.tryConnect = hasStale && this.tryConnect;

		if (this.tryConnect) {
			this._reconnect(wasConnected);
		}
	}

	/**
	 * Rejects every request still waiting for a response, as an error response would.
	 * @param err Error object.
	 * @internal
	 */
	_rejectPendingRequests(err: ResErrorData): void {
		const requests = this.requests;
		this.requests = {};
		for (const id in requests) {
			this._finishRequest(Number(id), requests[id], { id: Number(id), error: err });
		}
	}

	/**
	 * Settles a request with its response, and reports it to onAfterTrace.
	 * @param id Request ID.
	 * @param req Stored request.
	 * @param data Response, with either a result or an error.
	 * @internal
	 */
	_finishRequest(id: number, req: PendingRequest, data: ResponseMessage): void {
		if (this.onAfterTrace) {
			// A throwing callback must not leave the request, or the rest of a close, unsettled.
			try {
				this.onAfterTrace(!hasOwn(data, "error"), id);
			} catch {
				// Ignore errors in the trace callback
			}
		}

		if (hasOwn(data, "error")) {
			this._handleErrorResponse(req, data);
		} else {
			this._handleSuccessResponse(req, data);
		}
	}

	/**
	 * Resolves the connection promise
	 * @internal
	 */
	_connectResolve(): void {
		if (this.connectCallback) {
			this.connectCallback.resolve();
			this.connectCallback = null;
		}
	}

	/**
	 * Rejects the connection promise
	 * @param e Error event
	 * @internal
	 */
	_connectReject(e: unknown): void {
		this.connectPromise = null;
		this.ws = null;

		if (this.connectCallback) {
			this.connectCallback.reject(e);
			this.connectCallback = null;
		}
	}

	/** @internal */
	_emit(event: string, data: unknown): void {
		this.eventBus.emit(this, event, data, this.namespace);
	}

	/**
	 * Tries to delete the cached item.
	 * It will delete if there are no direct listeners, indirect references, or any subscription.
	 * @param ci Cache item to delete
	 * @param isRetry Flag to tell if call is made as part of a stale subscribe attempt.
	 * @internal
	 */
	_tryDelete(ci: CacheItem, isRetry?: boolean): void {
		const refs = this._getRefState(ci);

		for (const rid in refs) {
			const r = refs[rid];
			switch (r.st) {
			case stateStale:
				this._setStale(rid, isRetry);
				break;
			case stateDelete:
				this._deleteRef(r.ci);
				break;
			}
		}
	}

	/**
	 * Gets the reference state for a cacheItem and all its references
	 * if the cacheItem was to be removed.
	 * @param ci Cache item
	 * @returns A key value object with key being the rid, and value being a RefState array.
	 * @internal
	 */
	_getRefState(ci: CacheItem): Record<string, RefState> {
		const refs: Record<string, RefState> = {};
		// Quick exit
		if (ci.subscribed) {
			return refs;
		}
		refs[ci.rid] = { ci, rc: ci.indirect, st: stateNone };
		this._traverse(ci, this._seekRefs.bind(this, refs), 0, true);
		this._traverse(ci, this._markDelete.bind(this, refs), stateDelete);
		return refs;
	}

	/**
	 * Seeks for resources that no longer has any reference and may
	 * be deleted.
	 * Callback used with _traverse.
	 * @param refs References
	 * @param ci Cache item
	 * @param state State as returned from parent's traverse callback
	 * @returns State to pass to children. False means no traversing to children.
	 * @internal
	 */
	_seekRefs(refs: Record<string, RefState>, ci: CacheItem, state: TraverseState): TraverseState | false {  
		// Quick exit if it is already subscribed
		if (ci.subscribed) {
			return false;
		}

		const rid = ci.rid;
		const r = refs[rid];
		if (r) {
			r.rc--;
			return false;
		}

		refs[rid] = { ci, rc: ci.indirect - 1, st: stateNone };
		return true;
	}

	/**
	 * Marks reference as stateDelete, stateKeep, or stateStale, depending on
	 * the values returned from a _seekRefs traverse.
	 * @param refs References
	 * @param ci Cache item
	 * @param state State as returned from parent's traverse callback
	 * @returns State to pass to children. False means no traversing to children.
	 * @internal
	 */
	_markDelete(refs: Record<string, RefState>, ci: CacheItem, state: TraverseState): TraverseState | false {
		// Quick exit if it is already subscribed
		if (ci.subscribed) {
			return false;
		}

		const rid = ci.rid;
		const r = refs[rid];

		if (r.st === stateKeep) {
			return false;
		}

		if (state === stateDelete) {

			if (r.rc > 0) {
				r.st = stateKeep;
				return rid;
			}

			if (r.st !== stateNone) {
				return false;
			}

			if (r.ci.direct) {
				r.st = stateStale;
				return rid;
			}

			r.st = stateDelete;
			return stateDelete;
		}

		// A stale item can never cover itself
		if (rid === state) {
			return false;
		}

		r.st = stateKeep;
		return r.rc > 0 ? rid : state;
	}

	/** @internal */
	_deleteRef(ci: CacheItem): void {
		const item = ci.item;
		let ri: CacheItem | null;
		switch (ci.type) {
		case typeCollection:
			for (const v of item as ResCollection) {
				ri = this._getRefItem(v);
				if (ri) {
					ri.addIndirect(-1);
				}
			}
			break;
		case typeModel: {
			const m = item as unknown as Record<string, unknown>;
			for (const k in m) {
				if (hasOwn(m, k)) {
					ri = this._getRefItem(m[k]);
					if (ri) {
						ri.addIndirect(-1);
					}
				}
			}
			break;
		}
		}
		delete this.cache[ci.rid];
		this._removeStale(ci.rid);
	}

	/** @internal */
	_getRefItem(v: unknown): CacheItem | null {
		const rid = getRID(v);
		if (!rid) {
			return null;
		}
		const refItem = this.cache[rid];
		// refItem not in cache means
		// item has been deleted as part of
		// a refState object.
		if (!refItem) {
			return null;
		}
		return refItem;
	}

	/** @internal */
	_cacheResources(r: ResourceSet | null | undefined): void {
		if (!r || !(r.models || r.collections || r.errors)) {
			return;
		}

		const sync: Partial<Record<ResourceType, Record<string, unknown> | undefined>> = {};
		resourceTypes.forEach(t => (sync[t] = this._createItems(r[`${t}s`], this.types[t])));
		resourceTypes.forEach(t => this._initItems(r[`${t}s`], this.types[t]));
		resourceTypes.forEach(t => this._syncItems(sync[t], this.types[t]));
	}

	/** @internal */
	_createItems(refs: Record<string, unknown> | undefined, type: TypeHandler): Record<string, unknown> | undefined {
		if (!refs) {
			return;
		}

		let sync: Record<string, unknown> | undefined;
		for (const rid in refs) {
			let ci = this.cache[rid];
			if (!ci) {
				ci = this.cache[rid] = new CacheItem(
					rid,
					this._unsubscribe
				);
			} else {
				// Remove item as stale if needed
				this._removeStale(rid);
			}
			// If an item is already set,
			// it has gone stale and needs to be synchronized.
			if (ci.item) {
				if (ci.type !== type.id) {
					console.error("Resource type inconsistency");
				} else {
					sync = sync || {};
					sync[rid] = refs[rid];
				}
				delete refs[rid];
			} else {
				const f = type.getFactory(rid);
				ci.setItem(f(this, rid), type.id);
			}
		}

		return sync;
	}

	/** @internal */
	_initItems(refs: Record<string, unknown> | undefined, type: TypeHandler): void {
		if (!refs) {
			return;
		}

		for (const rid in refs) {
			const cacheItem = this.cache[rid];
			(cacheItem.item as { __init(data: unknown): unknown }).__init(type.prepareData(refs[rid]));
		}
	}

	/** @internal */
	_syncItems(refs: Record<string, unknown> | undefined, type: TypeHandler): void {
		if (!refs) {
			return;
		}

		for (const rid in refs) {
			const ci = this.cache[rid];
			type.synchronize(ci, refs[rid]);
		}
	}

	/** @internal */
	_syncModel(cacheItem: CacheItem, data: Record<string, unknown>): void {
		this._handleChangeEvent(cacheItem, 'change', { values: data }, true);
	}

	/** @internal */
	_syncCollection(cacheItem: CacheItem, data: unknown[]): void {
		const collection = cacheItem.item as ResCollection;
		let i = collection.length;
		const a = new Array(i);
		while (i--) {
			a[i] = collection.atIndex(i);
		}

		const b = data.map(v => this._prepareValue(v));
		this._patchDiff(a, b,
			() => {},
			(id, n, idx) => this._handleAddEvent(cacheItem, 'add', {
				value: data[n],
				idx: idx
			}),
			(id, m, idx) => this._handleRemoveEvent(cacheItem, 'remove', { idx })
		);
	}

	/** @internal */
	_patchDiff<T>(
		a: T[],
		b: T[],
		onKeep: (id: T, m: number, n: number, idx: number) => void,
		onAdd: (id: T, n: number, idx: number) => void,
		onRemove: (id: T, m: number, idx: number) => void
	): void {
		// Do a LCS matric calculation
		// https://en.wikipedia.org/wiki/Longest_common_subsequence_problem
		let t: number[], i: number, j: number, s = 0, aa: T[], bb: T[], m = a.length, n = b.length;

		// Trim of matches at the start and end
		while (s < m && s < n && equal(a[s], b[s])) {
			s++;
		}
		if (s === m && s === n) {
			return;
		}
		while (s < m && s < n && equal(a[m - 1], b[n - 1])) {
			m--;
			n--;
		}

		if (s > 0 || m < a.length) {
			aa = a.slice(s, m);
			m = aa.length;
		} else {
			aa = a;
		}
		if (s > 0 || n < b.length) {
			bb = b.slice(s, n);
			n = bb.length;
		} else {
			bb = b;
		}

		// Create matrix and initialize it
		const c: number[][] = new Array(m + 1);
		for (i = 0; i <= m; i++) {
			c[i] = t = new Array(n + 1);
			t[0] = 0;
		}
		t = c[0];
		for (j = 1; j <= n; j++) {
			t[j] = 0;
		}

		for (i = 0; i < m; i++) {
			for (j = 0; j < n; j++) {
				c[i + 1][j + 1] = equal(aa[i], bb[j])
					? c[i][j] + 1
					: Math.max(c[i + 1][j], c[i][j + 1]);
			}
		}

		for (i = a.length - 1; i >= s + m; i--) {
			onKeep(a[i], i, i - m + n, i);
		}
		let idx = m + s;
		i = m;
		j = n;
		let r = 0;
		const adds: [ number, number, number ][] = [];
		while (true) {
			m = i - 1;
			n = j - 1;
			if (i > 0 && j > 0 && equal(aa[m], bb[n])) {
				onKeep(aa[m], m + s, n + s, --idx);
				i--;
				j--;
			} else if (j > 0 && (i === 0 || c[i][n] >= c[m][j])) {
				adds.push([ n, idx, r ]);
				j--;
			} else if (i > 0 && (j === 0 || c[i][n] < c[m][j])) {
				onRemove(aa[m], m + s, --idx);
				r++;
				i--;
			} else {
				break;
			}
		}
		for (i = s - 1; i >= 0; i--) {
			onKeep(a[i], i, i, i);
		}

		// Do the adds
		const len = adds.length - 1;
		for (i = len; i >= 0; i--) {
			[ n, idx, j ] = adds[i];
			onAdd(bb[n], n + s, idx - r + j + len - i);
		}
	}

	/** @internal */
	_unsubscribe(ci: CacheItem, useDelay?: boolean): ReturnType<typeof setTimeout> | undefined {
		if (useDelay) {
			return setTimeout(() => this._unsubscribe(ci), this.unsubscribeDelay);
		}

		if (!ci.subscribed) {
			if (this.stale && this.stale[ci.rid]) {
				this._tryDelete(ci);
			}
			return;
		}

		this._subscribeReferred(ci);

		let i = ci.subscribed;
		if (this.protocol !== undefined && this.protocol < v1_2_1) {
			while (i--) {
				this._sendUnsubscribe(ci, 1);
			}
		} else {
			this._sendUnsubscribe(ci, i);
		}
	}

	/** @internal */
	_sendUnsubscribe(ci: CacheItem, count: number): void {
		this._send('unsubscribe', ci.rid, null, count > 1 ? { count } : null)
			.then(() => {
				ci.addSubscribed(-count);
				this._tryDelete(ci);
			})
			.catch(() => this._tryDelete(ci));
	}

	/** @internal */
	_subscribeReferred(ci: CacheItem): void {
		const i = ci.subscribed;
		ci.subscribed = 0;
		const refs = this._getRefState(ci);
		ci.subscribed = i;

		for (const rid in refs) {
			const r = refs[rid];
			if (r.st === stateStale) {
				this._subscribe(r.ci);
			}
		}
	}

	/** @internal */
	_handleFailedSubscribe(cacheItem: CacheItem, isRetry?: boolean): void {
		cacheItem.addSubscribed(-1);
		this._tryDelete(cacheItem, isRetry);
	}

	/** @internal */
	_reconnect(noDelay?: boolean): void {
		if (noDelay) {
			this.connect();
			return;
		}
		setTimeout(() => {
			if (!this.tryConnect) {
				return;
			}

			this.connect();
		}, this.reconnectDelay);
	}

	/** @internal */
	_resolvePath(url: string): string {
		if (url.match(/^wss?:\/\//) || typeof document == 'undefined' || !document.createElement) {
			return url;
		}

		const a = document.createElement('a');
		a.href = url;

		return a.href.replace(/^http/, 'ws');
	}

	/** @internal */
	_traverse(ci: CacheItem, cb: TraverseCallback, state: TraverseState, skipFirst: boolean = false): void {
		// Call callback to get new state to pass to
		// children. If false, we should not traverse deeper
		if (!skipFirst) {
			const s = cb(ci, state);
			if (s === false) {
				return;
			}
			state = s;
		}

		const item = ci.item;
		switch (ci.type) {
		case typeCollection:
			for (const v of item as ResCollection) {
				const ci = this._getRefItem(v);
				if (ci) {
					this._traverse(ci, cb, state);
				}
			}
			break;
		case typeModel: {
			const m = item as unknown as Record<string, unknown>;
			for (const k in m) {
				if (hasOwn(m, k)) {
					const ci = this._getRefItem(m[k]);
					if (ci) {
						this._traverse(ci, cb, state);
					}
				}
			}
			break;
		}
		}
	}

	/** @internal */
	_prepareValue(v: unknown, addIndirect?: boolean): unknown {
		if (v !== null && typeof v == 'object') {
			const o = v as { rid?: string, soft?: boolean, data?: unknown, action?: string };
			if (o.rid) {
				// Resource reference
				if (o.soft) {
					// Soft reference
					v = new ResRef(this, o.rid);
				} else {
					// Non-soft reference
					const ci = this.cache[o.rid];
					if (addIndirect) {
						ci.addIndirect();
					}
					v = ci.item;
				}
			} else if (hasOwn(o, 'data')) {
				// Data value
				v = o.data;
			} else if (o.action === 'delete') {
				v = undefined;
			} else {
				throw new Error("Invalid value: " + JSON.stringify(v));
			}
		}
		return v;
	}
}

export default ResClient;

/**
 * Tests if a value is a ResError.
 * @param o Value to test.
 * @returns True if the value is a ResError.
 */
export function isResError(o: unknown): o is ResError {
	return o instanceof ResError;
}
