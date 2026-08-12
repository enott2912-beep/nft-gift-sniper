declare module "telegram/tl/AllTLObjects.js" {
  export const tlobjects: Record<number, { fromReader(reader: unknown): unknown }>;
}
