# 006. The reader reports, code counts

**Status:** accepted

## Context
Seeing that an edit made a text friendlier takes judgment. Counting to two doesn't. When a model does both, it makes up ids, counts wrong, and can delete a good rule in one reply.

## Decision
- A reader gets one edit and says what it shows. It never sees counts, dates or statuses.
- It never names the edit either. Code knows which one it sent.
- The default reader is plain code. The model is optional, behind the same interface.
- A model's reply is used whole or not at all. An unknown rule, a missing reason or a reply that was cut off refuses it.
- A refused reply stops the run at that edit, so edits are still counted in order. The next run starts there.

## Consequences
One call per edit costs more than one call for a batch. In return, a bad reply can't touch more than one edit. If the model fails on the same edit every time, you have to take that edit out by hand.

A model can still misread an edit, and code can't see that. The second vote is the protection.
