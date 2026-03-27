import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const cwdEnv = path.resolve(process.cwd(), ".env");
const rootEnv = path.resolve(process.cwd(), "..", ".env");
if (fs.existsSync(cwdEnv)) dotenv.config({ path: cwdEnv });
else if (fs.existsSync(rootEnv)) dotenv.config({ path: rootEnv });
else dotenv.config();

import { startServer } from "./server.js";

void startServer();

