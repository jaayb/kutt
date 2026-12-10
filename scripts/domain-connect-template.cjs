const example = require("../docs/domain-connect/example.com.cname.json");
const { hostName } = require("../server/utils/domain-connect");

const providerId = process.env.DOMAIN_CONNECT_PROVIDER_ID;
const providerName = process.env.DOMAIN_CONNECT_PROVIDER_NAME?.trim();
const serviceId = process.env.DOMAIN_CONNECT_SERVICE_ID || example.serviceId;
const syncPubKeyDomain = process.env.DOMAIN_CONNECT_PUBLIC_KEY_DOMAIN;

if (!hostName.test(providerId || "") || !providerName || !hostName.test(syncPubKeyDomain || "") ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(serviceId)) {
  process.stderr.write("Set DOMAIN_CONNECT_PROVIDER_ID, DOMAIN_CONNECT_PROVIDER_NAME, and DOMAIN_CONNECT_PUBLIC_KEY_DOMAIN to generate a provider template. DOMAIN_CONNECT_SERVICE_ID is optional.\n");
  process.exitCode = 1;
} else {
  process.stdout.write(JSON.stringify({ ...example, providerId, providerName, serviceId, syncPubKeyDomain }, null, 2) + "\n");
}
