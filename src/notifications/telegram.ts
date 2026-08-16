import TelegramBot from "node-telegram-bot-api";
import pino from "pino";
import { env } from "../config/env.js";

const logger = pino({ name: "notifications" });

let bot: TelegramBot | null = null;

export function giftUrl(slug: string): string {
  return `https://t.me/nft/${slug}`;
}

function getBot(): TelegramBot | null {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return null;
  }
  if (!bot) {
    bot = new TelegramBot(env.TELEGRAM_BOT_TOKEN, { polling: false });
  }
  return bot;
}

export async function sendNotification(message: string): Promise<void> {
  const activeBot = getBot();
  if (!activeBot) return;

  try {
    await activeBot.sendMessage(env.TELEGRAM_CHAT_ID, message);
  } catch (error) {
    logger.warn({ err: error }, "Failed to send Telegram notification");
  }
}