visitor: none
engineering: A PR's first CI job now looks up every job's pass marker at once, so a job whose inputs already passed never asks for a runner; the gate starts beside it and queues once; the prose checks have their own job, a main push that skips copies its PR's markers to main, and DESIGN.md and docs/DEPLOY.md are only in verify's key (#787, #558).
