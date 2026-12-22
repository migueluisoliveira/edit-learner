# edit-learner

Learns writing rules from the edits a person makes to AI drafts. Give it the draft and the text you ended up with. When you make the same change twice, it becomes a rule for the writer's next prompt. When you stop making it, or start doing the opposite, the rule goes away again.

Finding a pattern in an edit is the easy part. The hard part is not learning too much: a rule from one odd edit, a rule you gave up months ago, or two rules that say the opposite of each other.

It started as the feedback loop of the writer in my own automation system. This is that logic on its own, as a small CLI with no runtime dependencies. **All texts here are invented.**

## The life of one rule

The example has 14 edits from an invented freight company, on two channels, over four months. In March, Alex adds a question to the end of every post. In May, Alex starts removing them.

```
$ edit-learner learn examples/edits.json --config examples/learner.json --today 2026-06-30
14 edits read

Changed
2026-03-03  li-01  noted    linkedin/emoji-none
2026-03-03  li-01  noted    linkedin/hashtags-none
2026-03-03  li-01  noted    linkedin/question-add
 ...
2026-03-10  li-02  active   linkedin/question-add
 ...
2026-05-08  -      dropped  linkedin/cut-in-todays-fast-paced-world        no edit for it in 60 days
 ...
2026-05-26  li-07  active   linkedin/question-drop
2026-05-26  li-07  paused   linkedin/question-add
 ...
2026-06-09  li-08  dropped  linkedin/question-add                          the final drops a closing question
 ...

Clashes with a fixed rule: not learned, your call
nl-03  newsletter/hashtags-none  "No hashtags in the newsletter."  the final adds hashtags

Now
linkedin    4 active, 1 paused, 1 noted
newsletter  1 active, 0 paused, 0 noted
```

`history` shows every step, with the edit behind it:

```
$ edit-learner history linkedin/question-add --config examples/learner.json
linkedin/question-add  "End with a question."

2026-03-03  li-01  for      noted    the final adds a closing question
2026-03-10  li-02  for      active   the final adds a closing question
2026-03-19  li-03  for      active   the final adds a closing question
2026-04-02  li-04  for      active   the final adds a closing question
2026-05-12  li-06  against  active   the final drops a closing question
2026-05-26  li-07  against  paused   the final drops a closing question
2026-06-09  li-08  against  dropped  the final drops a closing question
```

1. **Noted.** One edit isn't a habit, so the writer doesn't see the rule yet.
2. **Active.** The second edit agrees, and the rule goes into the prompt.
3. **Still active** after the first contradiction. That could be one odd post.
4. **Paused** after the second. The same edit makes the opposite rule active, so the writer never gets both.
5. **Dropped** after the third. If it ever comes back, it starts from zero.

`li-05` isn't there. That draft already ended with a question and Alex left it alone, which is what a working rule looks like: it stops producing evidence. So active rules don't expire ([ADR 003](docs/adr/003-active-rules-do-not-expire.md)).

What's left goes into the writer's prompt:

```
$ edit-learner rules linkedin --config examples/learner.json
- Don't end with a question.
- Don't write "the key takeaway".
- Don't write "game changer".
- No hashtags.
```

## How it works

```mermaid
flowchart LR
    E[Draft + final] --> R[Reader<br/>one edit at a time]
    R -->|what this<br/>edit shows| F{Clashes with a<br/>fixed rule?}
    F -->|yes| P[Report it,<br/>a person decides]
    F -->|no| V[One vote per rule,<br/>for or against]
    V --> C[Count the<br/>newest 5 votes]
    C --> S[(Rules, votes,<br/>read edits)]
    S --> W[Up to 15 rules<br/>for the prompt]
```

The reader reports, and code counts ([ADR 006](docs/adr/006-the-reader-reports-and-code-counts.md)). The counting is in [`src/ledger.ts`](src/ledger.ts), and it's the same for both readers.

| Rule | Why |
|---|---|
| One edit gives a rule one vote. Change requests belong to their edit | Otherwise one edit could make a rule on its own ([ADR 001](docs/adr/001-one-edit-one-vote.md)) |
| Only the newest 5 votes count. Active at 2 more for than against | A rule seen twelve times shouldn't need eleven contradictions ([ADR 002](docs/adr/002-only-the-newest-five-votes-count.md)) |
| Noted rules expire after 60 days without support, paused ones 60 days after the pause | Seen once and never again is noise |
| 40 rules kept per channel, 15 given to the writer | What makes room or has to wait is named in the report ([ADR 004](docs/adr/004-nothing-leaves-the-list-silently.md)) |
| A vote for a rule is a vote against its opposite, per channel | Two opposites can't both be active ([ADR 005](docs/adr/005-opposites-share-every-vote.md)) |
| Fixed rules are never learned or overruled | A person set them, so a person changes them |

