import fs from 'fs';

/**
 * Which data folder this is, as a mark to keep on things that belong to it.
 *
 * Renaming or moving the folder on its disk keeps the mark; every copy of it
 * (cp, ditto, rsync, a clone, a backup) has another. So data copied to try
 * something on a private server can be told from the original without looking
 * at the original, which may be unreadable or gone. A move to another disk or
 * machine writes new files, and looks like a copy.
 *
 * The inode alone is not enough: the top folder of every volume is inode 2,
 * and some filesystems give a deleted folder's inode to the next one made.
 * The creation time alone is not either: cp -p, ditto and rsync carry it over.
 */
export function dataFolderId(dir: string): string {
  const { ino, birthtimeNs } = fs.statSync(dir, { bigint: true });
  return `${ino}:${birthtimeNs}`;
}
