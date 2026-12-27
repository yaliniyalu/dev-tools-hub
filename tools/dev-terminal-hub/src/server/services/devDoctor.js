import net from 'node:net';

const healthTimeoutMs = 3000;
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export function normalizeDoctorChecks(checks = []) {
  if (!Array.isArray(checks)) throw new Error('doctorChecks must be an array.');

  return checks.map((check, index) => {
    const name = typeof check?.name === 'string' ? check.name.trim() : '';
    const type = check?.type;
    if (type === 'port' && Number.isInteger(check.port) && check.port >= 1 && check.port <= 65535) {
      return { type, name: name || `TCP port ${check.port}`, port: check.port };
    }
    if (type === 'http' && typeof check.url === 'string') {
      const url = URL.parse(check.url);
      if (url && ['http:', 'https:'].includes(url.protocol) && localHosts.has(url.hostname) && !url.username && !url.password) {
        return { type, name: name || `${url.host}${url.pathname}`, url: url.href };
      }
    }
    throw new Error(`Invalid doctorChecks entry ${index + 1}. Use a port check with an integer from 1 to 65535 or an HTTP check with a loopback URL and no credentials.`);
  });
}

function probePort(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => socket.destroy());
    server.once('error', (error) => resolve(error.code));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(null)));
  });
}

async function checkPort(port) {
  // Windows can allow a wildcard bind alongside a listener on a specific address.
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
    const error = await probePort(port, host);
    if (error === 'EADDRINUSE') return { status: 'fail', detail: `TCP port ${port} is already in use.` };
    const ipv6Unavailable = host.includes(':') && ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(error);
    if (error && !ipv6Unavailable) return { status: 'fail', detail: `Could not bind TCP port ${port} (${error}).` };
  }
  return { status: 'pass', detail: `TCP port ${port} is available.` };
}

async function checkHttp(address) {
  const url = new URL(address);
  const target = `${url.origin}${url.pathname}`;
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(healthTimeoutMs) });
    await response.body?.cancel();
    return { status: response.ok ? 'pass' : 'fail', detail: `${target} returned HTTP ${response.status}.` };
  } catch (error) {
    if (error.name === 'TimeoutError') {
      return { status: 'fail', detail: `${target} timed out after ${healthTimeoutMs / 1000} seconds.` };
    }
    return { status: 'fail', detail: `Could not reach ${target}.` };
  }
}

export async function runDoctorChecks(checks) {
  const portProbes = new Map();
  return Promise.all(checks.map(async ({ type, name, port, url }) => {
    if (type === 'http') return { name, ...await checkHttp(url) };

    if (!portProbes.has(port)) portProbes.set(port, checkPort(port));
    return { name, ...await portProbes.get(port) };
  }));
}
