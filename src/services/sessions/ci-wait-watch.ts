/** The server's one CiWaitChecks; its frozen checks are kept beside the job store. */

import path from 'node:path';
import { CONFIG_DIR } from '../../utils/constants.js';
import { CiWaitChecks, ghWaitReads } from './ci-wait-checks.js';

let shared: CiWaitChecks | null = null;

export function ciWaitChecks(): CiWaitChecks {
  shared ??= new CiWaitChecks(ghWaitReads, path.join(CONFIG_DIR, 'ci-wait-checks.json'));
  return shared;
}
