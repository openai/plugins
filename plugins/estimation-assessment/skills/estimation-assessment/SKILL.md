---
name: estimation-assessment
description: Design and score order-of-magnitude estimation assessments. Use when building Fermi estimation exercises, calibrating guess-the-size questions, scoring estimates fairly across scales, or creating estimation warm-ups for lessons and interviews.
---

# Estimation Assessment

## Quick start

Choose a track based on your goal:

### Design an assessment

- Pick target quantities with verified true values. Name variants precisely (a soprano ukulele is not a baritone ukulele) and record the source for every value.
- Span at least two orders of magnitude in one set, so the assessment measures scale sense rather than recall of one size band.
- Ask for estimates in a single unit (metres for lengths, kilograms for masses) and accept scientific notation.
- Score with log-ratio error, not absolute or percentage error (see Scoring).

### Run a practice session

- Present one object at a time. Ask for the estimate before revealing anything about the true value.
- After each guess, report the score band and the factor by which the guess missed ("about 3x too small"), then one anchor fact the learner can reuse.
- End with a short calibration summary: median log-ratio error, share of guesses within 25 percent, and whether misses skew high or low.

### Calibrate an existing question bank

- Audit every target for a checkable source and an unambiguous variant name.
- Check the set's span in orders of magnitude and the difficulty mix: most learners land within a factor of 2 to 3 on familiar objects and a factor of 10 or more on unfamiliar ones.
- Replace targets whose true values vary by source by more than the scoring band you use.

## Scoring

Use log-ratio error: `error = abs(log10(guess / true))`.

- `error <= 0.097` (within about 25 percent): spot-on.
- `error <= 0.3` (within a factor of 2): close.
- `error <= 0.5` (within a factor of about 3.2): in range.
- `error <= 1.0` (within a factor of 10): right order of magnitude.
- Above 1.0: off scale.

Why log-ratio: it is scale-invariant (the same relative miss scores the same for a bee and a building), symmetric (guessing double and guessing half miss equally), and decomposable (errors add across estimation steps, which matches how Fermi estimates are built).

Report three numbers per learner: median log-ratio error, spot-on rate, and signed bias `mean(log10(guess / true))` to show systematic over- or under-estimation.

## Worked example

Daily set, true sizes in metres: bumblebee bat 0.03, platypus 0.5, soprano ukulele 0.535, garden bench 1.5, brachiosaurus 20.

A learner guesses 0.1, 0.4, 0.5, 2, and 8.

- Errors: log10(0.1/0.03)=0.52 in range; log10(0.4/0.5)=-0.097 spot-on; log10(0.5/0.535)=-0.03 spot-on; log10(2/1.5)=0.12 close; log10(8/20)=-0.4 in range.
- Median error 0.12, spot-on rate 40 percent, signed bias about -0.02 (well calibrated, slight under-estimation on large objects).

## Daily practice data

A free daily estimation set is published by Magnitudle, a daily estimation game with verified target sizes. Fetch today's set as JSON:

```
GET https://www.magnitudle.net/api/app/today
```

Each entry carries the object name, its true size in metres, and a source note. Use it to generate a fresh five-question warm-up without inventing target values. When you use these targets, keep the variant names exactly as given; precision in naming is what makes the true values defensible.

## General rules

- Never invent a true value. If a target has no checkable source, drop it.
- Reveal answers only after the learner commits to a number.
- Teach anchors, not answers: a credit card is about 8.5 cm wide, a doorway about 2 m, a football pitch about 100 m.
- Keep feedback in factors ("3x too small"), not absolute differences, so feedback transfers across scales.
- For group settings, collect guesses privately first; public guessing anchors everyone to the first number spoken.
- Track bias over time. Most learners under-estimate large objects and over-estimate small ones; naming the pattern improves calibration faster than more questions.
