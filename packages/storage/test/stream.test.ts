import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../src/index.ts';

describe('reading an object as it arrives', () => {
  it('gives its bytes and how many there are', async () => {
    const storage = createMemoryStorage();
    await storage.put('a/b', new Uint8Array([1, 2, 3]), 'application/octet-stream');
    const { body, size } = await storage.getStream('a/b');
    const read: Buffer[] = [];
    for await (const part of body) read.push(part as Buffer);
    expect([...Buffer.concat(read)]).toEqual([1, 2, 3]);
    expect(size).toBe(3);
  });

  it('gives an empty object as no bytes, and says when there is none', async () => {
    const storage = createMemoryStorage();
    await storage.put('empty', new Uint8Array(), 'application/octet-stream');
    const { body, size } = await storage.getStream('empty');
    let bytes = 0;
    for await (const part of body) bytes += (part as Buffer).length;
    expect([bytes, size]).toEqual([0, 0]);
    await expect(storage.getStream('missing')).rejects.toThrow('No such key');
  });
});
