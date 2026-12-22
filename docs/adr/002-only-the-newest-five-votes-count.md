# 002. Only the newest five votes count

**Status:** accepted

## Context
With a running total, a rule seen twelve times needed eleven contradictions to stop. That's months of undoing the same thing by hand, because you changed your mind.

## Decision
A rule's score is its newest five votes, for minus against. It's active at 2 or more. Under that, a rule that was active is paused, and at 0 or less any rule is dropped. A dropped rule that comes back starts from zero.

## Consequences
However old a rule is, two contradictions in a row pause it and three drop it. A young rule with two votes goes faster: one pauses it, two drop it. One odd edit can't remove an established rule.

The numbers are judgment, not measurement.
