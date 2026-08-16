import { tlobjects } from "telegram/tl/AllTLObjects.js";

type BinaryReader = {
  readInt(signed?: boolean): number;
  readLong(signed?: boolean): { toString(): string };
  tgReadString(): string;
  tgReadObject(): unknown;
  tgReadVector(): unknown[];
};

type TlObject = Record<string, unknown> & {
  className: string;
};

const vectorConstructorId = 0x1cb5c415;

function uint32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return buffer;
}

function int32(value: number): Buffer {
  const buffer = Buffer.alloc(4);
  buffer.writeInt32LE(value, 0);
  return buffer;
}

function int64(value: string): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigInt64LE(BigInt(value), 0);
  return buffer;
}

function tgString(value: string): Buffer {
  const bytes = Buffer.from(value, "utf8");
  const lengthPrefix = bytes.length < 254 ? Buffer.from([bytes.length]) : Buffer.from([254, bytes.length & 255, (bytes.length >> 8) & 255, (bytes.length >> 16) & 255]);
  const paddingLength = (4 - ((lengthPrefix.length + bytes.length) % 4)) % 4;
  return Buffer.concat([lengthPrefix, bytes, Buffer.alloc(paddingLength)]);
}

function emptyVector(): Buffer {
  return Buffer.concat([uint32(vectorConstructorId), int32(0)]);
}

function readOptional<T>(flags: number, bit: number, read: () => T): T | undefined {
  return flags & (1 << bit) ? read() : undefined;
}

function readLongText(reader: BinaryReader): string {
  return reader.readLong().toString();
}

function readVector(reader: BinaryReader): unknown[] {
  let count = reader.readInt();
  if (count === 0x1cb5c415) {
    count = reader.readInt();
  }

  if (count > 0 && count < 1000) {
    const items: unknown[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const item = reader.tgReadObject();
        if (i === 0) {
          console.log("SUCCESSFULLY PARSED ITEM #0:", item);
        }
        items.push(item);
      } catch (err: any) {
        console.error(`Item #${i} parsing error:`, err.message || err);
        break; // if one item fails, the stream is corrupted anyway
      }
    }
    return items;
  }

  return [];
}

function registerTlObject(constructorId: number, className: string, fromReader: (reader: BinaryReader) => TlObject): void {
  const signedId = constructorId | 0;
  const unsignedId = constructorId >>> 0;
  const entry = {
    fromReader(reader: unknown) {
      return fromReader(reader as BinaryReader);
    },
  };
  tlobjects[signedId] = entry;
  tlobjects[unsignedId] = entry;
  if ((tlobjects as any) instanceof Map || typeof (tlobjects as any).set === "function") {
    (tlobjects as any).set(signedId, entry);
    (tlobjects as any).set(unsignedId, entry);
  }
  Object.defineProperty(entry, "name", { value: className });
}

export function ensureTlRegistered(): void {
  performTlRegistration();
}

registerTlObject(0x4793538a, "PeerUser", (reader) => ({
  className: "PeerUser",
  userId: readLongText(reader),
}));

registerTlObject(0x8f934f07, "User", (reader) => {
  const flags = reader.readInt();
  return {
    className: "User",
    id: readLongText(reader),
    flags,
  };
});

registerTlObject(0xaa888ead, "Channel", (reader) => {
  const flags = reader.readInt();
  return {
    className: "Channel",
    id: readLongText(reader),
    flags,
  };
});

registerTlObject(0xaaa88ead, "Channel", (reader) => {
  const flags = reader.readInt();
  return {
    className: "Channel",
    id: readLongText(reader),
    flags,
  };
});

registerTlObject(0xaaab8edd, "Channel", (reader) => {
  const flags = reader.readInt();
  return {
    className: "Channel",
    id: readLongText(reader),
    flags,
  };
});

registerTlObject(0x92448a42, "Channel", (reader) => {
  const flags = reader.readInt();
  return {
    className: "Channel",
    id: readLongText(reader),
    flags,
  };
});

function readSafeVector(reader: BinaryReader): unknown[] {
  try {
    return reader.tgReadVector();
  } catch (_e) {
    return [];
  }
}

