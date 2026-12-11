# Engine patches

Changes to Firefox source that cannot be done from the Vitre UI layer go here as `NNNN-short-name.patch` files, created with `git diff` inside `engine/src`. The import step applies them in name order.

Keep this folder small. Every patch has to be rebased when the ESR pin moves, so prefer CSS, prefs and the host adapter whenever they can do the job.
