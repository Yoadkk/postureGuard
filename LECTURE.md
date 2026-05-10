# PostureGuard Lecture

## Title

How to Use PostureGuard and How to Train a Better Posture Model Later

## Audience

Beginner to intermediate CS students who know basic JavaScript or Python.

## Duration

35 to 45 minutes

## Learning goals

By the end of this lecture, students should understand:

1. How to run and use the current PostureGuard MVP.
2. What the app is actually doing under the hood.
3. What "the model" means in this project.
4. Why the current app does not train a posture classifier yet.
5. How to design and train a future posture classification model.
6. How to integrate a trained model back into the browser app.

---

## Part 1: What PostureGuard is

PostureGuard is a local-first browser application that:

- opens the webcam
- runs pose estimation in the browser
- finds body landmarks such as the shoulders, head, and hips
- uses a simple heuristic to decide whether posture looks good or bad
- plays a short beep if bad posture lasts long enough

Important distinction:

- The app already uses a pretrained pose estimation model from MediaPipe.
- The app does not yet train its own posture classification model.
- The current "bad posture detector" is rule-based code, not a trained neural network.

That distinction matters because many students hear "AI posture app" and assume the whole app is a trained model. It is not. Right now, only the pose estimator is pretrained. Our posture decision logic is handwritten.

---

## Part 2: How to run the app

### Slide: Setup

From the project folder:

```bash
npm install
npm run dev
```

Then open the local Vite URL, usually:

```text
http://localhost:5173
```

### Slide: First use

1. Open the app in the browser.
2. Click `Start camera`.
3. Allow webcam access.
4. Sit so your face, shoulders, and upper torso are visible.
5. Watch the pose overlay on top of the video.

### Slide: Main controls

- `Start camera`
  - Requests webcam permission and starts live detection.

- `Stop camera`
  - Stops the webcam stream and detection loop.

- `Calibrate good posture`
  - Saves the current pose metrics as your personal baseline.

- `Sound on / Sound off`
  - Enables or disables alert sounds.

- `Bad posture alert delay`
  - Changes how long bad posture must persist before a beep is played.

### Slide: What the status means

- `Good posture`
  - The current landmarks are within the expected thresholds.

- `Bad posture`
  - The head, shoulders, or torso are outside the allowed posture range.

- `No person detected`
  - The body is missing from frame or the landmark confidence is too low.

### Slide: Why calibration helps

Different users sit differently.

A fixed threshold can be too strict for one person and too loose for another. Calibration improves the MVP by saving the current values of:

- head forward ratio
- head drop ratio
- shoulder tilt ratio
- torso lean angle

Future frames are compared against that saved baseline plus a small margin.

---

## Part 3: How the current MVP works

### Slide: Processing pipeline

The current app runs this pipeline:

1. Webcam frame enters the browser.
2. MediaPipe Pose Landmarker predicts body landmarks.
3. The app extracts posture metrics from those landmarks.
4. Rule-based logic classifies the frame as good, bad, or no-person.
5. A rolling window smooths noisy frame-level predictions.
6. If bad posture lasts longer than the alert delay, a beep is played.

### Slide: Landmark examples

The app mainly uses:

- nose or ears for head position
- left shoulder and right shoulder
- left hip and right hip

It computes:

- shoulder center
- shoulder width
- head offset relative to shoulders
- shoulder tilt
- torso lean

### Slide: Why we normalize by shoulder width

Raw pixel distance is a bad feature because users sit at different distances from the camera.

Example:

- 20 pixels of head drift means very different things if the user is close to the camera versus far away.

So the app divides several measurements by shoulder width. That makes the features more stable across users and camera positions.

### Slide: Current heuristic logic

The app marks posture as bad if one or more of these are too large:

- head forward ratio
- head drop ratio
- shoulder tilt ratio
- torso lean angle

If landmarks are weak or missing:

- the app returns `No person detected`
- it does not trigger the alert

### Slide: Smoothing

