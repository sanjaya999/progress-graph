#!/usr/bin/env bash
set -euo pipefail

# Installs upstream pstack (cursor/plugins/pstack) locally into .pstack/
# and symlinks it into .agents/skills, .claude/skills, and .cursor/skills.
TMP_CLONE="$(mktemp -d)"
trap 'rm -rf "$TMP_CLONE"' EXIT

git clone --depth 1 --filter=blob:none --sparse https://github.com/cursor/plugins.git "$TMP_CLONE" >/dev/null 2>&1
git -C "$TMP_CLONE" sparse-checkout set pstack >/dev/null 2>&1

rm -rf .pstack .agents/skills .claude/skills .cursor/skills
cp -R "$TMP_CLONE/pstack" .pstack
mkdir -p .agents .claude .cursor
ln -s ../.pstack/skills .agents/skills
ln -s ../.pstack/skills .claude/skills
ln -s ../.pstack/skills .cursor/skills

echo "Installed pstack locally into .pstack/ and linked .agents/skills, .claude/skills, .cursor/skills."
