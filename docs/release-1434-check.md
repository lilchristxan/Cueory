# Release #1434 checklist

This is a handoff for Christian. Only Christian merges the release into `main`.
The release is the `staging` → `main` pull request [#1434](https://github.com/lilchristxan/Cueory/pull/1434).

## Before the merge

1. Copy the full current `staging` commit SHA into the release pull request.
2. Confirm that the release checks ran against that exact SHA.
3. Confirm that type checking, build, unit tests and all required browser checks are green.
4. Confirm that the required CodeQL, database and Workers checks are green.
5. Confirm that the production-style build excludes preview pages, draft content and unfinished sky assets.

## Christian's manual checks

1. Review the database change from [#1398](https://github.com/lilchristxan/Cueory/pull/1398) in the intended environment.
2. Approve and apply that change only if it has not already been applied and is correct for that environment.
3. Review the database change from [#1455](https://github.com/lilchristxan/Cueory/pull/1455) in the intended environment.
4. Approve and apply that change only if it has not already been applied and is correct for that environment.
5. Open the locked staging site on your phone.
6. Check the home page and game hub in Light and Evening.
7. Check that the flag form opens and the CRM traffic display looks correct using your authorized account.
8. Merge #1434 only after the checks and manual review are complete.

The database changes were included in the repository by the linked pull requests. Their application to each environment must be verified by Christian. This checklist does not apply or inspect a database.

## Production-style build evidence

The local production-style build of `00bdaeaaf4dff6e8da9521ad82d4b20437855705` passed with `WORKERS_CI=1 WORKERS_CI_BRANCH=main npm run build`.
The output contained no preview directory or links to preview pages, and the production anatomy audit found no unapproved models.
The sample study-skills page showed its coming-soon state. The Home HTML had no living-sky mount or canvas.
Repeat the release checks for the actual release SHA if `staging` has advanced.
