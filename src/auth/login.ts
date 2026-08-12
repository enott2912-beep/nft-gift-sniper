import "dotenv/config";
import input from "input";
import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { z } from "zod";

const LoginEnvSchema = z.object({
  TELEGRAM_API_ID: z.coerce.number().int().positive(),
  TELEGRAM_API_HASH: z.string().min(1),
});

const parsed = LoginEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid Telegram login configuration:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const session = new StringSession("");
const client = new TelegramClient(session, parsed.data.TELEGRAM_API_ID, parsed.data.TELEGRAM_API_HASH, {
  connectionRetries: 5,
});

await client.start({
  phoneNumber: async () => input.text("Phone number:"),
  phoneCode: async () => input.text("Login code:"),
  password: async () => input.password("Two-step password:"),
  onError: (error) => {
    console.error("Telegram login error:", error.message);
  },
});

console.log("TELEGRAM_SESSION_STRING=");
console.log(client.session.save());
await client.disconnect();
