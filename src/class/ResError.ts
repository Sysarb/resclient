/**
 * Error object as sent by the RES API.
 */
export interface ResErrorData {
	code?: string;
	message?: string;
	data?: unknown;
}

/**
 * ResError represents a RES API error.
 */
class ResError {

	/** Resource ID of the resource the error relates to. */
	rid: string;
	/** Request method, if the error was the result of a request. */
	declare method?: string;
	/** Request parameters, if the error was the result of a request. */
	declare params?: unknown;

	/** @internal */
	declare _code: string;
	/** @internal */
	declare _message: string;
	/** @internal */
	declare _data: unknown;

	constructor(rid: string, method?: string | null, params?: unknown) {
		this.rid = rid;
		if (method) {
			this.method = method;
			this.params = params;
		}
	}

	/**
	 * Initializes the error with an error object.
	 * Should only be called by the ResClient instance.
	 * @internal
	 */
	__init(err: ResErrorData | null | undefined): this {
		err = err || {};
		this._code = err.code || 'system.unknownError';
		this._message = err.message || `Unknown error`;
		this._data = err.data;
		return this;
	}

	/**
	 * Error code
	 */
	get code(): string {
		return this._code;
	}

	/**
	 * Error message
	 */
	get message(): string {
		return this._message;
	}

	/**
	 * Error data object
	 */
	get data(): unknown {
		return this._data;
	}

	/**
	 * Error resource ID
	 * @returns Resource ID
	 */
	getResourceId(): string {
		return this.rid;
	}
}

export default ResError;
