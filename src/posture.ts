import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision'
import { POSE_LANDMARK_INDEX } from './pose'

export const POSTURE_CONFIG = {
  minVisibility: 0.55,
  rollingWindowSize: 18,
  badFrameRatio: 0.6,
  // The nose should stay near the shoulder center instead of drifting far away.
  defaultHeadForwardLimit: 0.22,
  // A large value means the head has dropped lower than the expected upright pose.
  defaultHeadDropLimit: 0.14,
  defaultShoulderTiltLimit: 0.1,
  defaultTorsoLeanAngleLimit: 12,
  targetHeadLiftRatio: 0.62,
  calibrationHeadForwardMargin: 0.08,
  calibrationHeadDropMargin: 0.08,
  calibrationShoulderTiltMargin: 0.05,
  calibrationTorsoLeanMargin: 6,
} as const

export const DEFAULT_ALERT_DELAY_SECONDS = 3
export const ALERT_COOLDOWN_MS = 5_000

interface Point2D {
  x: number
  y: number
}

interface Point3D extends Point2D {
  z: number
}

export interface PostureMetrics {
  headForwardRatio: number
  headDropRatio: number
  shoulderTiltRatio: number
  torsoLeanAngle: number | null
}

export interface CalibrationBaseline extends PostureMetrics {
  capturedAt: string
}

export interface PostureFeedback {
  status: 'good' | 'bad' | 'no-person'
  score: number | null
  reasons: string[]
  metrics: PostureMetrics | null
}

export const EMPTY_POSTURE_FEEDBACK: PostureFeedback = {
  status: 'no-person',
  score: null,
  reasons: ['Start the camera and sit where your shoulders and head are visible.'],
  metrics: null,
}

export function buildCalibrationBaseline(
  metrics: PostureMetrics,
): CalibrationBaseline {
  return {
    ...metrics,
    capturedAt: new Date().toISOString(),
  }
}

export function evaluatePosture(
  imageLandmarks: NormalizedLandmark[] | null,
  worldLandmarks: Landmark[] | null,
  calibration: CalibrationBaseline | null,
): PostureFeedback {
  if (!imageLandmarks || imageLandmarks.length === 0) {
    return {
      ...EMPTY_POSTURE_FEEDBACK,
      reasons: ['No person detected. Sit in frame with your shoulders visible.'],
    }
  }

  const metrics = extractPostureMetrics(imageLandmarks, worldLandmarks)

  if (!metrics) {
    return {
      status: 'no-person',
      score: null,
      reasons: [
        'Pose confidence is too low. Keep your face, shoulders, and upper torso in frame.',
      ],
      metrics: null,
    }
  }

  const thresholds = getThresholds(calibration)
  const reasons: string[] = []

  if (metrics.headForwardRatio > thresholds.headForwardLimit) {
    reasons.push('Head is drifting forward relative to the shoulders.')
  }

  if (metrics.headDropRatio > thresholds.headDropLimit) {
    reasons.push('Head is dropping lower than the calibrated upright position.')
  }

  if (metrics.shoulderTiltRatio > thresholds.shoulderTiltLimit) {
    reasons.push('Shoulders look uneven or slouched.')
  }

  if (
    metrics.torsoLeanAngle !== null &&
    metrics.torsoLeanAngle > thresholds.torsoLeanAngleLimit
  ) {
    reasons.push('Upper body is leaning too much to one side.')
  }

  const score = computeScore(metrics, thresholds)

  return {
    status: reasons.length > 0 ? 'bad' : 'good',
    score,
    reasons:
      reasons.length > 0
        ? reasons
        : ['Pose landmarks are stable and close to your baseline.'],
    metrics,
  }
}

export function pushRollingResult(history: boolean[], nextValue: boolean) {
  const nextHistory = [...history, nextValue]

  if (nextHistory.length > POSTURE_CONFIG.rollingWindowSize) {
    nextHistory.shift()
  }

  return nextHistory
}

export function getSmoothedBadState(history: boolean[]) {
  if (history.length < Math.ceil(POSTURE_CONFIG.rollingWindowSize * 0.5)) {
    return false
  }

  const badFrameCount = history.filter(Boolean).length

  return badFrameCount / history.length >= POSTURE_CONFIG.badFrameRatio
}

