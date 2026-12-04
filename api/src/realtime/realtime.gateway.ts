import type { IncomingMessage } from 'node:http';
import { Logger } from '@nestjs/common';
import {
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { DictationServerEvent } from '@swasthyaiq/shared';
import { WebSocket } from 'ws';
import { AuthService } from '../auth/auth.service';
import { bearerToken } from '../auth/auth.guard';
import type { AuthUser } from '../auth/auth.decorators';
import { DictationService, type DictationRelay } from '../dictation/dictation.service';

export const WS_CLOSE_UNAUTHORISED = 4401;
export const WS_CLOSE_FORBIDDEN = 4403;

type AuthedSocket = WebSocket & { user?: AuthUser; dictation?: DictationRelay };

/** Token from "Authorization: Bearer …" (React Native supports headers) or ?access_token=… */
export function wsToken(req: IncomingMessage): string | undefined {
  const fromHeader = bearerToken(req.headers.authorization);
  if (fromHeader) return fromHeader;
  const url = new URL(req.url ?? '/', 'http://localhost');
  return url.searchParams.get('access_token') ?? undefined;
}

/**
 * WebSocket endpoint at /ws, authenticated exactly like HTTP (same token checks, doctor role
 * only). Carries the live dictation relay (DIG-56/57): dictation.start / audio / pause / stop.
 */
@WebSocketGateway({ path: '/ws' })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly log = new Logger(RealtimeGateway.name);

  constructor(
    private readonly auth: AuthService,
    private readonly dictations: DictationService,
  ) {}

  async handleConnection(client: AuthedSocket, req: IncomingMessage): Promise<void> {
    try {
      const user = await this.auth.authenticate(wsToken(req));
      if (user.role !== 'doctor') {
        client.close(WS_CLOSE_FORBIDDEN, 'doctor role required');
        return;
      }
      client.user = user;
      client.dictation = this.dictations.relay(user, (msg: DictationServerEvent) => {
        if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(msg));
      });
      client.send(JSON.stringify({ event: 'ready', data: { username: user.username } }));
    } catch {
      this.log.warn('rejected unauthenticated websocket');
      client.close(WS_CLOSE_UNAUTHORISED, 'unauthorised');
    }
  }

  handleDisconnect(client: AuthedSocket): void {
    void client.dictation?.close();
  }

  @SubscribeMessage('ping')
  ping(client: AuthedSocket): { event: string; data: { username: string | null; at: string } } {
    return { event: 'pong', data: { username: client.user?.username ?? null, at: new Date().toISOString() } };
  }

  @SubscribeMessage('dictation.start')
  start(client: AuthedSocket, data: unknown): void {
    void client.dictation?.start(data);
  }

  @SubscribeMessage('dictation.audio')
  audio(client: AuthedSocket, data: unknown): void {
    void client.dictation?.audio(data);
  }

  @SubscribeMessage('dictation.pause')
  pause(client: AuthedSocket): void {
    void client.dictation?.pause();
  }

  @SubscribeMessage('dictation.stop')
  stop(client: AuthedSocket): void {
    void client.dictation?.stop();
  }
}
