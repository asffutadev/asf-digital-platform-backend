import type { IMailerAdapter } from "./mailerAdapter.interface.js";
import { ConsoleMailerAdapter } from "./consoleMailerAdapter.js";
import { ResendMailerAdapter } from "./resendMailerAdapter.js";
import { env } from "../../config/env.config.js";

export const mailer: IMailerAdapter = env.NODE_ENV === "production"
  ? new ResendMailerAdapter()
  : new ConsoleMailerAdapter();