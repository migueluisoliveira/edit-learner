# 001. One edit, one vote

**Status:** accepted

## Context
The original counted sightings: "seen twice" made a rule active. But one edit could be seen twice. A change request and the post it led to show the same change, and a model can cite the same post in two observations. Then a single edit was enough. Rules were also saved before the posts were marked as read, so a crash between the two counted them again.

## Decision
- An edit has an id and gives each rule at most one vote. Change requests are part of their edit, not edits of their own.
- Every rule keeps its votes, each with the edit and the date behind it. The status is worked out from them.
- The rules and the list of read edits are one JSON file, written to a temporary name and then renamed.

## Consequences
Reading an edit again changes nothing, so a crashed or repeated run is harmless and needs no lock. If two runs overlap, the last one to finish wins, and the next run reads what the other one had. An edit that changes after it was read isn't read again, so add it when it's finished.