Frame-by-frame predictions are noisy.

So instead of beeping on one bad frame, the app:

- keeps a rolling history of recent frame decisions
- checks the ratio of bad frames in that window
- only switches to stable bad posture if enough recent frames are bad

This reduces flicker and false alarms.

### Slide: Alert logic

Even after smoothing, the app still does not beep immediately.

It waits until:

- bad posture persists for at least the chosen delay
- and the cooldown has passed since the last beep

That makes the alert usable instead of annoying.

---

## Part 4: What "the model" means here

### Slide: There are really two layers

Layer 1:

- MediaPipe Pose Landmarker
- pretrained
- predicts body landmarks from an image

Layer 2:

- Posture classifier
- currently handwritten rules in `src/posture.ts`
- not trained yet

So if someone asks, "How do we train the model?" the correct answer is:

- We usually do not retrain MediaPipe Pose Landmarker for this MVP.
- We train a new posture classifier on top of the landmarks.

That is the sensible next step.

---

## Part 5: How to train a posture model later

### Slide: Goal of the trained model

We want to replace or augment the rule-based posture classifier with a learned classifier.

Input:

- landmark-derived features from each frame, or from a short sequence of frames

Output:

- `good_posture`
- `bad_posture`

Possible richer labels:

- `forward_head`
- `slouch`
- `uneven_shoulders`
- `torso_lean`
- `no_person`

### Slide: Step 1 - define labels carefully

Before collecting data, define what counts as each class.

Bad labels create bad models.

Example binary label policy:

- `good_posture`
  - upright torso
  - head near baseline
  - shoulders level

- `bad_posture`
  - clear forward head
  - clear slouch
  - clear lean

Avoid ambiguous examples in the first version.

### Slide: Step 2 - collect data

You need examples of people sitting in:

- good posture
- bad posture
- slightly bad posture
- off-center or partial frame cases
- different chairs, clothes, lighting, and camera heights

Best practice:

- collect data from multiple people
- include multiple sessions per person
- capture both calibrated and uncalibrated setups

Privacy note:

- get consent
- avoid uploading raw webcam video unless necessary
- if possible, store only landmarks plus labels

### Slide: Step 3 - choose what to store

You have two main choices.

Option A: store raw images or video

- more flexible later
- larger storage cost
- bigger privacy risk

Option B: store landmarks and labels

- much smaller
- better privacy
- easier to train simple classifiers

For this project, landmarks are the better first step.

### Slide: Step 4 - build features

Do not start with raw landmark coordinates alone.

Build features that are posture-relevant and normalized.

Useful features:

- head x offset from shoulder center divided by shoulder width
- head y offset from shoulder center divided by shoulder width
- shoulder tilt ratio
- torso lean angle
- ear-to-shoulder distances
- head depth difference from shoulder center using world coordinates
- short-term velocity or change over time

If using temporal windows, include:

- mean of last N frames
- max of last N frames
- standard deviation over last N frames
- fraction of frames violating a rule

### Slide: Step 5 - split the dataset correctly

Do not randomly mix frames from the same person into train and test without thinking.

Better split:

- train people
- validation people
- test people

Why:

If the same person appears in both train and test, the model may memorize body shape or camera setup and look better than it really is.

### Slide: Step 6 - start with simple models

For an MVP, start simple.

Good first choices:

- logistic regression
- random forest
- gradient boosted trees
- small MLP

Why not start with a huge neural network?

- less data needed
- easier debugging
- faster iteration
- easier browser deployment

### Slide: Step 7 - evaluate correctly

Look at more than raw accuracy.

Track:

- precision
- recall
- F1 score
- confusion matrix
- false positive rate
- false negative rate

In a posture app, false positives matter a lot because too many annoying beeps make the product unusable.

### Slide: Step 8 - temporal behavior matters

A posture app is not really a single-frame problem.

Users move naturally.

Better versions should use time:

- rolling averages
- hidden state rules
- sequence models
- recurrent models
- temporal convolution

