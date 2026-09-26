import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockEnv, mockSendMessage } = vi.hoisted(() => {
  const mockEnv = {
    TELEGRAM_BOT_TOKEN: "",
    TELEGRAM_CHAT_ID: "",
  };
  const mockSendMessage = vi.fn();
  return { mockEnv, mockSendMessage };
});

vi.mock("node-telegram-bot-api", () => {
  return {
    default: vi.fn(function () {
      return {
        sendMessage: mockSendMessage,
      };
    }),
  };
});

vi.mock("../../src/config/env.js", () => ({
  env: mockEnv,
}));

import { giftUrl, sendNotification } from "../../src/notifications/telegram.js";

describe("Notifications: Telegram Bot API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.TELEGRAM_BOT_TOKEN = "";
    mockEnv.TELEGRAM_CHAT_ID = "";
  });

  it("giftUrl should format direct NFT link correctly", () => {
    expect(giftUrl("durov-cap-123")).toBe("https://t.me/nft/durov-cap-123");
  });

  it("sendNotification should do nothing if bot credentials are not set", async () => {
    await sendNotification("Test alert");
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("sendNotification should send message when credentials are provided", async () => {
    mockEnv.TELEGRAM_BOT_TOKEN = "123:ABC";
    mockEnv.TELEGRAM_CHAT_ID = "999";
    mockSendMessage.mockResolvedValueOnce({ message_id: 1 });

    await sendNotification("High profit gift alert!");

    expect(mockSendMessage).toHaveBeenCalledWith(
      "999",
      "High profit gift alert!",
    );
  });

  it("sendNotification should catch and suppress send errors without throwing", async () => {
    mockEnv.TELEGRAM_BOT_TOKEN = "123:ABC";
    mockEnv.TELEGRAM_CHAT_ID = "999";
    mockSendMessage.mockRejectedValueOnce(new Error("Telegram API Network Error"));

    await expect(sendNotification("Failed alert")).resolves.toBeUndefined();
  });
});
