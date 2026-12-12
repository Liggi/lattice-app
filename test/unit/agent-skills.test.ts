/**
 * The skills Lattice ships to its sessions, written into the config dir so a
 * user's own skills folder is never touched.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudePluginDir, codexSkillsRoot, writeAgentSkills } from '../../src/services/infrastructure/agent-skills.js';

let root: string;

beforeEach(() => {
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agent skills ')), 'agent-skills');
});

afterEach(() => {
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

describe('agent skills', () => {
  it('writes the resume skill as a Claude plugin and a Codex skills root, naming this server\'s CLI', () => {
    writeAgentSkills("'/opt/my config/bin/lattice'", root);

    const plugin = JSON.parse(fs.readFileSync(path.join(claudePluginDir(root), '.claude-plugin', 'plugin.json'), 'utf-8'));
    expect(plugin.name).toBe('lattice');
    const claude = fs.readFileSync(path.join(claudePluginDir(root), 'skills', 'resume', 'SKILL.md'), 'utf-8');
    const codex = fs.readFileSync(path.join(codexSkillsRoot(root), 'lattice-resume', 'SKILL.md'), 'utf-8');
    expect(claude).toMatch(/^---\nname: resume\ndescription: ".+"\n---\n/);
    expect(codex).toMatch(/^---\nname: lattice-resume\n/);
    expect(claude).toContain("`'/opt/my config/bin/lattice' session search <word>`");
    expect(claude.split('---\n').slice(2).join('---\n')).toBe(codex.split('---\n').slice(2).join('---\n'));

    for (const skill of ['figures', 'project-state']) {
      const cSkill = fs.readFileSync(path.join(claudePluginDir(root), 'skills', skill, 'SKILL.md'), 'utf-8');
      const xSkill = fs.readFileSync(path.join(codexSkillsRoot(root), `lattice-${skill}`, 'SKILL.md'), 'utf-8');
      expect(cSkill).toMatch(new RegExp(`^---\\nname: ${skill}\\ndescription: ".+"\\n---\\n`));
      expect(xSkill).toMatch(new RegExp(`^---\\nname: lattice-${skill}\\n`));
      expect(cSkill).toContain("'/opt/my config/bin/lattice'");
    }
  });

  it('writes the skills plugins give after the shipped ones, as given', () => {
    writeAgentSkills('/x/lattice', root, [{ name: 'agent-messages', description: 'Use when the user wants to message a teammate.', body: 'Run `/x/lattice plugin agent-messages draft`.' }]);

    const claude = fs.readFileSync(path.join(claudePluginDir(root), 'skills', 'agent-messages', 'SKILL.md'), 'utf-8');
    expect(claude).toBe('---\nname: agent-messages\ndescription: "Use when the user wants to message a teammate."\n---\n\nRun `/x/lattice plugin agent-messages draft`.');
    expect(fs.existsSync(path.join(codexSkillsRoot(root), 'lattice-agent-messages', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(claudePluginDir(root), 'skills', 'resume', 'SKILL.md'))).toBe(true);
  });

  it('replaces what an earlier start wrote', () => {
    writeAgentSkills('/old/lattice', root);
    fs.writeFileSync(path.join(codexSkillsRoot(root), 'stale.md'), 'x');
    writeAgentSkills('/new/lattice', root);

    expect(fs.existsSync(path.join(codexSkillsRoot(root), 'stale.md'))).toBe(false);
    expect(fs.readFileSync(path.join(codexSkillsRoot(root), 'lattice-resume', 'SKILL.md'), 'utf-8')).not.toContain('/old/lattice');
  });
});
