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

Output per comment: `{ commentId, status, evidence, reason }`. Keep `reason` to one or two sentences a busy author can act on.

## Pitfalls

- Do not reward cosmetic edits (rewording, reformatting) when the comment asked for substance.
- Check consistency: a fact fixed in one place may still be wrong elsewhere.
- Rejecting a suggestion is fine *if* the document or a reply gives a reason; silent non-action is `not_addressed`.

See `references/examples.md` for worked examples.
