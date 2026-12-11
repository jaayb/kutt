const { Resolver } = require("node:dns").promises;
const { BlockList, isIP } = require("node:net");

const blocked = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3]
]) blocked.addSubnet(network, bits);
blocked.addAddress("168.63.129.16");

async function publicIPv4(hostname, dnsServer) {
  // Resolve public IPv4 addresses once, then pin the connection to the checked address.
  const resolver = new Resolver({ timeout: 1000, tries: 1 });
  if (dnsServer) resolver.setServers([dnsServer]);
  const addresses = isIP(hostname) === 4 ? [hostname] : await resolver.resolve4(hostname);
  if (!addresses.length || addresses.some(address => blocked.check(address))) return;

  return addresses[0];
}

module.exports = publicIPv4;
