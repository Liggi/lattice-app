import { localImageUrl } from '../MessageList/MessageItem';

/**
 * Where to load an image an agent showed: only ever Lattice's image route,
 * which decides what may be read. An address on another site, or anywhere
 * else on this one, is not fetched.
 */
export function sharedImageUrl(path: string, version: string): string | undefined {
  const url = localImageUrl(path, version);
  return url?.startsWith('/api/images?') ? url : undefined;
}
