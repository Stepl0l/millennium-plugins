// Steam's own request for reading an inventory, Econ.GetInventoryItemsWithDescriptions. The client has the same
// message, but does not share it with plugins, so the few fields needed are described here. The numbers were
// checked against Steam's code; tests/steam_code.test.ts compares them with the installed client.

export interface InventoryRequest {
	steamid: string;
	appid: number;
	contextid: number;
	get_descriptions: boolean;
	language: string;
	start_assetid?: string;
	count: number;
}

function number(value: bigint): number[] {
	const out: number[] = [];
	for (; value > 127n; value >>= 7n) out.push(Number(value & 127n) | 128);
	return [...out, Number(value)];
}
const varint = (field: number, value: bigint | number) => [...number(BigInt(field << 3)), ...number(BigInt(value))];

export function encodeRequest(request: InventoryRequest): Uint8Array {
	const id = BigInt(request.steamid);
	const language = [...new TextEncoder().encode(request.language)];
	return new Uint8Array([
		(1 << 3) | 1, // steamid: eight bytes, lowest first
		...Array.from({ length: 8 }, (_, i) => Number((id >> BigInt(i * 8)) & 255n)),
		...varint(2, request.appid),
		...varint(3, request.contextid),
		...varint(4, request.get_descriptions ? 1 : 0),
		(5 << 3) | 2,
		...number(BigInt(language.length)),
		...language,
		...(request.start_assetid ? varint(8, BigInt(request.start_assetid)) : []),
		...varint(9, request.count),
	]);
}

type Field = [name: string, read: string | Schema, many?: boolean];
interface Schema {
	[field: number]: Field;
}

const TAG: Schema = { 2: ['category', 'readString'], 3: ['internal_name', 'readString'], 5: ['localized_tag_name', 'readString'] };
const ASSET: Schema = {
	3: ['assetid', 'readUint64String'],
	4: ['classid', 'readUint64String'],
	5: ['instanceid', 'readUint64String'],
	7: ['amount', 'readInt64String'],
};
const DESCRIPTION: Schema = {
	2: ['classid', 'readUint64String'],
	3: ['instanceid', 'readUint64String'],
	6: ['icon_url', 'readString'],
	9: ['tradable', 'readBool'],
	14: ['name', 'readString'],
	18: ['market_hash_name', 'readString'],
	25: ['marketable', 'readBool'],
	26: ['tags', TAG, true],
	28: ['market_fee_app', 'readInt32'],
};
const RESPONSE: Schema = {
	1: ['assets', ASSET, true],
	2: ['descriptions', DESCRIPTION, true],
	4: ['more_items', 'readBool'],
	5: ['last_assetid', 'readUint64String'],
	6: ['total_inventory_count', 'readUint32'],
};

function fill(schema: Schema, target: any, reader: any): any {
	while (reader.nextField() && !reader.isEndGroup()) {
		const field = schema[reader.getFieldNumber()];
		if (!field) {
			reader.skipField();
			continue;
		}
		const [name, read, many] = field;
		let value: any;
		if (typeof read === 'string') value = reader[read]();
		else reader.readMessage((value = {}), (into: any, inner: any) => fill(read, into, inner));
		if (many) (target[name] ??= []).push(value);
		else target[name] = value;
	}
	return target;
}

/** The two message types, in the shape Steam's connection expects. */
export class RequestMessage {
	constructor(private readonly fields?: InventoryRequest) {}
	static fromObject(fields: InventoryRequest): RequestMessage {
		return new RequestMessage(fields);
	}
	serializeBinary(): Uint8Array {
		if (!this.fields) throw new Error('empty request');
		return encodeRequest(this.fields);
	}
}
export class ResponseMessage {
	readonly fields: any = {};
	static deserializeBinaryFromReader(message: ResponseMessage, reader: any): ResponseMessage {
		fill(RESPONSE, message.fields, reader);
		return message;
	}
}
export const SCHEMAS = { TAG, ASSET, DESCRIPTION, RESPONSE };
