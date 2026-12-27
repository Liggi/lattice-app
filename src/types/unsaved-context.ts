/** Why Claude could not save its history, to follow "could not save …"; empty when it gave no reason we know. */
export function unsavedContextReason(code: string | undefined): string {
  switch (code) {
    case 'ENOSPC': return ' because the disk was full';
    case 'EDQUOT': return ' because its disk quota was used up';
    case 'EACCES': return ' because it was not allowed to write to its folder';
    default: return '';
  }
}
