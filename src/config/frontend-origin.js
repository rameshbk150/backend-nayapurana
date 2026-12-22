import { networkInterfaces } from "node:os";
import env from "./env.js";

const frontendUrl = new URL(env.FRONTEND_URL);
const trustedOrigins = new Set([frontendUrl.origin]);
const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

if (env.NODE_ENV === "development" && loopbackHosts.includes(frontendUrl.hostname)) {
  const developmentUrl = new URL(frontendUrl);

  for (const host of loopbackHosts) {
    developmentUrl.hostname = host;
    trustedOrigins.add(developmentUrl.origin);
  }

  for (const addresses of Object.values(networkInterfaces())) {
    for (const { address, family, internal } of addresses ?? []) {
      if (family !== "IPv4" || internal) continue;
      developmentUrl.hostname = address;
      trustedOrigins.add(developmentUrl.origin);
    }
  }
}

export function isTrustedFrontendOrigin(origin) {
  return trustedOrigins.has(origin);
}

export function allowFrontendCors(origin, callback) {
  callback(null, isTrustedFrontendOrigin(origin));
}
