import "./src/lib/env";
import type { NextConfig } from "next";

const config: NextConfig = { logging: { incomingRequests: false, serverFunctions: false, browserToTerminal: false } };

export default config;
