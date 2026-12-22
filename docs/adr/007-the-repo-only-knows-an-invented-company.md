# 007. The repo only knows an invented company

**Status:** accepted

## Context
The original learns from my own unpublished drafts. Those are the last thing to put in a public repo, and test data is where it usually slips in. A list of forbidden names would be the leak itself.

## Decision
All example edits belong to Northgate Freight, which doesn't exist. A test reads every file and fails on any link, email, phone number or handle that isn't on a short list of allowed ones.

## Consequences
The test can't recognise a real sentence or a real name. The texts were compared with the private ones once, outside this repo, before publishing.