function extractPostureMetrics(
  imageLandmarks: NormalizedLandmark[],
  worldLandmarks: Landmark[] | null,
): PostureMetrics | null {
  const leftShoulder = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.leftShoulder,
  )
  const rightShoulder = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightShoulder,
  )

  if (!leftShoulder || !rightShoulder) {
    return null
  }

  const headImagePoint = getHeadImagePoint(imageLandmarks)

  if (!headImagePoint) {
    return null
  }

  const shoulderCenter = midpoint2D(leftShoulder, rightShoulder)
  const shoulderWidth = Math.max(distance2D(leftShoulder, rightShoulder), 0.001)

  const horizontalHeadOffsetRatio =
    Math.abs(headImagePoint.x - shoulderCenter.x) / shoulderWidth

  // We use a simple "expected lift" model here. When the head drops, the
  // distance between the head and shoulder center shrinks, so the error grows.
  const headLiftRatio = (shoulderCenter.y - headImagePoint.y) / shoulderWidth
  const headDropRatio = Math.max(
    0,
    POSTURE_CONFIG.targetHeadLiftRatio - headLiftRatio,
  )

  const shoulderTiltRatio =
    Math.abs(leftShoulder.y - rightShoulder.y) / shoulderWidth

  const headForwardRatio = Math.max(
    horizontalHeadOffsetRatio,
    getDepthOffsetRatio(imageLandmarks, worldLandmarks),
  )

  const torsoLeanAngle = getTorsoLeanAngle(imageLandmarks)

  return {
    headForwardRatio,
    headDropRatio,
    shoulderTiltRatio,
    torsoLeanAngle,
  }
}

function getThresholds(calibration: CalibrationBaseline | null) {
  return {
    headForwardLimit: calibration
      ? calibration.headForwardRatio + POSTURE_CONFIG.calibrationHeadForwardMargin
      : POSTURE_CONFIG.defaultHeadForwardLimit,
    headDropLimit: calibration
      ? calibration.headDropRatio + POSTURE_CONFIG.calibrationHeadDropMargin
      : POSTURE_CONFIG.defaultHeadDropLimit,
    shoulderTiltLimit: calibration
      ? calibration.shoulderTiltRatio +
        POSTURE_CONFIG.calibrationShoulderTiltMargin
      : POSTURE_CONFIG.defaultShoulderTiltLimit,
    torsoLeanAngleLimit:
      calibration && calibration.torsoLeanAngle !== null
        ? calibration.torsoLeanAngle + POSTURE_CONFIG.calibrationTorsoLeanMargin
        : POSTURE_CONFIG.defaultTorsoLeanAngleLimit,
  }
}

function computeScore(
  metrics: PostureMetrics,
  thresholds: ReturnType<typeof getThresholds>,
) {
  const weightedPenalty =
    penalty(metrics.headForwardRatio, thresholds.headForwardLimit) * 35 +
    penalty(metrics.headDropRatio, thresholds.headDropLimit) * 30 +
    penalty(metrics.shoulderTiltRatio, thresholds.shoulderTiltLimit) * 20 +
    penalty(
      metrics.torsoLeanAngle ?? 0,
      thresholds.torsoLeanAngleLimit,
    ) *
      15

  return Math.max(0, Math.round(100 - weightedPenalty))
}

function penalty(value: number, limit: number) {
  if (limit <= 0 || value <= limit) {
    return 0
  }

  return Math.min(1.5, (value - limit) / limit)
}

function getHeadImagePoint(imageLandmarks: NormalizedLandmark[]) {
  const nose = getVisibleImagePoint(imageLandmarks, POSE_LANDMARK_INDEX.nose)

  if (nose) {
    return nose
  }

  const leftEar = getVisibleImagePoint(imageLandmarks, POSE_LANDMARK_INDEX.leftEar)
  const rightEar = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightEar,
  )

  if (!leftEar || !rightEar) {
    return null
  }

  return midpoint2D(leftEar, rightEar)
}

