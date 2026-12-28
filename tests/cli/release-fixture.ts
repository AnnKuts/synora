import { createHash } from 'node:crypto';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { DownloadEndpoints } from '../../src/cli/desktop/download.js';

export type ServerName = 'api' | 'github' | 'cdn' | 'foreign';

export type Handler = (request: IncomingMessage, response: ServerResponse) => void;

export interface Recorded {
  server: ServerName;
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
}

export interface Fixture {
  origin(name: ServerName): string;
  host(name: ServerName): string;
  endpoints(): DownloadEndpoints;
  route(name: ServerName, path: string, handler: Handler): void;
  requests: Recorded[];
  close(): Promise<void>;
}

const NAMES: ServerName[] = ['api', 'github', 'cdn', 'foreign'];

export function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function syntheticBytes(length: number, seed = 7): Buffer {
  const bytes = Buffer.alloc(length);
  let state = seed;
  for (let index = 0; index < length; index += 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    bytes[index] = state >>> 16;
  }
  return bytes;
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

export function sendBytes(
  response: ServerResponse,
  bytes: Buffer,
  { chunk = 50_000, length = true }: { chunk?: number; length?: boolean } = {},
): void {
  response.writeHead(200, {
    'content-type': 'application/octet-stream',
    ...(length ? { 'content-length': bytes.length } : {}),
  });
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    response.write(bytes.subarray(offset, offset + chunk));
  }
  response.end();
}

export function redirect(response: ServerResponse, location: string, status = 302): void {
  response.writeHead(status, { location, 'content-length': 0 });
  response.end();
}

export async function startFixture(): Promise<Fixture> {
  const routes = new Map<string, Handler>();
  const requests: Recorded[] = [];
  const sockets = new Set<Socket>();
  const servers = new Map<ServerName, Server>();
  const ports = new Map<ServerName, number>();
  for (const name of NAMES) {
    const server = createServer((request, response) => {
      const path = request.url ?? '/';
      requests.push({
        server: name,
        method: request.method ?? '',
        path,
        headers: request.headers,
      });
      const handler = routes.get(`${name} ${path}`);
      if (handler === undefined) {
        sendJson(response, 404, { message: 'Not Found' });
      } else {
        handler(request, response);
      }
    });
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.set(name, server);
    ports.set(name, (server.address() as AddressInfo).port);
  }
  const host = (name: ServerName): string => `127.0.0.1:${ports.get(name)}`;
  const origin = (name: ServerName): string => `http://${host(name)}`;
  return {
    origin,
    host,
    endpoints: () => ({
      releaseApi: `${origin('api')}/repos/AnnKuts/synora/releases/tags/`,
      apiHost: host('api'),
      assetHosts: [host('github'), host('cdn')],
      protocol: 'http:',
    }),
    route: (name, path, handler) => routes.set(`${name} ${path}`, handler),
    requests,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await Promise.all(
        [...servers.values()].map(
          (server) => new Promise<void>((resolve) => server.close(() => resolve())),
        ),
      );
    },
  };
}