For this project, a simple improvement is:

- classify each frame
- then smooth across time

That already matches what the current app does.

### Slide: Step 9 - deploy the trained model

After training, you need to bring the classifier back into the browser app.

Possible deployment options:

- export a simple linear model and reimplement the formula in TypeScript
- export a tree model as JSON and evaluate it in the client
- export a neural network to TensorFlow.js format

Then the runtime becomes:

1. MediaPipe predicts landmarks.
2. Feature extraction runs in TypeScript.
3. The trained classifier predicts posture.
4. Smoothing and alert logic still run on top.

---

## Part 6: Example training workflow

### Slide: Minimal practical pipeline

1. Collect landmark samples.
2. Save rows like:

```text
person_id,session_id,label,head_forward_ratio,head_drop_ratio,shoulder_tilt_ratio,torso_lean_angle
```

3. Train a simple classifier in Python.
4. Evaluate on unseen users.
5. Export the model.
6. Replace the rule-based score in the app with the trained prediction.

### Slide: Pseudocode

```python
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit
from sklearn.metrics import classification_report
from sklearn.ensemble import RandomForestClassifier

df = pd.read_csv("posture_landmarks.csv")

features = [
    "head_forward_ratio",
    "head_drop_ratio",
    "shoulder_tilt_ratio",
    "torso_lean_angle",
]

X = df[features]
y = df["label"]
groups = df["person_id"]

splitter = GroupShuffleSplit(test_size=0.2, n_splits=1, random_state=42)
train_idx, test_idx = next(splitter.split(X, y, groups=groups))

X_train, X_test = X.iloc[train_idx], X.iloc[test_idx]
y_train, y_test = y.iloc[train_idx], y.iloc[test_idx]

model = RandomForestClassifier(n_estimators=200, random_state=42)
model.fit(X_train, y_train)

pred = model.predict(X_test)
print(classification_report(y_test, pred))
```

This is not the final system. It is only a clean first experiment.

---

## Part 7: How to explain the training story honestly

### Slide: Honest project framing

If presenting this project, say:

"The current MVP uses a pretrained pose estimator and a handwritten posture classifier. The next version would train a classifier on top of normalized pose features."

That is technically accurate.

Do not say:

"We trained an AI model to detect posture"

unless you actually trained one.

---

## Part 8: Common mistakes

### Slide: Mistakes to avoid

1. Treating raw pixel coordinates as stable features.
2. Ignoring user-to-user differences.
3. Training and testing on the same people.
4. Using only accuracy as the metric.
5. Beeping on single noisy frames.
6. Collecting data without clear labels.
7. Forgetting privacy concerns around webcam data.

---

## Part 9: Suggested demo flow

### Live demo

1. Run `npm run dev`.
2. Open the app.
3. Click `Start camera`.
4. Show good posture.
5. Show bad posture.
6. Wait long enough for the beep.
7. Click `Calibrate good posture`.
8. Repeat the same movement and show how the baseline affects sensitivity.

### Discussion prompt

Ask students:

- Which part is already machine learning?
- Which part is still handcrafted?
- What data would we need to replace the heuristic?
- Would you train on images or landmarks, and why?

---

## Part 10: Takeaway

PostureGuard already demonstrates a strong MVP architecture:

- local webcam input
- pretrained pose estimation
- interpretable posture features
- smoothing
- human-friendly alert timing

The current app is not training its own posture model yet.

The realistic next step is:

- keep MediaPipe for landmarks
- collect labeled posture data
- train a lightweight classifier on top of normalized features
- deploy that classifier back into the browser

That is the cleanest path from MVP to a more intelligent product.

---

## Optional homework

1. Add `localStorage` support for calibration.
2. Log posture features to a CSV for future dataset collection.
3. Train a simple logistic regression classifier from saved features.
4. Compare the learned classifier against the current rule-based heuristic.
5. Measure which version produces fewer false alerts.
