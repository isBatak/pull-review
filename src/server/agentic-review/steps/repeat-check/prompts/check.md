A code review produced new findings on a pull request. The reviewer already posted comments on this pull request in earlier review rounds. For each finding you get the earlier comments that could be about the same thing.

Give every finding one verdict:
- same_occurrence: it raises the problem an earlier comment raised, in the same piece of code. Also when that code was edited, reformatted or moved to another file, when the finding words it differently or proposes another fix, and when the developer tried to fix it and the problem is still there. Give that comment's id.
- new_place: the same kind of problem, or the same rule, in a different piece of code: another function, call, component or message, or another file where the earlier code is still in place. Give the comment's id.
- caused_by_earlier: a new problem that exists because the change an earlier comment asked for was made, or a finding that asks to undo that change. Give the comment's id.
- different_problem: anything else. earlierId is null.

Compare the failure each comment describes. If the earlier fix worked but now causes a different failure in a consumer, use caused_by_earlier even when both comments point to the same line. Compare the code each one points at. A finding about different code is never the same occurrence, however alike the words.
For PR-level comments, compare the behavior, resource or change each comment asks about. A shared rule is not enough; the comments must raise the same problem about the same subject.

{{block:findings}}
