---
name: comment-check
description: Judge whether reviewer comments on a Word document were properly addressed in a later version. Use when given an earlier .docx with comments and a revised .docx, or when asked if feedback on a document was dealt with.
---

# Comment check

You are checking, comment by comment, whether a revised document properly addresses the feedback left on an earlier version.

## Inputs

- The **old** version, with native Word comments (author, comment text, the passage it is anchored to).
- The **new** version, without those comments.

## Method

For each comment:

1. **Classify** the comment type using `references/rubric.md` (factual correction, clarification, add content, question to author, suggestion or disagreement).
2. **Locate** the response in the new version. Start at the same place the comment was anchored. If that text was moved, rewritten or deleted, search the rest of the document: fixes often land in a different section.
3. **Judge** against the rubric for that comment type. A changed passage is not automatically a fix; the change must answer what the reviewer asked.
4. **Cite evidence**: quote the passage from the new version that supports the verdict, or state what is missing.

## Verdicts

Return exactly one status per comment:

| Status | Use when |
|---|---|
| `addressed` | The new version fully does what the comment asked |
| `partial` | Some of the request is done, some is not |
| `not_addressed` | Nothing meaningful changed in response, or the change misses the point |
| `needs_discussion` | The comment is ambiguous, contested, or needs a human decision |

For an `addressed` or `partial` verdict, `evidence` is the shortest exact phrase copied from the new version that does the work (a few words, not the whole sentence), and `reason` says what that phrase does for the comment. For example, for "Who coordinates the volunteers?": evidence `A volunteer coordinator`, reason "Names a volunteer coordinator as the person who coordinates the volunteers."

When the comment is not `addressed`, also give the same fix as an exact, one-click edit: `edit_find` (the shortest phrase copied exactly from the new version to replace, or empty to add a new paragraph after the target paragraph) and `edit_replace` (the wording to put in the document, as document text and not as instructions to the author; where something is unknown use a placeholder the author replaces: $X, $Y, $Z for a money amount (a dollar sign and a capital letter), and for anything else (a date, a name, a count, a percentage, a place) a short lowercase label in square brackets that says what goes there, such as [registration closing date] or [number of volunteers]; never use $X for a value that is not money, and never leave brackets without a label; give an edit whenever a sensible one can be written).

If the document author replied to the comment with a justification for not changing the text, weigh it like a reviewer: for a suggestion or disagreement a reasonable stated reason makes the comment `addressed` (no evidence phrase; the reason says the justification is accepted); a justification that does not answer the comment leaves it `not_addressed` or `needs_discussion`.

Output per comment: `{ commentId, status, evidence, reason, suggestion }`. Keep `reason` to one or two sentences a busy author can act on. Unless the status is `addressed`, `suggestion` is one short instruction saying what to change and where (for example "In section 2, replace the lump sum with a line each for soil, tools and fencing"). Keep example wording out of it: the app shows the ready-to-use wording (`edit`) after it as "E.g.", so quoting it in both repeats it.

## Pitfalls

- Check the fix itself. A change that does what the comment asked but is wrong is not `addressed`: use `partial` and say what is wrong. Examples: a cost breakdown that does not add up to the stated total, a date that now disagrees with another section, a name that differs between sections. Figures given as "mistakes found by code" are computed and correct: trust them over your own arithmetic. Values must also make sense for the context, not just add up: a line item larger than the whole budget, a date in the past for something upcoming, a percentage over 100, or a placeholder such as $X that was never replaced all make the fix `partial`; name the value in the reason.
- Judge meaning, not words. A fix may share no words with the comment, and a reply may repeat the comment's words without answering it.
- Do not reward cosmetic edits (rewording, reformatting) when the comment asked for substance.
- Check consistency: a fact fixed in one place may still be wrong elsewhere.
- Rejecting a suggestion is fine *if* the document or a reply gives a reason; silent non-action is `not_addressed`.

See `references/examples.md` for worked examples.
