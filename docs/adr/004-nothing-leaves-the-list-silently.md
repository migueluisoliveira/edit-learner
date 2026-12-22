# 004. Nothing leaves the list silently

**Status:** accepted

## Context
The list has limits, because a prompt with a hundred rules is a prompt with none: 40 rules kept per channel, 15 of them given to the writer. In the original, a new rule on a full list was cut without a word, and the sixteenth active rule was announced as in use when it wasn't.

## Decision
- When the list is full, the weakest rule the writer isn't getting makes room, and the report says so. The rule this edit just added is never the one to go.
- Active rules past the fifteenth are listed as waiting.
- Dropped rules leave the list, but their history stays in the file.

## Consequences
The file only grows, by a few lines per edit. Protecting only what *this edit* added, rather than everything the run added, gives the same result for one run over four months as for a run every day.
