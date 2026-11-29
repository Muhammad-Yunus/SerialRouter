import dns from 'dns/promises';
import net from 'net';
import mqtt, { MqttClient } from 'mqtt';

const PRIVATE_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
]);

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
    if (lower.startsWith('fe80') || lower.startsWith('::ffff:127.') || lower.startsWith('::ffff:10.') || lower.startsWith('::ffff:192.168.') || lower.startsWith('::ffff:169.254.')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validateSafeExternalUrl(rawUrl: string, allowedProtocols: string[]): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Allowed: ${allowedProtocols.join(', ')}`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || PRIVATE_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Outbound connections to local or private hostnames are not permitted.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Outbound connections to loopback or private IP ranges are not permitted.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length) {
    throw new Error(`Could not resolve hostname: ${host}`);
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Resolved destination IP is in a private or reserved range.');
    }
  }
  return parsed;
}

export interface EchoEntry {
  id: string;
  receivedAt: number;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const echoBuffer: EchoEntry[] = [];
const MAX_ECHO = 200;

export function recordEchoPayload(method: string, headers: Record<string, string>, body: unknown): EchoEntry {
  const entry: EchoEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    receivedAt: Date.now(),
    method,
    headers,
    body,
  };
  echoBuffer.push(entry);
  if (echoBuffer.length > MAX_ECHO) {
    echoBuffer.shift();
  }
  return entry;
}

export function listEchoPayloads(): EchoEntry[] {
  return [...echoBuffer].reverse();
}

export function clearEchoPayloads(): void {
  echoBuffer.length = 0;
}

const mqttPool = new Map<string, { client: MqttClient; lastUsed: number }>();
const mqttConnecting = new Map<string, Promise<MqttClient>>();

function normalizeMqttBrokerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return trimmed;
  if (/^tcp:\/\//i.test(trimmed)) {
    return trimmed.replace(/^tcp:\/\//i, 'mqtt://');
  }
  if (/^(ssl|tls):\/\//i.test(trimmed)) {
    return trimmed.replace(/^(ssl|tls):\/\//i, 'mqtts://');
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    return /:8883(\/|$)/.test(trimmed) ? `mqtts://${trimmed}` : `mqtt://${trimmed}`;
  }
  return trimmed;
}

function getOrCreateMqttClient(brokerUrl: string): Promise<MqttClient> {
  const existing = mqttPool.get(brokerUrl);
  if (existing && existing.client.connected) {
    existing.lastUsed = Date.now();
    return Promise.resolve(existing.client);
  }

  if (existing) {
    existing.client.end(true);
    mqttPool.delete(brokerUrl);
  }

  const pending = mqttConnecting.get(brokerUrl);
  if (pending) return pending;

  const connectPromise = new Promise<MqttClient>((resolve, reject) => {
    const client = mqtt.connect(brokerUrl, {
      connectTimeout: 5000,
      reconnectPeriod: 0,
      clean: true,
      clientId: `serialrouter_${Math.random().toString(16).slice(2, 10)}`,
    });

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      mqttConnecting.delete(brokerUrl);
      client.end(true);
      reject(new Error('MQTT broker connection timed out after 5s.'));
    }, 5500);

    client.on('error', (err) => {
      mqttPool.delete(brokerUrl);
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        mqttConnecting.delete(brokerUrl);
        client.end(true);
        reject(err);
      }
    });

    client.on('close', () => {
      mqttPool.delete(brokerUrl);
    });

    client.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      mqttConnecting.delete(brokerUrl);
      mqttPool.set(brokerUrl, { client, lastUsed: Date.now() });
      resolve(client);
    });
  });

  mqttConnecting.set(brokerUrl, connectPromise);
  return connectPromise;
}

export async function publishMqttMessage(params: {
  brokerUrl: string;
  topic: string;
  payload: string;
  qos?: 0 | 1 | 2;
  retain?: boolean;
}): Promise<{ latencyMs: number; bytes: number }> {
  const normalizedBrokerUrl = normalizeMqttBrokerUrl(params.brokerUrl);
  const safeUrl = await validateSafeExternalUrl(normalizedBrokerUrl, ['mqtt:', 'mqtts:', 'ws:', 'wss:']);
  const topic = params.topic.trim();
  if (!topic || topic.length > 256) {
    throw new Error('MQTT topic must be between 1 and 256 characters.');
  }

  const started = Date.now();
  const client = await getOrCreateMqttClient(safeUrl.toString());

  await new Promise<void>((resolve, reject) => {
    client.publish(
      topic,
      params.payload,
      { qos: params.qos ?? 0, retain: Boolean(params.retain) },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });

  return {
    latencyMs: Date.now() - started,
    bytes: Buffer.byteLength(params.payload, 'utf8'),
  };
}