registerTlObject(0x2ed82995, "payments.StarGifts", (reader) => ({
  className: "payments.StarGifts",
  hash: reader.readInt(),
  gifts: readVector(reader),
  chats: readVector(reader),
  users: readVector(reader),
}));

registerTlObject(0xa388a368, "payments.StarGiftsNotModified", () => ({
  className: "payments.StarGiftsNotModified",
}));

registerTlObject(0xcf0b801a, "StarGift", (reader) => {
  const flags = reader.readInt();
  return {
    className: "StarGift",
    limited: Boolean(flags & (1 << 0)),
    id: readLongText(reader),
    sticker: reader.tgReadObject(),
    stars: readLongText(reader),
    availabilityRemains: readOptional(flags, 1, () => reader.readInt()),
    availabilityTotal: readOptional(flags, 1, () => reader.readInt()),
    convertStars: readOptional(flags, 2, () => reader.readInt()),
    firstSaleDate: readOptional(flags, 3, () => reader.readInt()),
    lastSaleDate: readOptional(flags, 3, () => reader.readInt()),
    upgradeStars: readOptional(flags, 4, () => reader.readInt()),
  };
});

function readResaleStarGifts(reader: BinaryReader): TlObject {
  const flags = reader.readInt();
  const count = reader.readInt();
  const gifts = readVector(reader);
  const nextOffset = readOptional(flags, 0, () => reader.tgReadString());
  const attributes = readOptional(flags, 1, () => readSafeVector(reader));
  const attributesHash = readOptional(flags, 1, () => readLongText(reader));
  const chats = readSafeVector(reader);
  const counters = readOptional(flags, 2, () => readSafeVector(reader));
  const users = readSafeVector(reader);

  return {
    className: "payments.ResaleStarGifts",
    count,
    gifts,
    nextOffset: nextOffset ?? "",
    attributes,
    attributesHash,
    chats,
    counters,
    users,
  };
}

function readStarGiftUnique(reader: BinaryReader): TlObject {
  const flags = reader.readInt();
  const id = readLongText(reader);
  // Note: 0x6411db89 does NOT have giftId
  const title = reader.tgReadString();
  const slug = reader.tgReadString();
  const num = reader.readInt();
  const ownerId = readOptional(flags, 0, () => reader.tgReadObject());
  const ownerName = readOptional(flags, 1, () => reader.tgReadString());
  const ownerAddress = readOptional(flags, 2, () => reader.tgReadString());
  
  const attributes = readSafeVector(reader);
  
  const availabilityIssued = reader.readInt();
  const availabilityTotal = reader.readInt();
  
  const giftAddress = readOptional(flags, 3, () => reader.tgReadString());
  
  const resellStars = readOptional(flags, 4, () => readLongText(reader));
  
  const releasedBy = readOptional(flags, 5, () => reader.tgReadObject());
  const valueAmount = readOptional(flags, 8, () => readLongText(reader));
  const valueCurrency = readOptional(flags, 8, () => reader.tgReadString());
  const themePeer = readOptional(flags, 10, () => reader.tgReadObject());

  return {
    className: "StarGiftUnique",
    flags,
    requirePremium: Boolean(flags & (1 << 6)),
    id,
    title,
    slug,
    num,
    ownerId,
    ownerName,
    ownerAddress,
    attributes,
    availabilityIssued,
    availabilityTotal,
    giftAddress,
    resellStars,
    releasedBy,
    valueAmount,
    valueCurrency,
    themePeer,
  };
}

registerTlObject(0x85f0a9cd, "StarGiftUnique", readStarGiftUnique);
registerTlObject(0x6411db89, "StarGiftUnique", readStarGiftUnique);
registerTlObject(0x8d86908e, "StarGiftUnique", readStarGiftUnique);
registerTlObject(0x917c9449, "StarGiftUnique", readStarGiftUnique);
registerTlObject(0x4346530f, "StarGiftUnique", readStarGiftUnique);
function readStarGiftAttributeBackdrop(reader: BinaryReader): TlObject {
  const name = reader.tgReadString();
  const backdropId = reader.readInt();
  const centerColor = reader.readInt();
  const edgeColor = reader.readInt();
  const patternColor = reader.readInt();
  const textColor = reader.readInt();
  const rarityPermille = reader.readInt();

  return {
    className: "StarGiftAttributeBackdrop",
    name,
    backdropId,
    centerColor,
    edgeColor,
    patternColor,
    textColor,
    rarityPermille,
  };
}

