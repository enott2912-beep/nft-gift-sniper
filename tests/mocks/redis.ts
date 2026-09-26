import { vi } from "vitest";

export function createMockRedis() {
  const store = new Map<string, string>();

  const multiMock = {
    incrby: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([["ok", 1], ["ok", 1]]),
  };

  const redisMock = {
    store,
    get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: vi.fn((key: string, value: string, ...args: unknown[]) => {
      // Handle NX
      const nxIndex = args.indexOf("NX");
      if (nxIndex !== -1 && store.has(key)) {
        return Promise.resolve(null);
      }
      store.set(key, String(value));
      return Promise.resolve("OK");
    }),
    del: vi.fn((key: string) => {
      const existed = store.delete(key);
      return Promise.resolve(existed ? 1 : 0);
    }),
    multi: vi.fn(() => multiMock),
    quit: vi.fn().mockResolvedValue("OK"),
    reset: () => {
      store.clear();
      vi.clearAllMocks();
    },
  };

  return { redisMock, multiMock };
}
