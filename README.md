# @sysarb/resclient

TypeScript client implementing the [RES-Client Protocol](https://resgate.io/docs/specification/res-client-protocol/), used to connect to [Resgate](https://resgate.io) over WebSocket and keep data synchronized in real-time.

Forked from [resgateio/resclient](https://github.com/resgateio/resclient).

## Installation

The package is published to GitHub Packages. With `.npmrc` pointing the `@sysarb` scope at `https://npm.pkg.github.com`:

```sh
npm install @sysarb/resclient
```

## Usage

```typescript
import { ResClient, ResModel, isResError } from '@sysarb/resclient';

const client = new ResClient('wss://api.example.com/ws');

const model = await client.get<ResModel & { message: string }>('example.mymodel');
console.log(model.message);

const onChange = (changed: Record<string, unknown>) => {
	console.log("New message: " + model.message, "old values:", changed);
};
model.on('change', onChange);
// Stop listening. The resource is unsubscribed after the unsubscribe delay.
model.off('change', onChange);

try {
	const result = await client.call<{ id: string }>('example.mymodel', 'doSomething', { foo: "bar" });
} catch (err) {
	if (isResError(err)) {
		console.error(err.code, err.message);
	}
}
```

The constructor also takes a WebSocket factory, which is needed in Node.js:

```typescript
import WebSocket from 'isomorphic-ws';

const client = new ResClient(() => new WebSocket('ws://localhost:8080'));
```

### Main API

| | |
| --- | --- |
| `client.connect()` / `client.disconnect()` | Connect explicitly. Requests connect automatically when needed. |
| `client.get(rid)` | Get and subscribe to a model or collection. Resolves to a `ResError` for error resources. |
| `client.call(rid, method, params)` | Call a method. Resolves to the payload, or to the resource if the response is a resource. |
| `client.authenticate(rid, method, params)` | Call an auth method. |
| `client.setModel(rid, props)` | Call `set` on a model. Properties set to `undefined` are deleted. |
| `client.on(event, handler)` | Client events: `connect`, `disconnect`, `connectError`, `error`. |
| `client.registerModelType(pattern, factory)` | Use a custom factory for models matching a pattern (`*` and `>` wildcards). |
| `client.registerCollectionType(pattern, factory)` | Same, for collections. |
| `model.on('change', handler)` | Listen to model changes. The handler receives the old values of changed properties. |
| `collection.on('add' \| 'remove', handler)` | Listen to collection changes. The handler receives `{ item, idx }`. |

### Options

`new ResClient(hostUrlOrFactory, options)`:

| Option | Default | Description |
| --- | --- | --- |
| `onConnect` | | Called with the client on connect, before the connect promise resolves. May return a promise. |
| `namespace` | `'resclient'` | Event bus namespace. |
| `reconnectDelay` | `3000` | Milliseconds between reconnect attempts. |
| `subscribeStaleDelay` | `2000` | Milliseconds until resubscribing to a stale resource. `0` disables. |
| `subscribeRetryDelay` | `10000` | Milliseconds between retries after a failed stale subscribe. `0` disables. |
| `unsubscribeDelay` | `5000` | Milliseconds between the last listener being removed and the resource being unsubscribed. |
| `debug` | `false` | Log all WebSocket traffic with `console.debug`. |
| `onBeforeTrace` | | Called with the request ID before each request is sent. The return value is sent as the request's `tracing` property. |
| `onAfterTrace` | | Called with a success flag and the request ID when a response is received. |
| `eventBus` | shared instance | Event bus used for all events. |

## Development

```sh
npm install
npm test          # lint, typecheck and run the tests
npm run coverage  # run the tests with a coverage report
npm run build     # build es/ (ES modules), lib/ (CommonJS), types/ (declarations) and dist/ (UMD)
```
