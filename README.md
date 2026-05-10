# PostureGuard

PostureGuard is a local-first browser app that uses your webcam plus MediaPipe Pose Landmarker to spot simple bad sitting posture patterns. It overlays pose landmarks on the live video feed, classifies the current posture as good or bad, and plays a short Web Audio beep if bad posture lasts longer than your chosen delay.

The app is intentionally MVP-sized:

- No backend
- No database
- No cloud upload of webcam frames
- Simple rule-based posture heuristics
- Calibration stored only in React state

## What it does

- Requests webcam access in the browser
- Displays the live camera feed
- Draws pose landmarks and skeleton lines on top of the video
- Shows one of three states:
  - `Good posture`
  - `Bad posture`
  - `No person detected`
- Computes a simple posture score out of 100
- Plays a short beep when bad posture persists for a configurable amount of time
- Adds a 5 second cooldown between alerts
- Lets you calibrate a personal "good posture" baseline

## Stack

- React
- TypeScript
- Vite
- MediaPipe Tasks Vision (`PoseLandmarker`)
- Web Audio API

## Lecture material

- See `LECTURE.md` for a teaching-oriented walkthrough on how to use the app and how to train a future posture classifier on top of the pose landmarks.

## Install

```bash
npm install
```

## Run locally

```bash
npm run dev
```

Then open the local Vite URL shown in the terminal, usually:

```text
http://localhost:5173
```

## Build check

```bash
npm run build
```

## How posture detection works

The app uses MediaPipe Pose Landmarker to get body landmarks from each webcam frame.

It then applies a simple rule-based heuristic in `src/posture.ts`:

1. It finds the shoulder center from the left and right shoulders.
2. It finds the head position from the nose, or falls back to the ears.
3. It measures several normalized posture signals:
   - `headForwardRatio`
   - `headDropRatio`
   - `shoulderTiltRatio`
   - `torsoLeanAngle`
4. It compares those values against thresholds.
5. If calibration exists, it compares against your saved baseline plus a small margin.
6. It smooths the decision with a rolling window so the badge does not flicker on single noisy frames.
7. The alert only fires if the smoothed bad posture state lasts longer than the chosen alert delay.

### Heuristic details

- `headForwardRatio`
  - Uses horizontal head offset from the shoulder center.
  - Also uses MediaPipe world-coordinate depth when available.
  - The ratio is normalized by shoulder width so it scales better across users.

- `headDropRatio`
  - Measures whether the head has dropped lower than an upright expected position.
  - This is a simple proxy for slumping or chin-forward/down posture.

- `shoulderTiltRatio`
  - Checks if one shoulder is much higher or lower than the other.

- `torsoLeanAngle`
  - Uses the shoulder center and hip center to estimate side-lean away from vertical.

Low-confidence or missing landmarks return `No person detected` and do not trigger an alarm.

## Calibration

When you click `Calibrate good posture`, the current posture metrics are saved in component state.

Future posture frames are then compared to:

- your saved baseline
- plus a relaxed margin so the app does not become too strict

This is still a very simple calibration system, but it is enough for an MVP.

## Privacy

PostureGuard runs entirely in the browser:

- webcam frames stay local
- there is no backend
- there is no frame upload logic in the app

The MediaPipe model file and wasm runtime are served locally from the Vite app after installation.

## How to improve this later

- Add side-view posture mode for stronger forward-head detection
- Persist calibration in `localStorage`
- Add per-user threshold tuning UI
- Use temporal filtering such as exponential smoothing or a small state machine
- Add analytics for time spent in good vs bad posture
- Add optional TensorFlow.js or custom ML classification on top of landmarks
- Support multiple posture profiles like "typing", "reading", and "standing desk"
- Add tests around the heuristic math with recorded landmark samples

## Known limitations

- A single front-facing webcam is only a rough posture proxy
- Lighting, framing, and loose clothing can reduce landmark quality
- Forward-head posture is easier to detect from a side angle than from a straight-on angle
- Calibration only lives in memory for the current session
- The heuristic is intentionally simple and is not medical advice
