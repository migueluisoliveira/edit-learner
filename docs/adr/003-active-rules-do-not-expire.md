# 003. Active rules don't expire

**Status:** accepted

## Context
A habit seen once and never again is noise, so weak rules should go after a while. The same can't hold for active ones. Once the writer follows "no emoji", no draft has an emoji, and no edit removes one. The rule looks unused because it works.

## Decision
- Noted rules drop when no edit has supported them for 60 days.
- Active rules stay until edits contradict them.
- A paused rule gets 60 days from the day it paused. Its last vote in favour may be much older, for the reason above, and counting from there would drop it on the next run.
- A contradiction never restarts the 60 days.

## Consequences
A rule nobody needs any more can stay active for years. `history` shows its last vote, and that's the place to notice it.
