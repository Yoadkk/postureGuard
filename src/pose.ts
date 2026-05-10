import {
  FilesetResolver,
  PoseLandmarker,
  type Landmark,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'

export const POSE_LANDMARK_INDEX = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
} as const

const MIN_DRAW_VISIBILITY = 0.35

export interface PoseSample {
  imageLandmarks: NormalizedLandmark[]
  worldLandmarks: Landmark[]
}

export async function createPoseLandmarker() {
  const vision = await FilesetResolver.forVisionTasks('/wasm')

  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: '/models/pose_landmarker_lite.task',
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  })
}

export function detectPoseSample(
  poseLandmarker: PoseLandmarker,
  video: HTMLVideoElement,
  timestampMs: number,
): PoseSample | null {
  const result = poseLandmarker.detectForVideo(video, timestampMs)

  if (result.landmarks.length === 0) {
    return null
  }

  return {
    imageLandmarks: result.landmarks[0],
    worldLandmarks: result.worldLandmarks[0] ?? [],
  }
}

export function syncCanvasToVideo(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
) {
  if (video.videoWidth === 0 || video.videoHeight === 0) {
    return
  }

  if (canvas.width !== video.videoWidth) {
    canvas.width = video.videoWidth
  }

  if (canvas.height !== video.videoHeight) {
    canvas.height = video.videoHeight
  }
}

export function clearPoseCanvas(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
) {
  context.clearRect(0, 0, canvas.width, canvas.height)
}

export function drawPoseOverlay(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  landmarks: NormalizedLandmark[],
) {
  context.save()
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.lineWidth = 3
  context.strokeStyle = 'rgba(95, 227, 186, 0.95)'
  context.fillStyle = 'rgba(255, 247, 213, 0.95)'

  for (const connection of PoseLandmarker.POSE_CONNECTIONS) {
    const start = landmarks[connection.start]
    const end = landmarks[connection.end]

    if (!isDrawable(start) || !isDrawable(end)) {
      continue
    }

    context.beginPath()
    context.moveTo(start.x * canvas.width, start.y * canvas.height)
    context.lineTo(end.x * canvas.width, end.y * canvas.height)
    context.stroke()
  }

  for (const landmark of landmarks) {
    if (!isDrawable(landmark)) {
      continue
    }

    context.beginPath()
    context.arc(
      landmark.x * canvas.width,
      landmark.y * canvas.height,
      4,
      0,
      Math.PI * 2,
    )
    context.fill()
  }

  context.restore()
}

function isDrawable(landmark: NormalizedLandmark | undefined) {
  return (
    landmark !== undefined &&
    (landmark.visibility ?? 0) >= MIN_DRAW_VISIBILITY
  )
}
