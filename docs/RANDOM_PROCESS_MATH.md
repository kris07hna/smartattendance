# Random Process Documentation (Mathematical)

This document defines the stochastic identity matching process used by the smart attendance engine.

## Where Random Process is Applied

Randomness is applied in the identity decision step, after a face embedding is extracted from a detected face in the class photo.

Code location:
- Attendance engine matching function: app.services.attendance.AttendanceEngine._monte_carlo_match
- Invocation point for each detected face: app.services.attendance.AttendanceEngine.process_class_photo

## Why Randomization is Used

A single deterministic similarity score can be unstable under blur, slight pose changes, and occlusion.
The random process estimates how stable the identity decision is under controlled perturbations of the query embedding.

## Notation

- e in R^d: normalized query embedding from a detected face.
- p_i in R^d: normalized prototype embedding of registered student i.
- T: number of Monte Carlo trials.
- sigma: noise standard deviation (jitter scale).
- n_t: Gaussian noise sampled at trial t.
- e_t: jittered and renormalized query embedding at trial t.
- s_t(i): cosine similarity between e_t and student i prototype.
- v_i: vote count for student i.
- w: winning student index.

## Algorithm

For each detected face, run T randomized trials.

### 1) Jittered sampling

For trial t = 1..T:

$$
 n_t \sim \mathcal{N}(0, \sigma^2 I), \quad
 e_t = \frac{e + n_t}{\lVert e + n_t \rVert_2}
$$

### 2) Trial-wise winner

For each student prototype p_i:

$$
 s_t(i) = e_t^\top p_i
$$

Pick:

$$
 i_t^* = \arg\max_i s_t(i)
$$

If s_t(i_t^*) >= similarity_threshold, give one vote to i_t^*.

### 3) Aggregate votes and similarity

Let w be the student with max vote count:

$$
 w = \arg\max_i v_i
$$

Vote ratio:

$$
 r = \frac{v_w}{T}
$$

Mean winner similarity over winner-vote trials W:

$$
 m = \frac{1}{v_w} \sum_{t \in W} s_t(w)
$$

### 4) Confidence score

The implementation uses weighted confidence:

$$
 C = 0.6r + 0.4m
$$

### 5) Final decision

$$
\text{if } r \ge \text{vote_threshold, return present with student } w
$$

Else return unknown (face detected but not confidently linked to a registered student).

## Worked Example

Given project defaults:
- T = 120
- sigma = 0.025
- similarity_threshold = 0.72
- vote_threshold = 0.55

Suppose after 120 trials:
- winner votes v_w = 78
- mean winner similarity m = 0.83

Then:

$$
 r = 78/120 = 0.65
$$

$$
 C = 0.6(0.65) + 0.4(0.83) = 0.39 + 0.332 = 0.722
$$

Decision:
- r = 0.65 >= 0.55, so mark student w as present with confidence 0.722.

## Unknown Case Example

Suppose:
- v_w = 54, so r = 54/120 = 0.45
- m = 0.86

Confidence still computes as:

$$
 C = 0.6(0.45) + 0.4(0.86) = 0.614
$$

But decision is unknown because r < vote_threshold.
This prevents overconfident assignment when winner dominance is weak.

## Computational Cost

Let N be number of registered student prototypes.
For one detected face, complexity is approximately:

$$
 O(TN)
$$

Total per class photo scales with number of detected faces F:

$$
 O(FTN)
$$

## Parameter Tuning Guidance

1. Increase T for more stable decisions, at higher compute cost.
2. Increase sigma only slightly; too much jitter hurts identity separation.
3. Increase similarity_threshold to reduce false positives.
4. Increase vote_threshold to demand stronger consensus.
5. Keep confidence weights fixed unless validated with benchmark data.

## Practical Interpretation

The random process is not random attendance marking.
It is randomized robustness testing of the same face identity decision under small perturbations.
This makes attendance decisions more reliable in real-world classroom conditions.
