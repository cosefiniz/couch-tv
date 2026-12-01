#!/usr/bin/env bash
# Takes couch-tv's own new changes (Seagey/couch-tv, remote "origin") into both branches:
# the working branch (phone-app) and the public one (salon-tv), by merging origin/main.
# A conflict stops the script with the files to fix; nothing is pushed until both merges are clean.
# Then publish and update the stick with scripts/deploy-all.sh.
#
#   scripts/sync-upstream.sh [--dry-run]
# The stick guard checks for new upstream changes once a week and notifies the phone app.
set -euo pipefail
ROOT=$(git rev-parse --show-toplevel); cd "$ROOT"
[ -f phone-app/deploy.env ] && . phone-app/deploy.env
WORK=${WORK:-phone-app}; PUB_BRANCH=${PUB_BRANCH:-salon-tv}; PUB_REMOTE=${PUB_REMOTE:-fork}; BACKUP_REMOTE=${BACKUP_REMOTE:-yedek}
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
[ "$(git branch --show-current)" = "$WORK" ] || { echo "switch to $WORK first"; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "commit or stash your changes first"; exit 1; }

git fetch -q origin main
# refs/heads/...: a branch named like a folder (phone-app/) is otherwise ambiguous to git
N=$(git rev-list --count "refs/heads/$PUB_BRANCH..origin/main")
if [ "$N" = 0 ]; then echo "couch-tv has nothing new for $PUB_BRANCH."; exit 0; fi
echo "couch-tv has $N new commit(s):"
git log --format='  %h %s' "refs/heads/$PUB_BRANCH..origin/main" | head -40 || true   # head closing the pipe is not an error
[ "$N" -gt 40 ] && echo "  ... and $((N - 40)) more"
echo "Files they touch that we changed too (watch these):"
BASE=$(git merge-base "refs/heads/$PUB_BRANCH" origin/main)
comm -12 <(git diff --name-only "$BASE" origin/main -- | sort) \
         <(git diff --name-only "$BASE" "refs/heads/$PUB_BRANCH" -- | sort) | sed 's/^/  /' || true
[ "$DRY" = 1 ] && { echo "(dry-run: nothing merged)"; exit 0; }

merge() {   # $1 = branch
  git checkout -q "$1"
  # --no-verify: the incoming commits are couch-tv's own and already public; the privacy hook
  # still checks the push, which skips upstream commits and looks at ours.
  if ! git merge --no-verify --no-edit -m "Merge couch-tv upstream ($(git rev-parse --short origin/main)) into $1" origin/main; then
    echo; echo "Conflict on $1. Fix these files, then: git add <files> && git commit --no-verify && scripts/sync-upstream.sh"
    git diff --name-only --diff-filter=U | sed 's/^/  /'
    exit 1
  fi
}
merge "$WORK"
merge "$PUB_BRANCH"
git checkout -q "$WORK"
git diff --quiet "refs/heads/$WORK" "refs/heads/$PUB_BRANCH" -- || echo "WARNING: $WORK and $PUB_BRANCH differ now; make them the same before publishing."
echo "Merged into $WORK and $PUB_BRANCH. Next:"
echo "  (cd remote && npm ci && npm run build)   and test"
echo "  git push $PUB_REMOTE $PUB_BRANCH && git push $BACKUP_REMOTE $WORK"
echo "  git config salon.published \$(git rev-parse $WORK)   (deploy-all does not cherry-pick a merge)"
echo "  scripts/deploy-all.sh   (pulls on the stick, installs new Python packages, restarts the bridge)"
echo "(the TV home app itself updates from couch-tv's Releases: Home settings, Updates on the TV)."
