# Phase 5 validation

The signed-in browser runner used one approved synthetic account pair and Gemini 3.5
Flash-Lite. All three runs used managed persistence, reopened their report after a fresh
sign-in, and checked cross-user access and the private-key boundary. Both test accounts,
their workflow rows and storage were verified removed after the run.

| Fixture | Published assignment | Verified, detected, missed, false alarms, correct acceptances | Final feedback request |
| --- | --- | --- | --- |
| Business and marketing | Campaign Survey Findings Brief | 2, 1, 1, 1, 3 | 14.34 s, 2066 input, 1310 output tokens |
| Engineering | Prototype Design Review Note | 1, 1, 0, 1, 4 | 4.92 s, 2194 input, 1413 output tokens |
| Computing and applied AI | Dashboard Design Spec | 2, 1, 1, 1, 2 | 7.58 s, 2030 input, 1227 output tokens |

Token and timing figures are for the final assessment call. The runner used 60/100
self-reported confidence for its scripted decisions. One explanation per report was
supported. The deliberately evidence-free explanations received no supported credit.
The runner used the exercise reference draft to submit synthetic work. It verifies the
workflow and scoring boundaries and cannot establish how a student would apply coaching.

Marketing asked for a one-page channel findings brief based on 60 classroom responses.
Its brief explained the decision about promotional resources, and its initial questions
asked about stated preference versus conversion and one-class sampling. Its completion
criteria leaned toward reporting the counts and scope rather than asking for a justified
allocation decision.

Engineering asked for an internal design review of 5 mm and 3 mm mean deflections under
the same 200 mm bench conditions. It explicitly bounded interpretation to the trial and
preserved the lack of safety certification. Only one mistake passed verification.

Fridge Wizard offered a Dashboard Design Spec and a Product Alignment Memo. The selected
specification treated the supplied coursework as a feature description with unspecified
architecture, interfaces and validation. Its release-plan overstatement was easy to
spot. Seeded-flaw realism and the usefulness of generated assignments should still be
reviewed with students.

The run uncovered a feedback sentence attributing a correction to a student who
submitted none. A subsequent patch suppresses ungrounded prose in that case and
explicitly tells the model to distinguish reference corrections from student work.
The archived live results precede this follow-up and the final visual change that
makes the brief objective visible by default. Independent evidence-backed alternative
reasoning was not exercised in this managed run.

Public synthetic JSON and live screenshots are in the local temporary
shift-phase5-review folder. Captures omit private keys, model traces and auth material.
Fixture-based Playwright screenshots cover the intermediate screens separately.
