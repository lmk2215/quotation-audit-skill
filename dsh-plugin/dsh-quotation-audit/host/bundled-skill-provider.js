import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN_ROOT } from './runtime-bridge.js';

const PROVIDER_NAME = 'dsh-quotation-audit';
const SKILL_ID = 'quotation-audit';
const SKILL_DIR = path.join(PLUGIN_ROOT, 'skills', SKILL_ID);
const SKILL_MD_PATH = path.join(SKILL_DIR, 'SKILL.md');

function splitFrontmatter(markdownText) {
  const normalized = String(markdownText || '').replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { name: SKILL_ID, description: '', body: normalized.trim() };
  }
  const headerBlock = match[1];
  const body = match[2].trim();

  let name = SKILL_ID;
  const nameMatch = headerBlock.match(/^name:\s*(.+)$/m);
  if (nameMatch) {
    name = nameMatch[1].trim().replace(/^["']|["']$/g, '');
  }

  let description = '';
  const foldedMatch = headerBlock.match(/^description:\s*>-\s*\n((?:[ \t]+.+\n?)+)/m);
  if (foldedMatch) {
    description = foldedMatch[1]
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' ');
  } else {
    const inlineDesc = headerBlock.match(/^description:\s*(.+)$/m);
    if (inlineDesc) {
      description = inlineDesc[1].trim().replace(/^["']|["']$/g, '');
    }
  }

  return { name, description, body };
}

function loadBundledSkillRecord() {
  if (!fs.existsSync(SKILL_MD_PATH)) {
    return null;
  }
  const rawContent = fs.readFileSync(SKILL_MD_PATH, 'utf8');
  const { name, description, body } = splitFrontmatter(rawContent);
  return {
    name,
    description,
    content: body,
    baseDir: SKILL_DIR,
    filePath: SKILL_MD_PATH,
  };
}

export function registerBundledAuditSkill(skCtx) {
  return skCtx.skills.registerProvider(() => ({
    name: PROVIDER_NAME,
    async list() {
      const rec = loadBundledSkillRecord();
      if (!rec) return [];
      return [
        {
          name: rec.name,
          description: rec.description,
          invocation: { modelInvocable: true, userInvocable: true },
          provider: PROVIDER_NAME,
          source: 'bundled',
          resourceBase: { kind: 'directory', path: rec.baseDir },
          rank: 350,
          locator: rec.filePath,
          path: rec.filePath,
        },
      ];
    },
    async get(candidate) {
      const targetName = typeof candidate === 'string' ? candidate : candidate?.name;
      if (targetName && targetName !== SKILL_ID) {
        return undefined;
      }
      const rec = loadBundledSkillRecord();
      if (!rec) return undefined;
      return {
        name: rec.name,
        description: rec.description,
        invocation: { modelInvocable: true, userInvocable: true },
        provider: PROVIDER_NAME,
        source: 'bundled',
        resourceBase: { kind: 'directory', path: rec.baseDir },
        path: rec.filePath,
        content: rec.content,
      };
    },
  }));
}
