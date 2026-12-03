/**
 * Client implementation of the RES-Client Protocol.
 */

export { default as ResClient, isResError } from './class/ResClient.js';
export type {
	ResClientOptions,
	Resource,
	ResourceType,
	ModelFactory,
	CollectionFactory,
	WebSocketFactory,
	OnConnectCallback,
	BeforeTraceCallback,
	AfterTraceCallback,
} from './class/ResClient.js';
export { default as ResCollection } from './class/ResCollection.js';
export type {
	ResCollectionOptions,
	ResCollectionAddEvent,
	ResCollectionRemoveEvent,
	ResCollectionAddCallback,
	ResCollectionRemoveCallback,
} from './class/ResCollection.js';
export { default as ResModel } from './class/ResModel.js';
export type { ResModelOptions, ResModelChangeCallback } from './class/ResModel.js';
export { default as ResError } from './class/ResError.js';
export type { ResErrorData } from './class/ResError.js';
export { default as ResRef } from './class/ResRef.js';
export type { EventBus, EventCallback } from './class/EventBus.js';
export type { Definition, PropertyDefinition, PropertyType } from './class/obj.js';