registerTlObject(0x9f2504e4, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
registerTlObject(0x47228e69, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
registerTlObject(0x47200269, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
registerTlObject(0x47200e69, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);

registerTlObject(0x838d468e, "StarsAmount", (reader) => ({
  className: "StarsAmount",
  amount: readLongText(reader),
}));

registerTlObject(0x884428e4, "StarsAmount", (reader) => ({
  className: "StarsAmount",
  amount: readLongText(reader),
}));

function readStarGiftAttributeModel(reader: BinaryReader): TlObject {
  const name = reader.tgReadString();
  const document = reader.tgReadObject();
  const rarityPermille = reader.readInt();

  return {
    className: "StarGiftAttributeModel",
    name,
    document,
    rarityPermille,
  };
}

function readStarGiftAttributePattern(reader: BinaryReader): TlObject {
  const name = reader.tgReadString();
  const document = reader.tgReadObject();
  const rarityPermille = reader.readInt();

  return {
    className: "StarGiftAttributePattern",
    name,
    document,
    rarityPermille,
  };
}

registerTlObject(0x565251e2, "StarGiftAttributeModel", readStarGiftAttributeModel);
registerTlObject(0x479d8093, "StarGiftAttributeModel", readStarGiftAttributeModel);

registerTlObject(0x4e7085ea, "StarGiftAttributePattern", readStarGiftAttributePattern);

registerTlObject(0x67af9216, "Document", (reader) => {
  const flags = reader.readInt();
  return {
    className: "Document",
    id: readLongText(reader),
    accessHash: readLongText(reader),
    fileReference: reader.tgReadString(),
    date: reader.readInt(),
    mimeType: reader.tgReadString(),
    size: readLongText(reader),
    thumbs: readOptional(flags, 0, () => readVector(reader)),
    videoThumbs: readOptional(flags, 1, () => readVector(reader)),
    dcId: reader.readInt(),
    attributes: readVector(reader),
  };
});



registerTlObject(0x36437737, "StarGiftAttributeRarity", (reader) => ({
  className: "StarGiftAttributeRarity",
  name: reader.tgReadString(),
  permille: reader.readInt(),
}));
registerTlObject(0x525f6454, "StarGiftAttributeRarity", (reader) => ({
  className: "StarGiftAttributeRarity",
  name: reader.tgReadString(),
  permille: reader.readInt(),
}));

registerTlObject(0xdbce6389, "StarGiftAttributeRarityUncommon", () => ({ className: "StarGiftAttributeRarityUncommon" }));
registerTlObject(0xf08d516b, "StarGiftAttributeRarityRare", () => ({ className: "StarGiftAttributeRarityRare" }));
registerTlObject(0x78fbf3a8, "StarGiftAttributeRarityEpic", () => ({ className: "StarGiftAttributeRarityEpic" }));
registerTlObject(0xcef7e7a8, "StarGiftAttributeRarityLegendary", () => ({ className: "StarGiftAttributeRarityLegendary" }));

export class InputInvoiceStarGiftResale {
  readonly CONSTRUCTOR_ID = 0xc39f5324;
  readonly classType = "constructor";
  readonly className = "InputInvoiceStarGiftResale";

  constructor(
    private readonly args: {
      slug: string;
      toId: { getBytes(): Buffer };
    },
  ) {}

  getBytes(): Buffer {
    return Buffer.concat([
      uint32(this.CONSTRUCTOR_ID),
      int32(0),
      tgString(this.args.slug),
      this.args.toId.getBytes(),
    ]);
  }
}

export function buildResaleInvoice(
  slug: string,
  toId: { getBytes(): Buffer },
): InputInvoiceStarGiftResale {
  return new InputInvoiceStarGiftResale({ slug, toId });
}

export class GetResaleStarGiftsRequest {
  readonly CONSTRUCTOR_ID = 0x7a5fa236;
  readonly SUBCLASS_OF_ID = 0x4efa0e38;
  readonly classType = "request";
  readonly className = "payments.GetResaleStarGifts";

  constructor(
    private readonly args: {
      giftId: string;
      offset: string;
      limit: number;
      sortByPrice?: boolean;
      starsOnly?: boolean;
    },
  ) {}

  getBytes(): Buffer {
    let flags = 0;

    if (this.args.sortByPrice) {
      flags |= 1 << 1;
    }

    if (this.args.starsOnly) {
      flags |= 1 << 5;
    }

    return Buffer.concat([
      uint32(this.CONSTRUCTOR_ID),
      int32(flags),
      int64(this.args.giftId),
      tgString(this.args.offset),
      int32(this.args.limit),
    ]);
  }

  readResult(reader: BinaryReader): unknown {
    return reader.tgReadObject();
  }

  async resolve(): Promise<void> {}
}

export class GetStarGiftsRequest {
  readonly CONSTRUCTOR_ID = 0xc4563590;
  readonly SUBCLASS_OF_ID = 0x4efa0e38;
  readonly classType = "request";
  readonly className = "payments.GetStarGifts";

  constructor(private readonly args: { hash?: number } = {}) {}

  getBytes(): Buffer {
    return Buffer.concat([
      uint32(this.CONSTRUCTOR_ID),
      int32(this.args.hash ?? 0),
    ]);
  }

  readResult(reader: BinaryReader): unknown {
    return reader.tgReadObject();
  }

  async resolve(): Promise<void> {}
}

export function performTlRegistration(): void {
  registerTlObject(0x7a5fa236, "payments.GetResaleStarGifts", () => ({ className: "payments.GetResaleStarGifts" }));
  registerTlObject(0x947a12df, "payments.ResaleStarGifts", readResaleStarGifts);
  
  registerTlObject(0x85f0a9cd, "StarGiftUnique", readStarGiftUnique);
  registerTlObject(0x6411db89, "StarGiftUnique", readStarGiftUnique);
  registerTlObject(0x8d86908e, "StarGiftUnique", readStarGiftUnique);
  registerTlObject(0x917c9449, "StarGiftUnique", readStarGiftUnique);
  registerTlObject(0x4346530f, "StarGiftUnique", readStarGiftUnique);

  registerTlObject(0x9f2504e4, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
  registerTlObject(0x47228e69, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
  registerTlObject(0xd93d859c, "StarGiftAttributeBackdrop", readStarGiftAttributeBackdrop);
  
  registerTlObject(0x565251e2, "StarGiftAttributeModel", readStarGiftAttributeModel);
  registerTlObject(0x479d8093, "StarGiftAttributeModel", readStarGiftAttributeModel);
  registerTlObject(0x39d99013, "StarGiftAttributeModel", readStarGiftAttributeModel);
  
  registerTlObject(0x13acff19, "StarGiftAttributePattern", readStarGiftAttributePattern);
  registerTlObject(0xe0bff26c, "StarGiftAttributeOriginalDetails", (reader) => {
    const flags = reader.readInt();
    const senderId = readOptional(flags, 0, () => reader.tgReadObject());
    const recipientId = reader.tgReadObject();
    const date = reader.readInt();
    const message = readOptional(flags, 1, () => reader.tgReadObject());
    return {
      className: "StarGiftAttributeOriginalDetails",
      flags,
      senderId,
      recipientId,
      date,
      message,
    };
  });

  registerTlObject(0xb54b5acf, "PeerColor", (reader) => {
    const flags = reader.readInt();
    const color = readOptional(flags, 0, () => reader.readInt());
    const backgroundEmojiId = readOptional(flags, 1, () => readLongText(reader));
    return { className: "PeerColor", flags, color, backgroundEmojiId };
  });

  registerTlObject(0x48aaae3c, "StarGiftAttributeIdModel", (reader) => ({ className: "StarGiftAttributeIdModel", documentId: readLongText(reader) }));
  registerTlObject(0x4a162433, "StarGiftAttributeIdPattern", (reader) => ({ className: "StarGiftAttributeIdPattern", documentId: readLongText(reader) }));
  registerTlObject(0x1f01c757, "StarGiftAttributeIdBackdrop", (reader) => ({ className: "StarGiftAttributeIdBackdrop", backdropId: reader.readInt() }));
  
  registerTlObject(0x2eb1b658, "StarGiftAttributeCounter", (reader) => ({ className: "StarGiftAttributeCounter", attribute: reader.tgReadObject(), count: reader.readInt() }));
}