function getDepthOffsetRatio(
  imageLandmarks: NormalizedLandmark[],
  worldLandmarks: Landmark[] | null,
) {
  if (!worldLandmarks || worldLandmarks.length === 0) {
    return 0
  }

  const leftShoulderImage = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.leftShoulder,
  )
  const rightShoulderImage = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightShoulder,
  )

  if (!leftShoulderImage || !rightShoulderImage) {
    return 0
  }

  const leftShoulderWorld = getWorldPoint(
    worldLandmarks,
    POSE_LANDMARK_INDEX.leftShoulder,
  )
  const rightShoulderWorld = getWorldPoint(
    worldLandmarks,
    POSE_LANDMARK_INDEX.rightShoulder,
  )
  const headWorldPoint = getHeadWorldPoint(imageLandmarks, worldLandmarks)

  if (!leftShoulderWorld || !rightShoulderWorld || !headWorldPoint) {
    return 0
  }

  const shoulderCenterWorld = midpoint3D(leftShoulderWorld, rightShoulderWorld)
  const shoulderWidthWorld = Math.max(
    distance3D(leftShoulderWorld, rightShoulderWorld),
    0.001,
  )

  // MediaPipe exposes approximate 3D world coordinates. We normalize the head
  // depth difference by shoulder width so the heuristic scales across users.
  return Math.abs(headWorldPoint.z - shoulderCenterWorld.z) / shoulderWidthWorld
}

function getHeadWorldPoint(
  imageLandmarks: NormalizedLandmark[],
  worldLandmarks: Landmark[],
) {
  const noseImage = getVisibleImagePoint(imageLandmarks, POSE_LANDMARK_INDEX.nose)

  if (noseImage) {
    return getWorldPoint(worldLandmarks, POSE_LANDMARK_INDEX.nose)
  }

  const leftEarImage = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.leftEar,
  )
  const rightEarImage = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightEar,
  )

  if (!leftEarImage || !rightEarImage) {
    return null
  }

  const leftEarWorld = getWorldPoint(worldLandmarks, POSE_LANDMARK_INDEX.leftEar)
  const rightEarWorld = getWorldPoint(
    worldLandmarks,
    POSE_LANDMARK_INDEX.rightEar,
  )

  if (!leftEarWorld || !rightEarWorld) {
    return null
  }

  return midpoint3D(leftEarWorld, rightEarWorld)
}

function getTorsoLeanAngle(imageLandmarks: NormalizedLandmark[]) {
  const leftShoulder = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.leftShoulder,
  )
  const rightShoulder = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightShoulder,
  )
  const leftHip = getVisibleImagePoint(imageLandmarks, POSE_LANDMARK_INDEX.leftHip)
  const rightHip = getVisibleImagePoint(
    imageLandmarks,
    POSE_LANDMARK_INDEX.rightHip,
  )

  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) {
    return null
  }

  const shoulderCenter = midpoint2D(leftShoulder, rightShoulder)
  const hipCenter = midpoint2D(leftHip, rightHip)
  const deltaX = shoulderCenter.x - hipCenter.x
  const deltaY = shoulderCenter.y - hipCenter.y

  if (Math.abs(deltaY) < 0.001) {
    return null
  }

  // Vertical torso would have zero side-lean angle. We only care about the
  // magnitude because leaning left or right is equally important here.
  return (Math.atan2(Math.abs(deltaX), Math.abs(deltaY)) * 180) / Math.PI
}

function getVisibleImagePoint(
  landmarks: NormalizedLandmark[],
  index: number,
): Point2D | null {
  const landmark = landmarks[index]

  if (!landmark) {
    return null
  }

  if ((landmark.visibility ?? 0) < POSTURE_CONFIG.minVisibility) {
    return null
  }

  return { x: landmark.x, y: landmark.y }
}

function getWorldPoint(landmarks: Landmark[], index: number): Point3D | null {
  const landmark = landmarks[index]

  if (!landmark) {
    return null
  }

  return { x: landmark.x, y: landmark.y, z: landmark.z }
}

function midpoint2D(first: Point2D, second: Point2D): Point2D {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
  }
}

function midpoint3D(first: Point3D, second: Point3D): Point3D {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    z: (first.z + second.z) / 2,
  }
}

function distance2D(first: Point2D, second: Point2D) {
  return Math.hypot(first.x - second.x, first.y - second.y)
}

function distance3D(first: Point3D, second: Point3D) {
  return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z)
}