The numbers are judgment, not measurement.

## Two readers

**`habits`** is the default. It's offline, free, and gives the same answer every time. It sees only what code can measure:

| Name | Votes for it when the final |
|---|---|
| `emoji-none`, `emoji-use` | drops all emoji, or adds the first |
| `hashtags-none`, `hashtags-use` | the same, for hashtags |
| `question-drop`, `question-add` | loses or gains a question at the end |
| `length-shorter`, `length-longer` | is at least a fifth shorter, or a quarter longer |
| `cut-…` | drops a phrase from your own list |

**`model`** sends each new edit to an OpenAI-compatible endpoint, and can also see tone, structure and change requests. Code checks the reply: known rules only, a reason for each observation, and nothing cut off. Otherwise nothing from that edit counts. Two limits:

- Opposites are only caught if the model says that a new rule contradicts a known one. If it doesn't, both can be active.
- It can misread an edit, and code can't tell. That's why one edit is never enough.

## Failure modes

| What happens | What it does |
|---|---|
| The same edits are read twice, or a run crashes and starts over | Known edits are skipped. Rules and read edits are saved in one step |
| The rules file is damaged | Stops. Starting from an empty file would forget everything |
| The model fails, or its reply can't be used | Stops at that edit, exit `2`. Earlier edits count, later ones wait, so the order holds. No retry |
| It fails on the same edit every time | You have to take that edit out of the file |
| One edit listed twice, a date in the future, an unknown key | The whole file is refused, before anything is counted |
| An edit arrives late | It counts on the day it's read |
| An edit changes after it was read | Not noticed. Add edits when they're finished |
| Two runs at the same time | The last one to finish wins. The next run reads what the other one had |

## Use

```bash
npm install
node src/cli.ts learn   examples/edits.json    --config examples/learner.json --today 2026-06-30
node src/cli.ts rules   linkedin               --config examples/learner.json
node src/cli.ts history linkedin/question-add  --config examples/learner.json
```

An edit is `{ "id", "date", "channel", "draft", "final" }`, plus `"requests"` if you asked for changes on the way. `--today` is only needed for old examples like this one.

| Key in the config | |
|---|---|
| `store` | The rules file. Ignored by git here |
| `fixed` | Rules that always apply: `{ "channel/name": "text" }`. The offline reader only checks the names in the table above, and says which ones it can't |
| `phrases` | Phrases to watch for |
| `model` | `url`, `name`, and `keyEnv`, the environment variable that holds the key. Only used with `--reader model` |

| Exit | Meaning |
|---|---|
| 0 | Done |
| 1 | Wrong use, or no API key |
| 2 | Something failed: a file, the config or the model |

**Before using the model:** it sends your drafts to that endpoint, and one call per new edit costs money on most of them.

Node ≥ 22.18 runs the TypeScript directly, so there's no build step.

## Tests

```
npm test   # 53 tests
```

- **Unit tests** name the mistake behind each rule, for example *"a rule seen many times still pauses after 2 contradictions and drops after 3"*.
- **A property test** runs 300 random histories and checks after every edit that two opposites are never both active.
- **One run over months** has to give exactly the same file as a run after every edit.
- **The README is tested.** Every command output on this page is compared with what the CLI prints.
- **One test reads the whole repo** and fails on any link, email, phone number or handle that isn't on a short list ([ADR 007](docs/adr/007-the-repo-only-knows-an-invented-company.md)).

To check that the tests guard real behaviour, I removed or changed 77 rules and checks one at a time and confirmed tests fail each time. Two weren't caught at first, and got tests.

**Not tested:** the model reader has only run against a local fake server, never against a real model. So the code around it is tested, but not how well a model reads edits.

## Non-goals

Writing drafts, learning from rejected drafts (there's no final to compare), scheduling, and connecting to the place where you write.

## How this was built

I designed the original and run it in my own system. This repo is a clean-room rewrite as a standalone tool, with invented texts. I used Claude Code as a pair programmer for the port. Before writing it, I checked the original's counting offline and found eleven ways it could go wrong. Most of the rules above come from that list.

## License

MIT
