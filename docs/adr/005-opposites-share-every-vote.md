# 005. Opposites share every vote

**Status:** accepted

## Context
"End with a question" and "Don't end with a question" could both be active, each with its own two sightings. The writer got both.

## Decision
A rule can name its opposite. A vote for one is a vote against the other. Rules belong to one channel, and so do their votes: one sighting on LinkedIn and one in the newsletter make two noted rules, not an active one.

## Consequences
Two opposites can't both be active. That follows from the counting rather than from a special check, and a test tries it on 300 random histories. A new opposite starts with only the votes since it appeared, so after a change of mind the new rule becomes active as the old one pauses.

It only works when the reader names the opposite. The offline reader always does. A model may not, and then code can't tell.
