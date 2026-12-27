/**
 * Codex loads a skill for any `$name` in a message, so a quoted shell variable
 * named like a skill has to be opted out, and a real request must not be.
 */

import { describe, expect, it } from 'vitest';
import { NOT_A_SKILL_PATH, skillsAskedFor, unaskedSkillItems } from '../../src/harness/codex-quoted-skills.js';
import { workerPermissionText } from '../../src/services/sessions/worker-permission-delivery.js';
import type { PermissionRequest } from '../../src/types/index.js';

const items = (...texts: string[]) => unaskedSkillItems(texts, skillsAskedFor(texts));
const optedOut = (...texts: string[]) => items(...texts).map((item) => item.name);

describe('names a message only quotes', () => {
  it('opts out a name found only in a code block', () => {
    expect(items('Look:\n```sh\nfor q in *.md; do grep -c todo "$q"; done\n```\nIs it safe?'))
      .toEqual([{ type: 'skill', name: 'q', path: NOT_A_SKILL_PATH }]);
    expect(optedOut('~~~\necho $q $other-name $q\n~~~')).toEqual(['q', 'other-name']);
    expect(optedOut('```\r\necho $q\r\n```\r\n')).toEqual(['q']);
  });

  it('leaves a request alone, also when the same name is quoted', () => {
    expect(optedOut('Use $q for this.')).toEqual([]);
    expect(optedOut('Use `$q` for this.')).toEqual([]);
    expect(optedOut('Use [$q](/skills/q/SKILL.md).')).toEqual([]);
    expect(optedOut('```\necho $q $r\n```\nNow use $q.')).toEqual(['r']);
    expect(optedOut('```\necho $q\n```', 'Use $q for the file.')).toEqual([]);
  });

  it('takes a block to end only at its own fence, and one never closed as prose', () => {
    expect(optedOut('````\n```\necho $q\n```\n$r\n````\nUse $s.')).toEqual(['q', 'r']);
    expect(optedOut('```\necho $q\n\nUse $s.')).toEqual([]);
  });
});

describe('a worker permission request', () => {
  const request = (command: string, reason?: string) => workerPermissionText(
    { id: 'p1', toolName: 'Bash', toolInput: { command }, coordinator: 'conv-front', reason } as unknown as PermissionRequest,
    'conv-worker',
    'lattice',
  );

  it('asks for no skill, whatever its command and the reason given name', () => {
    const command = 'rm -f -- "$q/$file"';
    const reason = 'rm on a possibly empty variable path: "$q/$file" in `rm -f -- "$q/$file"`';
    const text = request(command, reason);
    expect(text).toContain(`\n${command}\n`);
    expect(text).toContain(`\n${reason}\n`);
    expect(optedOut(text)).toEqual(['q', 'file']);
  });

  it('keeps a command that holds code blocks whole and inside its own', () => {
    const command = 'cat > a.md <<EOF\n```\n$q\n```\nEOF\necho $r';
    const text = request(command);
    expect(text).toContain(`\n\`\`\`\`\n${command}\n\`\`\`\`\n`);
    expect(optedOut(`${text}\n\nThen use $s.`)).toEqual(['q', 'r']);
  });
});
