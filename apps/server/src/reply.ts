import { PassThrough, pipeline } from 'node:stream';
import type { Storage } from '@ats/storage';
import type { FastifyReply } from 'fastify';

/** Replies with an error status and the `{ error }` body the web app shows people. */
export const sendError = (reply: FastifyReply, status: number, error: string) =>
  reply.code(status).send({ error });

/**
 * Replies with a stored file, sending it on as it's read, so its first bytes don't wait for its
 * last ones. It's still read as fast as the store gives it, however slow the person's connection
 * (what's read ahead waits here): a few phones on slow networks would otherwise keep every
 * connection to the store busy, and everyone else waiting for one.
 */
export async function sendStored(reply: FastifyReply, storage: Storage, key: string) {
  const { body, size } = await storage.getStream(key).catch((err: unknown) => {
    // The caller already said how long to keep the file; an error isn't it, so it isn't kept.
    reply.removeHeader('cache-control').removeHeader('etag');
    throw err;
  });
  if (size === undefined) return reply.send(body);
  reply.header('content-length', size);
  const ahead = new PassThrough({ highWaterMark: Math.max(size, 64 * 1024) });
  // An error on either side ends both: the browser sees a broken download and tries again.
  pipeline(body, ahead, () => {});
  return reply.send(ahead);
}
