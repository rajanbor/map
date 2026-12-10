# Search and ranking

The website, API, CLI, and MCP server use the same search. It runs in memory, works
offline, and uses no language model.

## What is searched

Names, aliases, ids, tags, categories, and descriptions. Each word in the query is
compared with each field:

| Field | Weight | | Match | Factor |
|---|---|---|---|---|
| Name | 10 | | Exact word | 1 |
| Alias | 8 | | Start of a word | 0.75 |
| Id | 7 | | Inside a word | 0.45 |
| Tag | 6 | | Typo | 0.35 |
| Category | 4 | | | |
| Description | 2 | | | |

A result's score is the sum of the best match for each word. A name that equals the whole
query gets 20 extra points, and a name that starts with it gets 6. One typo is accepted in
words of 4 to 7 letters, and two in longer words. Typos are not accepted in descriptions.

Synonyms such as "rag" for "retrieval augmented generation" are defined in
[`.map/taxonomy.yaml`](../../.map/taxonomy.yaml). A synonym match scores 70%.

If no resource matches every word, resources that match some of the words are shown, and
the result is marked as partial.

## Sorting

| Sort | Order |
|---|---|
| Relevance | Score, then name. |
| Popular | Upvotes, then score. |
| Newest | First publication. |
| Recently updated | Latest version. |

Votes and verification never change relevance. "Verified only" is a filter.

## Votes

One account has one vote per resource and can withdraw it. Votes measure interest. They
are not a sign of safety and have no effect on verification.
