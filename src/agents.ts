/**
 * Agents offered for a new workspace, by Orca's ids. Only those that tell Orca when they finish
 * (its `HOOK_SOURCE_BY_PATHNAME`), because that is what starts the pull request and the Taiga report.
 */
export const AGENTS: readonly { value: string; label: string }[] = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'OpenCode' },
  { value: 'pi', label: 'Pi' },
  { value: 'gemini', label: 'Gemini CLI' },
  { value: 'cursor', label: 'Cursor' },
  { value: 'copilot', label: 'GitHub Copilot' },
  { value: 'amp', label: 'Amp' },
  { value: 'antigravity', label: 'Antigravity' },
  { value: 'codebuddy', label: 'CodeBuddy' },
  { value: 'command-code', label: 'Command Code' },
  { value: 'dsh', label: 'DeepSeek Harness' },
  { value: 'devin', label: 'Devin' },
  { value: 'droid', label: 'Droid' },
  { value: 'grok', label: 'Grok' },
  { value: 'hermes', label: 'Hermes' },
  { value: 'jcode', label: 'Jcode' },
  { value: 'kimi', label: 'Kimi' },
  { value: 'kiro', label: 'Kiro' },
  { value: 'mimo-code', label: 'MiMo Code' },
  { value: 'muse', label: 'Muse' },
  { value: 'omp', label: 'OMP' },
  { value: 'opencode2', label: 'OpenCode 2' },
  { value: 'prime-agent', label: 'Prime Agent' },
  { value: 'qoder', label: 'Qoder CLI' },
  { value: 'qoder-cn', label: 'Qoder CLI China' },
  { value: 'qwen-code', label: 'Qwen Code' },
  { value: 'zcode', label: 'ZCode' }
]
