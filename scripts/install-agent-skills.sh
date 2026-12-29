#!/usr/bin/env bash
# Installs the design and browser skills every Cueory agent uses (Claude Code, Codex, Antigravity, Gemini CLI)
# into this checkout only: .claude/skills/ and .agents/skills/. Both folders are gitignored, so nothing third-party
# is committed. Each source is pinned to one commit; to update, change the commit here in a reviewed pull request.
#
#   bash scripts/install-agent-skills.sh
#
# Brand rules win over every skill: docs/BRAND.md, src/styles/tokens.css and Christian's approved renderings come
# first (AGENTS.md, "Agent skills").
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# name | repository | pinned commit | folder inside the repository that holds the skills
sources=(
  "taste|https://github.com/Leonxlnx/taste-skill|952435f63acece7d2fcb4b4d3c1786c1c43603e0|skills"
  "emil|https://github.com/emilkowalski/skills|8660acef2380863cd8a6f40febd208e4f396d0d2|skills"
  "impeccable|https://github.com/pbakaus/impeccable|f62fb69834780a3794a15656a1121ed51e915c05|.claude/skills"
  "playwright-cli|https://github.com/microsoft/playwright-cli|08f3db174ac08d6145de6de675a1837315724b27|skills"
)

# Install only inside this checkout. A symlinked skills folder would send the delete-and-copy below into whatever
# shared directory it points at, so refuse symlinks and check where each folder really is before touching it.
root_real="$(cd -P "$root" && pwd -P)"
targets=("$root/.claude/skills" "$root/.agents/skills")
for target in "${targets[@]}"; do
  for path in "$(dirname "$target")" "$target"; do
    if [ -L "$path" ]; then
      echo "Refusing to install: $path is a symlink. Skills are installed only inside this checkout." >&2
      exit 1
    fi
  done
  mkdir -p "$target"
  real="$(cd -P "$target" && pwd -P)"
  if [ "$real" != "$root_real/${target#"$root"/}" ]; then
    echo "Refusing to install: $target resolves outside this checkout ($real)." >&2
    exit 1
  fi
done

for entry in "${sources[@]}"; do
  IFS='|' read -r name repo commit folder <<<"$entry"
  dir="$work/$name"
  git init -q "$dir"
  git -C "$dir" fetch -q --depth 1 "$repo" "$commit"
  git -C "$dir" checkout -q FETCH_HEAD
  for skill in "$dir/$folder"/*/; do
    [ -f "$skill/SKILL.md" ] || continue
    skill_name="$(basename "$skill")"
    for target in "${targets[@]}"; do
      rm -rf "${target:?}/$skill_name"
      cp -R "$skill" "$target/$skill_name"
      [ -f "$dir/LICENSE" ] && cp "$dir/LICENSE" "$target/$skill_name/LICENSE.upstream"
    done
    echo "installed $skill_name ($name @ ${commit:0:7})"
  done
done

echo "Done. Skills are in .claude/skills/ and .agents/skills/ (not committed)."
