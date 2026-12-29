# Release #1434 checklist

This is a handoff for Christian. Only Christian merges the release into `main`.
The release is the `staging` → `main` pull request [#1434](https://github.com/lilchristxan/Cueory/pull/1434).

## Before the merge

1. Copy the full current `staging` commit SHA into the release pull request.
2. Confirm that the release checks ran against that exact SHA.
3. Confirm that type checking, build, unit tests and all required browser checks are green.
4. Confirm that the required CodeQL, database and Workers checks are green.
5. Confirm that the production-style build (`WORKERS_CI=1 WORKERS_CI_BRANCH=main npm run build`) of that SHA has no
   preview pages, links to them, draft content or unapproved anatomy models.

## Christian's manual checks

1. Review the database change from [#1398](https://github.com/lilchristxan/Cueory/pull/1398) in the intended environment.
2. Approve and apply that change only if it has not already been applied and is correct for that environment.
3. Review the database change from [#1455](https://github.com/lilchristxan/Cueory/pull/1455) in the intended environment.
4. Approve and apply that change only if it has not already been applied and is correct for that environment.
5. Open the locked staging site on your phone.
6. Check the home page, including its moving sky, and the game hub in Light and Evening.
7. Check that the flag form opens and the CRM traffic display looks correct using your authorized account.
8. Merge #1434 only after the checks and manual review are complete.

As of 2026-12-28 these are the only two migration files in `staging` that are not in `main`. Check again before the
release with `git diff --name-status origin/main origin/staging -- supabase/migrations`.

The database changes were included in the repository by the linked pull requests. Their application to each environment must be verified by Christian. This checklist does not apply or inspect a database.
