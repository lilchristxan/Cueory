status: done. Staging pull requests run Chromium browser tests in six parts instead of four (CI only).
note: On 29 Nov 2026 part 3 kept running past its limit even at 45 minutes, with no failing test (#1351). Christian approved changing only the browser part count and the job timeout that night. Public repository, so the extra runner minutes cost nothing.
